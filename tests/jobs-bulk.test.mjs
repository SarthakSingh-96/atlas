import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve,dirname,basename } from 'node:path';
import { createDiscoveryQueue,discoveryCandidate,seedLocalCompanies,seedGlobalCompanies,runBulkDiscovery,bulkConnectors } from '../jobs-bulk.mjs';
import { createJobsStore } from '../jobs-store.mjs';
import { createJobsService } from '../jobs-service.mjs';
import { discoverBoards,hiringPlatform } from '../jobs-discovery.mjs';
import { createGlobalEngine,sqlString } from '../global-data.mjs';

const employer=(id,extra={})=>({companyId:id,company:'Restaurant '+id,websites:[`https://${id}.example/`],categories:['restaurant'],cities:['New York'],countries:['USA'],...extra});
async function cleanup(directory){const target=resolve(directory);assert.equal(dirname(target),resolve(tmpdir()));assert.ok(basename(target).startsWith('atlas-bulk-'));await rm(target,{recursive:true,force:true});}

test('bulk candidates distinguish missing websites, social profiles, ambiguous names and shared ownership',()=>{
  assert.equal(discoveryCandidate(employer('a')).state,'pending');
  assert.equal(discoveryCandidate(employer('a',{websites:[]})).state,'no_website');
  assert.equal(discoveryCandidate(employer('a',{websites:['https://www.facebook.com/my-restaurant']})).state,'no_website');
  assert.equal(discoveryCandidate(employer('a',{websites:['https://a.example/','https://b.example/']})).state,'needs_review');
  assert.equal(discoveryCandidate(employer('a',{sharedEmployers:3})).state,'needs_review');
  assert.equal(discoveryCandidate(employer('a',{websites:['http://www.a.example/','https://stores.a.example/']})).state,'pending');
});

test('local enumeration groups branches once and flags websites shared by unrelated Atlas identities',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-bulk-local-')),path=join(directory,'companies.sqlite'),db=new DatabaseSync(path),queue=createDiscoveryQueue(':memory:');
  try{
    db.exec('CREATE TABLE companies(id TEXT PRIMARY KEY,name TEXT);CREATE TABLE locations(company_id TEXT,domain TEXT,data TEXT)');
    for(const[id,name]of [['chain','Chain'],['other','Other'],['shared','Shared'],['none','None'],['social','Social']])db.prepare('INSERT INTO companies VALUES(?,?)').run(id,name);
    const location=(id,domain,url,city)=>db.prepare('INSERT INTO locations VALUES(?,?,?)').run(id,domain,JSON.stringify({url,industry:'restaurant',city,country:'US'}));
    location('chain','chain.example','https://chain.example/branch1','New York');location('chain','chain.example','https://chain.example/branch2','Boston');location('other','group.example','https://group.example/other','New York');location('shared','group.example','https://group.example/shared','New York');location('social','facebook.com','https://facebook.com/social','New York');
    assert.equal(await seedLocalCompanies(queue,{path}),5);
    const rows=[...queue.rows()];assert.equal(rows.length,5);assert.equal(rows.find(row=>row.companyId==='chain').state,'pending');assert.deepEqual(rows.find(row=>row.companyId==='chain').cities,['Boston','New York']);
    assert.equal(rows.find(row=>row.companyId==='other').state,'needs_review');assert.equal(rows.find(row=>row.companyId==='none').state,'no_website');assert.equal(rows.find(row=>row.companyId==='social').state,'no_website');
  }finally{db.close();queue.close();await cleanup(directory);}
});

test('coverage checkpoints persist across seeding and restart; website changes become eligible again',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-bulk-queue-')),path=join(directory,'discovery.sqlite');let queue=createDiscoveryQueue(path);
  try{
    queue.put([employer('a')]);const candidate=queue.claim('worker');assert.equal(candidate.companyId,'a');queue.finish('a','worker',{state:'unsupported',note:'Different hiring platform'});
    queue.put([employer('a')]);assert.equal(queue.claim('worker'),null);queue.close();queue=createDiscoveryQueue(path);assert.equal([...queue.rows()][0].state,'unsupported');
    queue.retry(['unsupported']);assert.equal(queue.claim('worker').companyId,'a');queue.finish('a','worker',{state:'error',note:'Temporary failure'});
    queue.put([employer('a',{websites:['https://new-a.example/']})]);assert.equal([...queue.rows()][0].state,'needs_review');
    queue.put([employer('b',{websites:[]})]);queue.put([employer('b')]);assert.equal(queue.claim('worker').companyId,'b');
  }finally{queue.close();await cleanup(directory);}
});

test('queue claims respect category, city and country filters and recover expired worker leases',()=>{
  let clock=new Date('2026-01-01T00:00:00Z');const queue=createDiscoveryQueue(':memory:',{now:()=>clock});
  try{
    queue.put([employer('a'),employer('b',{categories:['software'],cities:['London'],countries:['GB']})]);
    assert.equal(queue.claim('one',{category:'restaurant',city:'New York',country:'US'}).companyId,'a');assert.equal(queue.claim('two',{country:'US'}),null);
    clock=new Date(clock.getTime()+11*60000);assert.equal(queue.claim('two',{category:'restaurant'}).companyId,'a');
    queue.finish('a','one',{state:'connected',jobs:100});assert.equal(queue.report({country:'US'})[0].state,'running');
    queue.release('two');assert.equal(queue.claim('three',{category:'software'}).companyId,'b');
  }finally{queue.close();}
});

test('bulk workers enforce a batch limit and resume the remaining companies without repeating successes',async()=>{
  const queue=createDiscoveryQueue(':memory:'),calls=[];
  const service={store:{sources:()=>[]},run:async context=>{calls.push(context.companyId);return {status:'unsupported',sources:[],total:0,discoveryDetails:{unsupportedSources:[{name:'Harri',url:'https://harri.com/example'}]}};}};
  try{
    queue.put([employer('a'),employer('b'),employer('c')]);const first=await runBulkDiscovery(queue,service,{limit:2});assert.equal(first.finished,2);assert.equal(first.coverage.find(row=>row.state==='pending').companies,1);
    const second=await runBulkDiscovery(queue,service,{limit:20});assert.equal(second.finished,1);assert.equal(new Set(calls).size,3);assert.match([...queue.rows()][0].note,/Harri/);
    await assert.rejects(runBulkDiscovery(queue,service,{limit:0}),/positive limit/);
  }finally{queue.close();}
});

test('bulk failures stay retryable and an aborted batch does not consume pending work',async()=>{
  const queue=createDiscoveryQueue(':memory:'),controller=new AbortController();controller.abort();
  const service={store:{sources:()=>[]},run:async()=>{throw Error('Network unavailable');}};
  try{queue.put([employer('a')]);const stopped=await runBulkDiscovery(queue,service,{signal:controller.signal});assert.equal(stopped.claimed,0);await runBulkDiscovery(queue,service,{limit:1});assert.equal(queue.report()[0].state,'error');queue.retry(['error']);assert.equal(queue.report()[0].state,'pending');}finally{queue.close();}
});

test('restaurant hiring links are retained as unsupported sources without inventing job records',async()=>{
  assert.equal(hiringPlatform('https://harri.com/Rose-Restaurant'),'Harri');assert.equal(hiringPlatform('https://harri.com.evil.example/job'),null);
  const request=async url=>({url,text:url.endsWith('robots.txt')?'':'<a href="https://harri.com/Rose-Restaurant">Careers</a>'});
  const discovery=await discoverBoards({website:'https://rose.example/'},{request});assert.equal(discovery.status,'unsupported');assert.equal(discovery.sources.length,0);assert.equal(discovery.unsupportedSources[0].name,'Harri');
  const store=createJobsStore(':memory:'),service=createJobsService({store,...bulkConnectors(request)});
  try{const result=await service.run({companyId:'rose',company:'Rose',website:'https://rose.example/'},{discovery:true,maxPages:1});assert.equal(result.total,0);assert.equal(result.status,'unsupported');assert.equal(result.discoveryDetails.unsupportedSources[0].url,'https://harri.com/Rose-Restaurant');}finally{await service.close();}
});

test('global Parquet enumeration streams company identities and checkpoints completed source files',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-bulk-global-')),queue=createDiscoveryQueue(':memory:'),engine=await createGlobalEngine(),connection=await engine.connect();
  try{
    const file=join(directory,'part.parquet').replaceAll('\\','/');
    await connection.run(`COPY (SELECT id AS company_id,name AS company,[website] AS websites,{'primary':'restaurant'} AS taxonomy,[{'locality':city,'country':'US'}] AS addresses FROM (VALUES ('a','Cafe A','https://a.example/','New York'),('a','Cafe A','https://a.example/branch','Boston'),('b','Cafe B','https://group.example/b','New York'),('c','Cafe C','https://group.example/c','New York')) t(id,name,website,city)) TO ${sqlString(file)} (FORMAT PARQUET)`);
    await writeFile(join(directory,'state.json'),JSON.stringify({release:'test',files:[{path:'part.parquet'}]}));
    const first=await seedGlobalCompanies(queue,{directory});assert.equal(first.files,1);assert.equal([...queue.rows()].length,3);assert.equal([...queue.rows()].find(row=>row.companyId==='b').state,'needs_review');
    const repeated=await seedGlobalCompanies(queue,{directory});assert.equal(repeated.files,0);assert.equal([...queue.rows()].length,3);
  }finally{connection.closeSync();engine.closeSync();queue.close();await cleanup(directory);}
});
