import { createJobsStore } from './jobs-store.mjs';
import { discoverBoards } from './jobs-discovery.mjs';
import { fetchBoard } from './jobs-adapters.mjs';
import { matchJobLocations } from './jobs-matching.mjs';

export function createJobsService({store=createJobsStore(),discover=discoverBoards,fetchJobs=fetchBoard,getLocations=async()=>[],now=()=>Date.now(),concurrency=2}={}) {
  const tasks=new Map(),waiting=[],lastRequests=new Map();let active=0,stopped=false,timer;
  async function run(context,{discovery=false,careersUrl='',maxPages=8}={}) {
    store.employer(context);
    if(discovery){
      try{const result=await discover({...context,careersUrl,maxPages});store.discovered(context,result);}catch(error){store.discovered(context,{status:'error',sources:[],error:error.message||'The employer careers page could not be reached.'});}
    }
    let locations=[];try{locations=await getLocations(context);}catch{/* Jobs can still be imported without assigning a physical branch. */}
    for(const source of store.sources(context.companyId)){
      const runId=store.begin(source.id);
      try{const result=await fetchJobs(source);store.snapshot(source,runId,{...result,jobs:result.jobs.map(job=>matchJobLocations(job,locations,context.companyId))});}catch(error){store.failure(source.id,runId,error);}
      // Yield between sources so map/search requests remain responsive.
      await new Promise(resolve=>setImmediate(resolve));
    }
    return store.list(context.companyId);
  }
  function pump(){
    while(!stopped&&active<concurrency&&waiting.length){
      const task=waiting.shift();active++;task.status='running';
      run(task.context,task.options).then(task.resolve,task.reject).finally(()=>{active--;tasks.delete(task.context.companyId);pump();});
    }
  }
  function enqueue(context,options={}){
    if(stopped)throw Error('Job imports are stopping.');
    if(tasks.has(context.companyId))return tasks.get(context.companyId);
    if(tasks.size>=100)throw Object.assign(Error('Job imports are busy. Try again shortly.'),{status:429});
    if(!options.scheduled&&lastRequests.has(context.companyId)&&now()-lastRequests.get(context.companyId)<30000)throw Object.assign(Error('Please wait 30 seconds before requesting another job refresh.'),{status:429});
    lastRequests.set(context.companyId,now());
    let resolve,reject;const done=new Promise((yes,no)=>{resolve=yes;reject=no;});
    // HTTP queues do not await the task. Keep failures observed while retaining
    // the original promise for the command-line importer and tests.
    done.catch(()=>{});
    const task={context,options,status:'queued',done,resolve,reject};tasks.set(context.companyId,task);waiting.push(task);pump();return task;
  }
  function scheduleDue(){
    const due=new Map();for(const source of store.sources())if(!source.last_attempt_at||now()-Date.parse(source.last_attempt_at)>=6*60*60*1000)due.set(source.company_id,{companyId:source.company_id,company:source.company,website:source.website});
    for(const context of due.values()){if(tasks.size>=100)break;enqueue(context,{scheduled:true});}
  }
  function start(){if(!timer){scheduleDue();timer=setInterval(scheduleDue,60000);timer.unref();}}
  async function close(){clearInterval(timer);await Promise.allSettled([...tasks.values()].map(task=>task.done));stopped=true;store.close();}
  return {store,enqueue,run,start,close,pending:companyId=>tasks.get(companyId)?.status||null,queued:()=>tasks.size};
}
