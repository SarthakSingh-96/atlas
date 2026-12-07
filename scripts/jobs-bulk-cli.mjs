import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname,resolve } from 'node:path';
import { once } from 'node:events';
import { createDiscoveryQueue,seedLocalCompanies,seedGlobalCompanies,politeRequests,bulkConnectors,runBulkDiscovery } from '../jobs-bulk.mjs';
import { createJobsService } from '../jobs-service.mjs';

export async function bulkCommand(args,jobStore){
  const action=args[0]&&!args[0].startsWith('--')?args.shift():'run';
  const valueFlags=new Set(['category','city','country','company','output','limit','workers','max-pages','interval-ms']),booleanFlags=new Set(['all','local-only','reseed','retry-errors','retry-unsupported']);
  for(let index=0;index<args.length;index++){
    const argument=args[index],name=argument.slice(2);
    if(!argument.startsWith('--')||!valueFlags.has(name)&&!booleanFlags.has(name))throw Error('Unknown bulk option: '+argument);
    if(valueFlags.has(name)){if(!args[index+1]||args[index+1].startsWith('--'))throw Error('Provide a value for '+argument);index++;}
  }
  if(args.includes('--all')&&args.includes('--limit'))throw Error('Choose --all or --limit, not both.');
  const option=(name,fallback)=>{const index=args.indexOf('--'+name);return index>=0?args[index+1]:fallback;};
  const integer=(name,fallback,min,max)=>{const value=Number(option(name,fallback));if(!Number.isSafeInteger(value)||value<min||value>max)throw Error(`--${name} must be ${min}–${max}.`);return value;};
  const filters={category:option('category',''),city:option('city',''),country:option('country',''),company:option('company','')};
  const queue=createDiscoveryQueue();
  try{
    if(!['run','seed','status','report'].includes(action))throw Error('Usage: npm run jobs:bulk -- [seed|run|status|report] [--all | --limit 20] [--category restaurant] [--city CITY] [--country US]');
    if(action==='status'){console.log(JSON.stringify({scope:filters,coverage:queue.report(filters)},null,2));return;}
    if(action==='report'){
      const path=resolve(option('output','data/imports/job-coverage.jsonl'));await mkdir(dirname(path),{recursive:true});
      const stream=createWriteStream(path);let failure;stream.on('error',error=>failure=error);let count=0;
      try{for(const row of queue.rows(filters)){if(failure)throw failure;if(!stream.write(JSON.stringify(row)+'\n'))await once(stream,'drain');count++;}stream.end();await once(stream,'finish');}catch(error){stream.destroy();throw error;}
      console.log(JSON.stringify({path,companies:count,coverage:queue.report(filters)},null,2));return;
    }
    if(action==='seed'||args.includes('--reseed')||!queue.report().length){
      const connectedIds=new Set(jobStore.sources().map(source=>source.company_id));
      console.log('Indexing employer identities, website coverage, and review candidates. No websites are requested during seeding.');
      const local=await seedLocalCompanies(queue,{connectedIds});
      const global=args.includes('--local-only')?{files:0,companies:0}:await seedGlobalCompanies(queue,{connectedIds,onFile:result=>console.log(JSON.stringify({indexedGlobalFile:result.file,companyRows:result.companies}))});
      for(const id of connectedIds){const result=jobStore.list(id);queue.syncConnected(id,{sources:result.sources.length,jobs:result.total});}
      console.log(JSON.stringify({indexedLocalCompanies:local,global,coverage:queue.report(filters)},null,2));
    }
    if(action==='seed')return;
    if(args.includes('--retry-errors'))queue.retry(['error'],filters);
    if(args.includes('--retry-unsupported'))queue.retry(['unsupported'],filters);
    const limit=args.includes('--all')?Infinity:integer('limit',20,1,1000000),concurrency=integer('workers',2,1,4),maxPages=integer('max-pages',8,1,8),intervalMs=integer('interval-ms',1200,1000,60000);
    const connectors=bulkConnectors(politeRequests({intervalMs})),service=createJobsService({store:jobStore,...connectors});
    const controller=new AbortController(),stop=()=>{if(!controller.signal.aborted)console.log('Stopping after the active employer checks finish. The remaining queue will resume next time.');controller.abort();};
    process.once('SIGINT',stop);process.once('SIGTERM',stop);
    try{console.log(JSON.stringify({action:'discover',limit:limit===Infinity?'all pending companies':limit,workers:concurrency,maxPages,scope:filters}));const result=await runBulkDiscovery(queue,service,{limit,concurrency,maxPages,filters,signal:controller.signal,onResult:result=>console.log(JSON.stringify(result))});console.log(JSON.stringify(result,null,2));}
    finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
  }finally{queue.close();}
}
