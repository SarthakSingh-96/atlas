import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve,dirname,basename } from 'node:path';
import { createHash,randomUUID } from 'node:crypto';
import { companyWebsite,publicRequest } from './jobs-network.mjs';
import { discoverBoards } from './jobs-discovery.mjs';
import { fetchBoard } from './jobs-adapters.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const excludedHost=/(^|\.)(google\.com|google\.co\.[a-z]+|maps\.app\.goo\.gl|facebook\.com|instagram\.com|linkedin\.com|yelp\.com|tripadvisor\.com|opentable\.com|doordash\.com|ubereats\.com|business\.site|linktr\.ee|tiktok\.com|x\.com|twitter\.com)$/i;
const parse=value=>JSON.parse(value||'[]');
const family=hostname=>hostname.replace(/^(?:www|stores|locations|careers|jobs)\./,'').toLowerCase();
const countries=values=>[...new Set(values.filter(Boolean).map(value=>({USA:'US','UNITED STATES':'US',UK:'GB','UNITED KINGDOM':'GB'})[String(value).toUpperCase()]||String(value).toUpperCase()))].sort();
function unique(values,limit=40){return [...new Set(values.flat().filter(value=>typeof value==='string'&&value.trim()).map(value=>value.trim()))].sort().slice(0,limit);}
export function discoveryCandidate(value){
  const websites=[];let excluded=0;
  for(const raw of value.websites||[]){try{const url=companyWebsite(raw);if(excludedHost.test(url.hostname)){excluded++;continue;}if(!websites.some(website=>new URL(website).hostname===url.hostname))websites.push(url.href);}catch{}}
  const families=new Set(websites.map(website=>family(new URL(website).hostname)));
  const shared=Number(value.sharedEmployers||0)>1;
  const state=!websites.length?'no_website':families.size>1||shared?'needs_review':'pending';
  const note=shared?'Website is shared by multiple Atlas identities; employer ownership needs review.':families.size>1?'Multiple website domains are recorded for this name; choose the employer website.':!websites.length?excluded?'Only directory or social-profile URLs are recorded.':'No usable employer website is recorded.':'';
  return {companyId:value.companyId,company:value.company,website:websites[0]||'',websites:websites.slice(0,8),categories:unique(value.categories||[]),cities:unique(value.cities||[]),countries:countries(value.countries||[]),sharedEmployers:Number(value.sharedEmployers||0),state,note};
}

export function createDiscoveryQueue(path=resolve('data/job-discovery.sqlite'),{now=()=>new Date()}={}){
  if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
  const db=new DatabaseSync(path,{timeout:10000});db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS discovery_queue(company_id TEXT PRIMARY KEY,name TEXT NOT NULL,website TEXT NOT NULL,fingerprint TEXT NOT NULL,metadata TEXT NOT NULL,state TEXT NOT NULL,note TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,checked_at TEXT,lease_owner TEXT,lease_until TEXT,source_count INTEGER NOT NULL DEFAULT 0,job_count INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS discovery_pending ON discovery_queue(state,company_id);
    CREATE TABLE IF NOT EXISTS discovery_inputs(key TEXT PRIMARY KEY,version TEXT NOT NULL,completed_at TEXT NOT NULL);
  `);
  function put(values,{connectedIds=new Set()}={}){
    db.exec('BEGIN IMMEDIATE');try{for(const value of values){
      if(!value.companyId||!value.company)continue;
      const previous=db.prepare('SELECT * FROM discovery_queue WHERE company_id=?').get(value.companyId),old=previous?JSON.parse(previous.metadata):null;
      const next=discoveryCandidate({...value,websites:unique([...(old?.websites||[]),...(value.websites||[])],16),categories:unique([...(old?.categories||[]),...(value.categories||[])]),cities:unique([...(old?.cities||[]),...(value.cities||[])]),countries:unique([...(old?.countries||[]),...(value.countries||[])]),sharedEmployers:Math.max(old?.sharedEmployers||0,value.sharedEmployers||0)});
      const fingerprint=digest(JSON.stringify([next.company,next.websites,next.sharedEmployers]));
      const state=connectedIds.has(next.companyId)?'connected':previous?.state==='running'?previous.state:previous?.fingerprint===fingerprint?previous.state:next.state;
      const note=previous?.fingerprint===fingerprint&&state===previous.state?previous.note:next.note;
      db.prepare(`INSERT INTO discovery_queue(company_id,name,website,fingerprint,metadata,state,note) VALUES(?,?,?,?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET name=excluded.name,website=excluded.website,fingerprint=excluded.fingerprint,metadata=excluded.metadata,state=excluded.state,note=excluded.note`).run(next.companyId,next.company,next.website,fingerprint,JSON.stringify(next),state,note);
    }db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
  }
  function criteria({category='',city='',country='',company=''}={}){
    const clauses=[],params=[];
    if(category){clauses.push('EXISTS(SELECT 1 FROM json_each(json_extract(metadata,\'$.categories\')) WHERE instr(lower(value),lower(?))>0)');params.push(category);}
    if(city){clauses.push('EXISTS(SELECT 1 FROM json_each(json_extract(metadata,\'$.cities\')) WHERE instr(lower(value),lower(?))>0)');params.push(city);}
    if(country){clauses.push('EXISTS(SELECT 1 FROM json_each(json_extract(metadata,\'$.countries\')) WHERE value=?)');params.push(countries([country])[0]);}
    if(company){clauses.push('(instr(lower(name),lower(?))>0 OR company_id=?)');params.push(company,company);}
    return {sql:clauses.length?' AND '+clauses.join(' AND '):'',params};
  }
  function claim(owner,filters={}){
    const filter=criteria(filters),at=now();db.exec('BEGIN IMMEDIATE');try{
      db.prepare("UPDATE discovery_queue SET state='pending',lease_owner=NULL,lease_until=NULL WHERE state='running' AND lease_until<?").run(at.toISOString());
      const row=db.prepare("SELECT * FROM discovery_queue WHERE state='pending'"+filter.sql+' ORDER BY attempts,company_id LIMIT 1').get(...filter.params);
      if(row)db.prepare("UPDATE discovery_queue SET state='running',attempts=attempts+1,lease_owner=?,lease_until=? WHERE company_id=?").run(owner,new Date(at.getTime()+10*60000).toISOString(),row.company_id);
      db.exec('COMMIT');return row?{...JSON.parse(row.metadata),companyId:row.company_id,company:row.name,website:row.website}:null;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function finish(companyId,owner,{state,note='',sources=0,jobs=0}){
    db.prepare('UPDATE discovery_queue SET state=?,note=?,source_count=?,job_count=?,checked_at=?,lease_owner=NULL,lease_until=NULL WHERE company_id=? AND lease_owner=?').run(state,String(note).slice(0,2000),sources,jobs,now().toISOString(),companyId,owner);
  }
  function heartbeat(companyId,owner){db.prepare('UPDATE discovery_queue SET lease_until=? WHERE company_id=? AND lease_owner=?').run(new Date(now().getTime()+10*60000).toISOString(),companyId,owner);}
  function release(owner){db.prepare("UPDATE discovery_queue SET state='pending',lease_owner=NULL,lease_until=NULL WHERE state='running' AND lease_owner=?").run(owner);}
  function retry(states,filters={}){const filter=criteria(filters);for(const state of states)db.prepare("UPDATE discovery_queue SET state='pending' WHERE state=? AND website<>''"+filter.sql).run(state,...filter.params);}
  function report(filters={}){const filter=criteria(filters);return db.prepare('SELECT state,count(*) AS companies,sum(source_count) AS sources,sum(job_count) AS jobs FROM discovery_queue WHERE 1=1'+filter.sql+' GROUP BY state ORDER BY state').all(...filter.params);}
  function* rows(filters={}){const filter=criteria(filters);for(const row of db.prepare('SELECT company_id AS companyId,name AS company,website,state,note,attempts,checked_at AS checkedAt,source_count AS sources,job_count AS jobs,metadata FROM discovery_queue WHERE 1=1'+filter.sql+' ORDER BY state,company_id').iterate(...filter.params)){const {metadata,...result}=row;yield {...result,...JSON.parse(metadata),state:row.state,note:row.note};}}
  function completed(key,version){return db.prepare('SELECT version FROM discovery_inputs WHERE key=?').get(key)?.version===version;}
  function checkpoint(key,version){db.prepare('INSERT INTO discovery_inputs VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET version=excluded.version,completed_at=excluded.completed_at').run(key,version,now().toISOString());}
  function syncConnected(companyId,{sources,jobs}){db.prepare("UPDATE discovery_queue SET state='connected',source_count=?,job_count=?,note='' WHERE company_id=? AND state<>'running'").run(sources,jobs,companyId);}
  return {put,claim,finish,heartbeat,release,retry,report,rows,completed,checkpoint,syncConnected,close:()=>db.close()};
}

export async function seedLocalCompanies(queue,{path=resolve('data/company-index.sqlite'),connectedIds=new Set()}={}){
  const db=new DatabaseSync(path,{readOnly:true});let count=0,batch=[];
  try{
    // Group branches by the existing identity. Shared website domains are review
    // candidates, never evidence that unrelated names have one employer.
    const sql=`WITH shared AS (SELECT domain,count(DISTINCT company_id) AS employers FROM locations WHERE domain<>'' GROUP BY domain)
      SELECT c.id,c.name,l.domain,min(json_extract(l.data,'$.url')) AS website,max(coalesce(s.employers,0)) AS shared,
      json_group_array(DISTINCT json_extract(l.data,'$.industry')) AS categories,json_group_array(DISTINCT json_extract(l.data,'$.city')) AS cities,json_group_array(DISTINCT json_extract(l.data,'$.country')) AS countries
      FROM companies c LEFT JOIN locations l ON l.company_id=c.id LEFT JOIN shared s ON s.domain=l.domain GROUP BY c.id,l.domain ORDER BY c.id,l.domain`;
    let candidate;
    const flush=()=>{if(candidate){batch.push(candidate);count++;}candidate=null;};
    for(const row of db.prepare(sql).iterate()){
      if(candidate?.companyId!==row.id){flush();candidate={companyId:row.id,company:row.name,websites:[],categories:[],cities:[],countries:[],sharedEmployers:0};}
      if(row.website)candidate.websites.push(row.website);
      candidate.categories.push(...parse(row.categories));candidate.cities.push(...parse(row.cities));candidate.countries.push(...parse(row.countries));
      try{if(!excludedHost.test(companyWebsite(row.website).hostname))candidate.sharedEmployers=Math.max(candidate.sharedEmployers,row.shared);}catch{}
      if(batch.length>=500){queue.put(batch,{connectedIds});batch=[];await new Promise(resolve=>setImmediate(resolve));}
    }
    flush();if(batch.length)queue.put(batch,{connectedIds});return count;
  }finally{db.close();}
}

export async function seedGlobalCompanies(queue,{directory=resolve('data/global'),connectedIds=new Set(),onFile=()=>{}}={}){
  const {readGlobalState,createGlobalEngine,sqlString}=await import('./global-data.mjs');
  const state=await readGlobalState(directory);if(!state?.files?.length)return {files:0,companies:0};
  const engine=await createGlobalEngine({memory:'384MB',threads:'1'}),connection=await engine.connect();let files=0,count=0;
  try{for(const file of state.files){
    const path=resolve(directory,basename(file.path)),info=await stat(path),version=`${state.release}:${info.size}:${info.mtimeMs}`,key='global:'+path;
    if(queue.completed(key,version))continue;
    const stream=await connection.stream(`WITH records AS (SELECT *,lower(regexp_extract(coalesce(websites[1],''),'^(?:https?://)?(?:www\\.)?([^/?:#]+)',1)) AS website_host FROM read_parquet(${sqlString(path.replaceAll('\\','/'))})), sharing AS (SELECT website_host,count(DISTINCT company_id) AS employers FROM records WHERE website_host<>'' GROUP BY website_host) SELECT company_id AS companyId,first(company) AS company,list_slice(list_distinct(list(websites[1])),1,8) AS websites,list_slice(list_distinct(list(taxonomy.primary)),1,40) AS categories,list_slice(list_distinct(list(addresses[1].locality)),1,40) AS cities,list_slice(list_distinct(list(addresses[1].country)),1,12) AS countries,max(coalesce(sharing.employers,0))::DOUBLE AS sharedEmployers FROM records LEFT JOIN sharing USING(website_host) GROUP BY company_id`);
    for await(const rows of stream.yieldRowObjectJson()){queue.put(rows,{connectedIds});count+=rows.length;await new Promise(resolve=>setImmediate(resolve));}
    queue.checkpoint(key,version);files++;onFile({file:basename(path),companies:count});
  }return {files,companies:count};}finally{connection.closeSync();engine.closeSync();}
}

export function politeRequests({request=publicRequest,intervalMs=1200}={}){
  const nextByHost=new Map();
  return async (url,options)=>{const host=new URL(url).hostname,at=Math.max(Date.now(),nextByHost.get(host)||0);nextByHost.set(host,at+intervalMs);const wait=at-Date.now();if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));return request(url,options);};
}
export async function runBulkDiscovery(queue,service,{limit=20,concurrency=2,filters={},signal,maxPages=8,onResult=()=>{}}={}){
  if(!(limit===Infinity||Number.isSafeInteger(limit)&&limit>=1)||!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>4)throw Error('Use a positive limit and 1–4 workers.');
  const owner=randomUUID();let claimed=0,finished=0;
  async function worker(){while(!signal?.aborted&&claimed<limit){
    const candidate=queue.claim(owner,filters);if(!candidate)break;claimed++;
    const heartbeat=setInterval(()=>queue.heartbeat(candidate.companyId,owner),60000);heartbeat.unref();
    try{
      // Existing sources are checked separately by the six-hour refresh worker.
      if(service.store.sources(candidate.companyId).length){const saved=service.store.list(candidate.companyId);queue.finish(candidate.companyId,owner,{state:'connected',sources:saved.sources.length,jobs:saved.total});finished++;onResult({company:candidate.company,state:'connected',jobs:saved.total});continue;}
      const result=await service.run(candidate,{discovery:true,maxPages});
      const state=result.sources.length?(result.status==='error'?'error':'connected'):result.status==='error'?'error':'unsupported';
      const detected=result.discoveryDetails?.unsupportedSources||[];
      const note=result.error||result.sources.map(source=>source.error).filter(Boolean).join('; ')||(detected.length?'Additional connector needed: '+detected.map(source=>`${source.name} (${source.url})`).join('; '):!result.sources.length?'No supported Greenhouse, Lever or Ashby source was found. A different connector, a direct careers URL, or employer-supplied listings may be needed.':'');
      queue.finish(candidate.companyId,owner,{state,note,sources:result.sources.length,jobs:result.total});finished++;onResult({company:candidate.company,companyId:candidate.companyId,state,jobs:result.total,note});
    }catch(error){queue.finish(candidate.companyId,owner,{state:'error',note:error.message||'Job discovery failed.'});finished++;onResult({company:candidate.company,state:'error',note:error.message});}
    finally{clearInterval(heartbeat);}
  }}
  try{await Promise.all(Array.from({length:concurrency},worker));return {claimed,finished,stopped:!!signal?.aborted,coverage:queue.report(filters)};}finally{queue.release(owner);}
}

export function bulkConnectors(request){return {discover:context=>discoverBoards(context,{request,maxPages:context.maxPages||8}),fetchJobs:source=>fetchBoard(source,{request})};}
