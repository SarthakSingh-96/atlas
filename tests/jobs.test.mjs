import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { boardFromUrl,fetchBoard } from '../jobs-adapters.mjs';
import { discoverBoards,pageLinks,robotsAllowed } from '../jobs-discovery.mjs';
import { createJobsStore,canonicalJobUrl } from '../jobs-store.mjs';
import { createJobsService } from '../jobs-service.mjs';
import { createJobsHandler } from '../jobs-api.mjs';
import { publicAddress,publicUrl,publicRequest } from '../jobs-network.mjs';
import { matchJobLocations } from '../jobs-matching.mjs';

const employer={companyId:'wikidata-Q123',company:'Example',website:'https://example.com/'};
const board=()=>({...boardFromUrl('https://jobs.lever.co/example'),evidence:{type:'website-link',url:employer.website}});
const job=(id='1',extra={})=>({externalId:id,title:'Engineer',description:'Build tools',applyUrl:`https://jobs.lever.co/example/${id}/apply`,jobUrl:`https://jobs.lever.co/example/${id}`,locations:[{text:'London',city:'London'}],workplace:'onsite',employmentType:'Full time',department:'Engineering',salary:null,...extra});
const response=value=>({text:JSON.stringify(value)});
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('board identities come from recognized URLs, including embeds and EU Lever',()=>{
  assert.equal(boardFromUrl('https://job-boards.greenhouse.io/example/jobs/123').board,'example');
  assert.equal(boardFromUrl('https://boards.greenhouse.io/embed/job_board?for=example').board,'example');
  assert.equal(boardFromUrl('https://jobs.eu.lever.co/example/123').region,'eu');
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com/Example/123').board,'Example');
  for(const url of ['https://jobs.lever.co.evil.test/example','http://jobs.lever.co/example','https://jobs.lever.co/','https://jobs.lever.co/%2e%2e','https://u:p@jobs.lever.co/example'])assert.equal(boardFromUrl(url),null);
});
test('Greenhouse imports a complete snapshot and refuses an incomplete result',async()=>{
  const source=boardFromUrl('https://job-boards.greenhouse.io/example');
  const result=await fetchBoard(source,{request:async()=>response({jobs:[{id:12,title:'Engineer',content:'&lt;p&gt;Hello&lt;/p&gt;',location:{name:'New York'},absolute_url:'https://job-boards.greenhouse.io/example/jobs/12'}],meta:{total:1}})});
  assert.equal(result.jobs[0].externalId,'12');assert.equal(result.jobs[0].description,'Hello');assert.equal(result.jobs[0].locations[0].text,'New York');assert.equal(result.complete,true);
  await assert.rejects(fetchBoard(source,{request:async()=>response({jobs:[],meta:{total:4}})}),/incomplete/);
});
test('Lever follows every page, retains multiple locations, and refuses repeated pages or limits',async()=>{
  const item=id=>({id,text:'Engineer',hostedUrl:`https://jobs.lever.co/example/${id}`,applyUrl:`https://jobs.lever.co/example/${id}/apply`,categories:{location:'London',allLocations:['London','Paris'],commitment:'Full time'},workplaceType:'hybrid',salaryRange:{min:100,max:200,currency:'GBP',interval:'year'}});
  const urls=[];const result=await fetchBoard(board(),{pageSize:2,request:async url=>{urls.push(url);return response(url.includes('skip=0')?[item('1'),item('2')]:[item('3')]);}});
  assert.equal(result.jobs.length,3);assert.equal(result.jobs[0].locations.length,2);assert.equal(result.jobs[0].workplace,'hybrid');assert.equal(result.jobs[0].salary.currency,'GBP');assert.match(urls[1],/skip=2/);
  await assert.rejects(fetchBoard(board(),{pageSize:1,request:async()=>response([item('1')])}),/repeated/);
  await assert.rejects(fetchBoard(board(),{pageSize:1,maxPages:1,request:async()=>response([item('1')])}),/pagination limit/);
});
test('Ashby omits unlisted jobs, distinguishes hybrid from remote and preserves salary and address',async()=>{
  const source=boardFromUrl('https://jobs.ashbyhq.com/example');
  const item={id:'1',title:'Engineer',isListed:true,isRemote:true,workplaceType:'Hybrid',jobUrl:'https://jobs.ashbyhq.com/example/1',applyUrl:'https://jobs.ashbyhq.com/example/1/application',location:'London',address:{postalAddress:{streetAddress:'1 Test Street',addressLocality:'London',addressCountry:'GB'}},compensation:{summaryComponents:[{compensationType:'Salary',minValue:10,maxValue:20,currencyCode:'GBP',interval:'1 YEAR'}]}};
  const result=await fetchBoard(source,{request:async()=>response({jobs:[item,{...item,id:'2',isListed:false}]})});
  assert.equal(result.jobs.length,1);assert.equal(result.jobs[0].workplace,'hybrid');assert.equal(result.jobs[0].salary.period,'1 YEAR');assert.equal(result.jobs[0].locations[0].street,'1 Test Street');
});
test('malformed public postings and unsafe application URLs fail a snapshot',async()=>{
  const source=boardFromUrl('https://job-boards.greenhouse.io/example');
  await assert.rejects(fetchBoard(source,{request:async()=>response({jobs:[{id:1,title:'Bad',absolute_url:'javascript:alert(1)'}],meta:{total:1}})}),/missing/);
  await assert.rejects(fetchBoard(source,{request:async()=>({text:'<html>Maintenance</html>'})}),/valid JSON/);
});
test('careers discovery follows found links, parses embeds, and never guesses a board slug',async()=>{
  const urls=[];const result=await discoverBoards({website:employer.website},{request:async url=>{
    urls.push(url);return {url,text:url.endsWith('robots.txt')?'User-agent: *\nAllow: /':url===employer.website?'<a href="/careers">Work with us</a>':'<iframe src="https://boards.greenhouse.io/embed/job_board?for=actual-token"></iframe>'};
  }});
  assert.equal(result.sources.length,1);assert.equal(result.sources[0].board,'actual-token');assert.equal(result.sources[0].evidence.type,'website-link');assert.equal(urls.some(url=>url.includes('/example/jobs')),false);
  const none=await discoverBoards({website:employer.website},{request:async url=>({url,text:'<p>No careers links</p>'})});assert.equal(none.status,'unsupported');
  const provided=await discoverBoards({careersUrl:'https://jobs.eu.lever.co/example'},{request:async()=>{throw Error('must not download the board webpage');}});assert.equal(provided.sources[0].evidence.type,'provided-careers-url');
  assert.ok(pageLinks('<a href="/careers?a=1&amp;b=2">Careers</a>',employer.website)[0].url.includes('a=1&b=2'));
});
test('discovery observes robots exclusions, page budgets and unrelated redirects',async()=>{
  assert.equal(robotsAllowed('User-agent: *\nDisallow: /careers','https://example.com/careers'),false);
  assert.equal(robotsAllowed('User-agent: *\nDisallow: /\nAllow: /careers','https://example.com/careers'),true);
  let pages=0;await discoverBoards({website:employer.website},{maxPages:2,request:async url=>{if(url.endsWith('robots.txt'))return {url,text:''};pages++;return {url,text:'<a href="/careers">Careers</a><a href="/jobs">Jobs</a>'};}});assert.equal(pages,2);
  let downloaded=false;const blocked=await discoverBoards({website:employer.website},{request:async url=>{if(url.endsWith('robots.txt'))return {url,text:'User-agent: *\nDisallow: /'};downloaded=true;return {url,text:''};}});assert.equal(downloaded,false);assert.equal(blocked.status,'error');
  const redirect=await discoverBoards({website:employer.website},{request:async url=>({url:url.endsWith('robots.txt')?url:'https://unrelated.test/',text:'<a href="https://jobs.lever.co/wrong">Jobs</a>'})});assert.equal(redirect.sources.length,0);
});
test('job storage persists, namespaces posting IDs by board and preserves source provenance',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-jobs-')),path=join(directory,'jobs.sqlite');let store=createJobsStore(path);
  try{
    const first=store.connect(employer,board());let source=store.sources(employer.companyId)[0];store.snapshot(source,store.begin(first),{complete:true,jobs:[job()]});
    const second=store.connect(employer,{...boardFromUrl('https://jobs.lever.co/other'),evidence:{type:'provided-careers-url'}});source=store.sources(employer.companyId).find(row=>row.id===second);store.snapshot(source,store.begin(second),{complete:true,jobs:[job('1',{jobUrl:'https://jobs.lever.co/other/1'})]});
    assert.equal(store.list(employer.companyId).total,2);store.close();store=createJobsStore(path);assert.equal(store.list(employer.companyId).total,2);assert.equal(store.list(employer.companyId).sources.length,2);
  }finally{store.close();await rm(directory,{recursive:true,force:true});}
});
test('canonical URL duplicates combine for display, without merging different requisitions by title',()=>{
  assert.notEqual(canonicalJobUrl('https://careers.example.com/#/jobs/1'),canonicalJobUrl('https://careers.example.com/#/jobs/2'));
  assert.notEqual(canonicalJobUrl('https://careers.example.com/?source=job1'),canonicalJobUrl('https://careers.example.com/?source=job2'));
  const store=createJobsStore(':memory:');try{
    const id=store.connect(employer,board()),source=store.sources(employer.companyId)[0];store.snapshot(source,store.begin(id),{complete:true,jobs:[job('1',{jobUrl:'https://careers.example.com/jobs/1?utm_source=a'}),job('2',{jobUrl:'https://careers.example.com/jobs/1?utm_source=b'}),job('3',{jobUrl:'https://careers.example.com/jobs/3'})]});
    const results=store.list(employer.companyId);assert.equal(results.total,2);assert.equal(results.jobs.find(row=>row.jobUrl.includes('/jobs/1')).sources.length,2);
  }finally{store.close();}
});
test('source failures preserve jobs; disappearance needs two full successful snapshots a day apart',()=>{
  let clock=new Date('2026-01-01T00:00:00Z');const store=createJobsStore(':memory:',{now:()=>clock});try{
    const id=store.connect(employer,board()),source=store.sources(employer.companyId)[0];store.snapshot(source,store.begin(id),{complete:true,jobs:[job()]});
    store.failure(id,store.begin(id),Error('Network failure'));assert.equal(store.list(employer.companyId).total,1);assert.equal(store.list(employer.companyId).status,'error');
    assert.throws(()=>store.snapshot(source,store.begin(id),{complete:false,jobs:[]}),/complete/);assert.equal(store.list(employer.companyId).total,1);
    store.snapshot(source,store.begin(id),{complete:true,jobs:[]});assert.equal(store.list(employer.companyId).jobs[0].possiblyClosed,true);
    clock=new Date('2026-01-01T12:00:00Z');store.snapshot(source,store.begin(id),{complete:true,jobs:[]});assert.equal(store.list(employer.companyId).total,1);
    clock=new Date('2026-01-02T01:00:00Z');store.snapshot(source,store.begin(id),{complete:true,jobs:[]});assert.equal(store.list(employer.companyId).total,0);
    store.snapshot(source,store.begin(id),{complete:true,jobs:[job()]});assert.equal(store.list(employer.companyId).jobs[0].possiblyClosed,false);
  }finally{store.close();}
});
test('job filters apply before pagination and unknown coverage differs from a successful empty board',()=>{
  const store=createJobsStore(':memory:');try{
    assert.equal(store.list('unknown').status,'unconnected');store.discovered(employer,{status:'unsupported',sources:[]});assert.equal(store.list(employer.companyId).status,'unsupported');
    const id=store.connect(employer,board()),source=store.sources(employer.companyId)[0];assert.equal(store.list(employer.companyId).status,'pending');
    store.snapshot(source,store.begin(id),{complete:true,jobs:[job('1'),job('2',{title:'Designer',department:'Design',workplace:'remote'}),job('3',{locations:[{text:'Paris',city:'Paris'}]})]});
    assert.equal(store.list(employer.companyId,{workplace:'remote'}).total,1);assert.equal(store.list(employer.companyId,{location:'Paris'}).total,1);assert.equal(store.list(employer.companyId,{query:'Engineer',limit:1,page:1}).jobs.length,1);assert.equal(store.list(employer.companyId,{query:'Engineer',limit:1,page:1}).total,2);
    const other={...employer,companyId:'other',company:'Other'};const second=store.connect(other,board()),src=store.sources(other.companyId)[0];store.snapshot(src,store.begin(second),{complete:true,jobs:[]});assert.equal(store.list(other.companyId).status,'ready');assert.equal(store.list(other.companyId).total,0);
  }finally{store.close();}
});
test('address links require a precise address, matching employer identity and a unique branch',()=>{
  const location={text:'1 Test Street, London',street:'1 Test Street',city:'London',country:'GB'};
  const rows=[{id:'branch-1',companyId:employer.companyId,identityEvidence:'source brand ID',address:'1 Test St, London',city:'London',country:'United Kingdom'}];
  const exact=matchJobLocations(job('1',{locations:[location]}),rows,employer.companyId);assert.equal(exact.locations[0].atlasLocationId,'branch-1');
  assert.equal(matchJobLocations(job('1',{locations:[{text:'London',city:'London'}]}),rows,employer.companyId).locations[0].atlasLocationId,null);
  assert.equal(matchJobLocations(job('1',{locations:[location]}),[{...rows[0],identityEvidence:'name grouping; ownership unverified'}],employer.companyId).locations[0].atlasLocationId,null);
  assert.equal(matchJobLocations(job('1',{locations:[location]}),[...rows,{...rows[0],id:'ambiguous'}],employer.companyId).locations[0].atlasLocationId,null);
  const store=createJobsStore(':memory:');try{const id=store.connect(employer,board()),source=store.sources(employer.companyId)[0];store.snapshot(source,store.begin(id),{complete:true,jobs:[exact,job('2')]});assert.equal(store.list(employer.companyId,{locationId:'branch-1'}).total,1);assert.equal(store.list(employer.companyId,{locationId:'another-branch'}).total,0);}finally{store.close();}
});
test('the background queue coalesces employer work and retains saved jobs when a connector fails',async()=>{
  const store=createJobsStore(':memory:');let release,calls=0;
  const service=createJobsService({store,discover:async()=>({status:'connected',sources:[board()]}),fetchJobs:async()=>{calls++;await new Promise(resolve=>release=resolve);return {complete:true,jobs:[job()]};}});
  try{const first=service.enqueue(employer,{discovery:true}),second=service.enqueue(employer,{discovery:true});assert.equal(first,second);await settle();release();await first.done;await settle();assert.equal(calls,1);assert.equal(store.list(employer.companyId).total,1);assert.equal(service.pending(employer.companyId),null);assert.throws(()=>service.enqueue(employer),/30 seconds/);}finally{await service.close();}
});
test('network discovery refuses local, private, DNS-rebound and credential-bearing destinations',async()=>{
  for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','172.16.0.1','192.168.1.1','100.64.0.1','::1','fc00::1','::ffff:127.0.0.1'])assert.equal(publicAddress(ip),false,ip);
  assert.equal(publicAddress('8.8.8.8'),true);assert.equal(publicAddress('2606:4700:4700::1111'),true);
  for(const url of ['https://127.0.0.1/','http://example.com/','https://u:p@example.com/','https://example.com:3000/'])assert.throws(()=>publicUrl(url));
  await assert.rejects(publicRequest(employer.website,{resolveHost:async()=>[{address:'127.0.0.1',family:4}],request:()=>{throw Error('must not connect');}}),/public address/);
});
test('outbound connections use pinned DNS answers and reject redirects to private endpoints',async()=>{
  let pinned;const request=(_url,options,callback)=>{
    options.lookup('example.com',{all:true},(_error,records)=>pinned=records);
    const req=new EventEmitter();req.end=()=>{const res=new EventEmitter();res.statusCode=302;res.headers={location:'https://127.0.0.1/private'};callback(res);queueMicrotask(()=>{res.emit('end');req.emit('close');});};req.destroy=error=>{req.emit('error',error);req.emit('close');};return req;
  };
  await assert.rejects(publicRequest(employer.website,{resolveHost:async()=>[{address:'8.8.8.8',family:4}],request}),/public HTTPS/);assert.equal(pinned[0].address,'8.8.8.8');
});
async function apiRequest(handler,path,{method='GET',payload,headers={}}={}){
  const req=Readable.from(payload===undefined?[]:[JSON.stringify(payload)]);req.method=method;req.headers={host:'127.0.0.1:3000',...headers};
  const res={writeHead(status){this.status=status;return this;},end(text){this.data=JSON.parse(text);}};
  await handler(req,res,new URL(path,'http://127.0.0.1:3000'));return res;
}
test('jobs HTTP endpoints validate filters, reject cross-origin imports and constrain website selection',async()=>{
  const service=createJobsService({store:createJobsStore(':memory:'),discover:async()=>({status:'unsupported',sources:[]})});
  const handler=createJobsHandler({getService:()=>service,companyIndex:{search:async()=>({companies:[{companyId:employer.companyId,company:employer.company,url:employer.website}]})}});
  try{
    assert.equal((await apiRequest(handler,'/api/jobs?companyId=x&page=-1')).status,400);
    assert.equal((await apiRequest(handler,'/api/jobs?companyId=x')).data.status,'unconnected');
    assert.equal((await apiRequest(handler,'/api/jobs/discover',{method:'POST',payload:employer,headers:{origin:'https://evil.test'}})).status,403);
    assert.equal((await apiRequest(handler,'/api/jobs/discover',{method:'POST',payload:{...employer,website:'https://wrong.test/'}})).status,400);
    const accepted=await apiRequest(handler,'/api/jobs/discover',{method:'POST',payload:employer,headers:{origin:'http://127.0.0.1:3000'}});assert.equal(accepted.status,202);await settle();assert.equal(service.store.list(employer.companyId).status,'unsupported');
  }finally{await service.close();}
});

function widgetHarness(fetch){
  const created=[];
  class Element{
    constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.selectors=new Map();this.isConnected=true;this.classList={add(){}};this.value='';this.hidden=false;this.elements={};created.push(this);}
    append(...children){this.children.push(...children);}
    replaceChildren(){this.children=[];}
    querySelector(selector){if(!this.selectors.has(selector)){const child=new Element(selector.includes('button')?'button':'div');if(selector==='.jobs-connect')child.elements.careersUrl=new Element('input');this.selectors.set(selector,child);}return this.selectors.get(selector);}
    querySelectorAll(){return [];}
    addEventListener(name,callback){this[name]=callback;}
  }
  const window={},document={createElement:tag=>new Element(tag)};
  return {window,document,Element,created,context:{window,document,fetch,AbortController,AbortSignal,setTimeout,clearTimeout,URL,URLSearchParams,Intl,Date}};
}
test('jobs panels ignore late responses after navigation and render external text without HTML',async()=>{
  const pending=[],h=widgetHarness(url=>new Promise(resolve=>pending.push({url,resolve})));runInNewContext(await readFile('dist/jobs.js','utf8'),h.context);
  const old=new h.Element(),next=new h.Element();h.window.atlasJobs.mount(old,{companyId:'old',company:'Old'});h.window.atlasJobs.mount(next,{companyId:'new',company:'New'});
  const data=(name,jobs=[])=>({companyId:name,jobs,total:jobs.length,page:0,limit:10,status:'ready',pending:null,sources:[{provider:'lever',careersUrl:'https://jobs.lever.co/example',evidence:{type:'website-link'}}]});
  pending[1].resolve({ok:true,json:async()=>data('new',[{...job(),title:'<img src=x onerror=alert(1)>',sources:[{provider:'lever'}]}])});await settle();
  pending[0].resolve({ok:true,json:async()=>data('old',[job('old')])});await settle();
  assert.equal(old.querySelector('.jobs-results').children.length,0);assert.equal(next.querySelector('.jobs-results').children.length,1);
  const title=h.created.find(element=>element.tagName==='H4');assert.equal(title.textContent,'<img src=x onerror=alert(1)>');assert.equal(title.innerHTML,undefined);
  h.window.atlasJobs.cancel();
});
