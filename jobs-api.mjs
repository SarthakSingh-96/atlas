import { publicUrl, companyWebsite } from './jobs-network.mjs';

const workplaceTypes=new Set(['','onsite','remote','hybrid','unknown']);
function reply(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data));}
async function body(req){let text='';for await(const chunk of req){text+=chunk;if(text.length>8192)throw Object.assign(Error('Job request is too large.'),{status:413});}try{return JSON.parse(text);}catch{throw Object.assign(Error('Send a valid JSON job request.'),{status:400});}}
function sameOrigin(req){
  if(req.headers['sec-fetch-site']==='cross-site')return false;
  if(!req.headers.origin)return true;
  try{return new URL(req.headers.origin).origin===new URL(`http://${req.headers.host}`).origin;}catch{return false;}
}
export function createJobsHandler({getService,companyIndex}){
  return async function handleJobs(req,res,url){
    if(!['/api/jobs','/api/jobs/status','/api/jobs/discover','/api/jobs/refresh'].includes(url.pathname))return false;
    try{
      const service=getService();
      if(url.pathname==='/api/jobs/status'){
        if(req.method!=='GET'){reply(res,405,{error:'Use GET.'});return true;}
        reply(res,200,{...service.store.stats(),queued:service.queued()});return true;
      }
      if(url.pathname==='/api/jobs'){
        if(req.method!=='GET'){reply(res,405,{error:'Use GET.'});return true;}
        const companyId=url.searchParams.get('companyId')||'',page=Number(url.searchParams.get('page')||0),limit=Number(url.searchParams.get('limit')||20),workplace=url.searchParams.get('workplace')||'';
        if(!companyId||companyId.length>120||!Number.isInteger(page)||page<0||page>100000||!Number.isInteger(limit)||limit<1||limit>50||!workplaceTypes.has(workplace))throw Object.assign(Error('Choose valid job filters.'),{status:400});
        reply(res,200,{...service.store.list(companyId,{page,limit,query:(url.searchParams.get('q')||'').slice(0,120),location:(url.searchParams.get('location')||'').slice(0,120),locationId:(url.searchParams.get('locationId')||'').slice(0,120),workplace}),pending:service.pending(companyId)});return true;
      }
      if(req.method!=='POST'){reply(res,405,{error:'Use POST.'});return true;}
      if(!sameOrigin(req))throw Object.assign(Error('Send job imports from Atlas.'),{status:403});
      const input=await body(req),companyId=String(input.companyId||''),company=String(input.company||'').trim();
      if(!companyId||companyId.length>120||company.length<2||company.length>120)throw Object.assign(Error('Select a company first.'),{status:400});
      // A caller-supplied website must be present on one of this company's Atlas
      // records. A directly supplied careers URL is kept as a user-provided source.
      const result=await companyIndex.search(company,{companyId,exactName:true,limit:100});
      const rows=result.companies.filter(row=>row.companyId===companyId);
      if(!rows.length)throw Object.assign(Error('This company could not be resolved in Atlas.'),{status:404});
      const websites=[...new Set(rows.map(row=>{try{return companyWebsite(row.url).href;}catch{return '';}}).filter(Boolean))];
      const origins=new Set(websites.map(value=>new URL(value).origin));
      const website=input.website?companyWebsite(input.website).href:origins.size===1?websites[0]:'';
      if(website&&!origins.has(new URL(website).origin))throw Object.assign(Error('Choose a website recorded for this employer.'),{status:400});
      const careersUrl=input.careersUrl?publicUrl(input.careersUrl).href:'';
      if(url.pathname.endsWith('/discover')&&!website&&!careersUrl)throw Object.assign(Error('Add a careers URL for this employer. Its website is missing or ambiguous.'),{status:400});
      if(url.pathname.endsWith('/refresh')&&!service.store.sources(companyId).length)throw Object.assign(Error('Connect a job source first.'),{status:400});
      const task=service.enqueue({companyId,company:rows[0].company,website},{discovery:url.pathname.endsWith('/discover'),careersUrl});
      reply(res,202,{companyId,pending:task.status});return true;
    }catch(error){reply(res,error.status||400,{error:error.message||'Job data is temporarily unavailable.'});return true;}
  };
}
