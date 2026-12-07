import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createJobsService } from '../jobs-service.mjs';
import { boardFromUrl,fetchBoard } from '../jobs-adapters.mjs';
import { companyIndex } from '../company-search.mjs';

const [command='status',...args]=process.argv.slice(2),service=createJobsService({getLocations:async employer=>{const result=await companyIndex.search(employer.company,{companyId:employer.companyId,limit:100});return result.total<=100?result.companies:[];}});
function report(result){const {jobs,...summary}=result;console.log(JSON.stringify(summary,null,2));if(result.status==='error')process.exitCode=1;}
const option=name=>{const index=args.indexOf('--'+name);return index>=0?args[index+1]:null;};
async function context(company,companyId,website=''){
  const result=await companyIndex.search(company,{companyId,exactName:true,limit:100});
  const choices=[...new Map(result.companies.map(row=>[row.companyId,row])).values()];
  if(companyId&&!choices.some(row=>row.companyId===companyId)||!choices.length)throw Error('Employer was not found in Atlas.');
  if(!companyId&&choices.length!==1)throw Error('Company identity is ambiguous. Provide --company-id.');
  const selected=companyId?choices.find(row=>row.companyId===companyId):choices[0];
  return {companyId:selected.companyId,company:selected.company,website:website||selected.url||''};
}
async function refreshEmployers(employers){
  const queue=[...employers];
  async function worker(){while(queue.length){const employer=queue.shift(),result=await service.enqueue(employer,{scheduled:true}).done;if(result.status==='error')process.exitCode=1;}}
  await Promise.all([worker(),worker()]);console.log(JSON.stringify(service.store.stats(),null,2));
}
try{
  if(command==='bulk'){
    const {bulkCommand}=await import('./jobs-bulk-cli.mjs');await bulkCommand(args,service.store);
  }else if(command==='discover'){
    if(!args[0])throw Error('Usage: npm run jobs:import -- discover "Company" [--company-id ID] [--website URL] [--careers-url URL]');
    const employer=await context(args[0],option('company-id'),option('website'));
    report(await service.enqueue(employer,{discovery:true,careersUrl:option('careers-url')||''}).done);
  }else if(command==='connect'){
    if(!args[0]||!args[1])throw Error('Usage: npm run jobs:import -- connect "Company" CAREERS_BOARD_URL [--company-id ID]');
    const employer=await context(args[0],option('company-id'),option('website')),board=boardFromUrl(args[1]);
    if(!board)throw Error('Use a Greenhouse, Lever or Ashby hosted careers-board URL.');
    service.store.connect(employer,{...board,evidence:{type:'provided-careers-url',url:args[1]}});
    report(await service.enqueue(employer).done);
  }else if(command==='refresh'||command==='watch'){
    if(command==='watch'){service.start();console.log('Atlas job importer is watching connected sources every minute; sources refresh every six hours. Press Ctrl+C to stop.');await new Promise(resolve=>{const keepAlive=setInterval(()=>{},3600000);const stop=()=>{clearInterval(keepAlive);resolve();};process.once('SIGINT',stop);process.once('SIGTERM',stop);});process.exitCode=0;}
    else {const employers=new Map(service.store.sources(option('company-id')).map(source=>[source.company_id,{companyId:source.company_id,company:source.company,website:source.website}]));await refreshEmployers(employers.values());}
  }else if(command==='file'){
    if(!args[0])throw Error('Usage: npm run jobs:import -- file PATH_TO_SOURCE_CONFIG_JSON');
    const sources=JSON.parse(await readFile(resolve(args[0]),'utf8'));if(!Array.isArray(sources))throw Error('Expected an array of company/job-board mappings.');
    const employers=new Map();for(const item of sources){const employer=await context(item.company,item.companyId,item.website),board=boardFromUrl(item.careersUrl);if(!board)throw Error('Unsupported careers board: '+item.careersUrl);service.store.connect(employer,{...board,evidence:{type:'provided-careers-url',url:item.careersUrl}});employers.set(employer.companyId,employer);}await refreshEmployers(employers.values());
  }else if(command==='check'){
    const source=boardFromUrl(args[0]);if(!source)throw Error('Usage: npm run jobs:import -- check CAREERS_BOARD_URL');
    const result=await fetchBoard(source);console.log(JSON.stringify({provider:source.provider,board:source.board,complete:result.complete,postings:result.jobs.length,example:result.jobs[0]?{title:result.jobs[0].title,location:result.jobs[0].locations.map(location=>location.text),workplace:result.jobs[0].workplace}:null},null,2));
  }else if(command==='status')console.log(JSON.stringify(service.store.stats(),null,2));
  else throw Error('Commands: bulk, discover, connect, refresh, watch, file, check, status');
}catch(error){console.error(error.message);process.exitCode=1;}finally{await service.close();}
