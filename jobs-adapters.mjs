import { publicRequest, publicUrl } from './jobs-network.mjs';

export const PROVIDERS=['greenhouse','lever','ashby'];
const clean=value=>typeof value==='string'?value.trim():'';
const stringId=value=>typeof value==='number'&&Number.isFinite(value)?String(value):clean(value);
export function plainText(value) {
  let text=String(value||'');
  const entities={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' ','&ndash;':'–','&mdash;':'—','&rsquo;':"'",'&lsquo;':"'",'&rdquo;':'"','&ldquo;':'"'};
  for(let pass=0;pass<2;pass++)text=text.replace(/&(?:amp|lt|gt|quot|apos|nbsp|ndash|mdash|rsquo|lsquo|rdquo|ldquo|#\d+|#x[0-9a-f]+);/gi,entity=>{
    if(entity[1]!=='#')return entities[entity.toLowerCase()]||entity;
    const number=parseInt(entity.slice(entity[2].toLowerCase()==='x'?3:2,-1),entity[2].toLowerCase()==='x'?16:10);return number>0&&number<=0x10ffff?String.fromCodePoint(number):'';
  });
  return text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<br\b[^>]*>|<\/(?:p|div|li|h[1-6])>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
export function boardFromUrl(value) {
  let url;try{url=publicUrl(value);}catch{return null;}
  const host=url.hostname.toLowerCase(),parts=url.pathname.split('/').filter(Boolean);let provider,board,region='global';
  if(['boards.greenhouse.io','job-boards.greenhouse.io'].includes(host)){provider='greenhouse';board=parts[0]==='embed'?url.searchParams.get('for'):parts[0];}
  if(host==='boards-api.greenhouse.io'&&parts[0]==='v1'&&parts[1]==='boards'){provider='greenhouse';board=parts[2];}
  if(['jobs.lever.co','jobs.eu.lever.co'].includes(host)){provider='lever';board=parts[0];region=host==='jobs.eu.lever.co'?'eu':'global';}
  if(['api.lever.co','api.eu.lever.co'].includes(host)&&parts[0]==='v0'&&parts[1]==='postings'){provider='lever';board=parts[2];region=host==='api.eu.lever.co'?'eu':'global';}
  if(host==='jobs.ashbyhq.com'){provider='ashby';board=parts[0];}
  if(host==='api.ashbyhq.com'&&parts[0]==='posting-api'&&parts[1]==='job-board'){provider='ashby';board=parts[2];}
  if(!provider || !/^[a-zA-Z0-9_-]{1,100}$/.test(board||''))return null;
  const careersUrl=provider==='greenhouse'?`https://job-boards.greenhouse.io/${board}`:provider==='lever'?`https://${region==='eu'?'jobs.eu.lever.co':'jobs.lever.co'}/${board}`:`https://jobs.ashbyhq.com/${board}`;
  return {provider,board,region,careersUrl};
}
function link(value){try{return publicUrl(value).href;}catch{return '';}}
function money(value){return typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;}
function workplace(value){const text=clean(value).toLowerCase();return text.includes('hybrid')?'hybrid':text.includes('remote')?'remote':/on.?site/.test(text)?'onsite':'unknown';}
function sourceLocation(text,address={}) {
  const postal=address?.postalAddress||address||{};
  return {text:clean(text),street:clean(postal.streetAddress),city:clean(postal.addressLocality),region:clean(postal.addressRegion),country:clean(postal.addressCountry),postalCode:clean(postal.postalCode)};
}
function normalize(item,provider){
  if(!item || typeof item!=='object')throw Error('A job source returned an invalid posting.');
  let id,title,description,applyUrl,jobUrl,locations=[],employmentType='',department='',publishedAt=null,updatedAt=null,mode='unknown',salary=null;
  if(provider==='greenhouse'){
    id=stringId(item.id);title=clean(item.title);description=plainText(item.content);applyUrl=jobUrl=link(item.absolute_url);locations=[sourceLocation(item.location?.name)];
    department=clean(item.departments?.[0]?.name);updatedAt=clean(item.updated_at)||null;
  }else if(provider==='lever'){
    id=stringId(item.id);title=clean(item.text);description=plainText(item.descriptionPlain||item.description);applyUrl=link(item.applyUrl);jobUrl=link(item.hostedUrl);
    const labels=Array.isArray(item.categories?.allLocations)&&item.categories.allLocations.length?item.categories.allLocations:[item.categories?.location];locations=labels.filter(value=>typeof value==='string').map(text=>sourceLocation(text,{addressCountry:item.country}));
    employmentType=clean(item.categories?.commitment);department=clean(item.categories?.department||item.categories?.team);mode=workplace(item.workplaceType);
    if(item.salaryRange)salary={min:money(item.salaryRange.min),max:money(item.salaryRange.max),currency:clean(item.salaryRange.currency),period:clean(item.salaryRange.interval)};
    if(Number.isFinite(item.createdAt))publishedAt=new Date(item.createdAt).toISOString();
  }else{
    id=stringId(item.id)||clean(item.jobUrl).split('/').filter(Boolean).at(-1);title=clean(item.title);description=plainText(item.descriptionPlain||item.descriptionHtml);applyUrl=link(item.applyUrl);jobUrl=link(item.jobUrl);
    locations=[sourceLocation(item.location,item.address),...(Array.isArray(item.secondaryLocations)?item.secondaryLocations:[]).map(loc=>sourceLocation(loc.location,loc.address))];
    employmentType=clean(item.employmentType);department=clean(item.department||item.team);publishedAt=clean(item.publishedAt)||null;mode=workplace(item.workplaceType);
    const components=item.compensation?.summaryComponents||item.compensation?.compensationTiers?.flatMap(tier=>tier.components||[])||[];
    const salaryComponent=components.find(part=>part.compensationType==='Salary');
    if(salaryComponent)salary={min:money(salaryComponent.minValue),max:money(salaryComponent.maxValue),currency:clean(salaryComponent.currencyCode),period:clean(salaryComponent.interval)};
  }
  if(!id || !title || !(applyUrl||jobUrl))throw Error('A published job is missing its ID, title or public URL. Previous records were preserved.');
  return {externalId:id,title,description:description.slice(0,100000),applyUrl:applyUrl||jobUrl,jobUrl:jobUrl||applyUrl,locations:locations.filter(loc=>loc.text||loc.city),employmentType,department,publishedAt,updatedAt,workplace:mode,salary};
}
export async function fetchBoard(source,{request=publicRequest,pageSize=100,maxPages=200}={}) {
  if(!PROVIDERS.includes(source.provider) || !/^[a-zA-Z0-9_-]{1,100}$/.test(source.board||''))throw Error('Unsupported job board.');
  const get=async url=>{const response=await request(url);let body;try{body=JSON.parse(response.text);}catch{throw Error('Job source did not return valid JSON.');}return body;};
  let items=[];
  if(source.provider==='greenhouse'){
    const body=await get(`https://boards-api.greenhouse.io/v1/boards/${source.board}/jobs?content=true`);
    if(!Array.isArray(body.jobs) || !Number.isSafeInteger(body.meta?.total) || body.meta.total!==body.jobs.length)throw Error('Greenhouse returned an incomplete job snapshot.');
    items=body.jobs;
  }else if(source.provider==='ashby'){
    const body=await get(`https://api.ashbyhq.com/posting-api/job-board/${source.board}?includeCompensation=true`);
    if(!Array.isArray(body.jobs))throw Error('Ashby returned an invalid job snapshot.');
    if(body.jobs.some(item=>typeof item?.isListed!=='boolean'))throw Error('Ashby returned a posting without its listing visibility.');
    items=body.jobs.filter(item=>item.isListed===true);
  }else{
    const ids=new Set();let complete=false;
    for(let page=0;page<maxPages;page++){
      const body=await get(`https://${source.region==='eu'?'api.eu.lever.co':'api.lever.co'}/v0/postings/${source.board}?mode=json&skip=${page*pageSize}&limit=${pageSize}`);
      if(!Array.isArray(body))throw Error('Lever returned an invalid job page.');
      for(const item of body){const id=stringId(item?.id);if(!id||ids.has(id))throw Error('Lever pagination changed or repeated a posting. Previous records were preserved.');ids.add(id);items.push(item);}
      if(body.length<pageSize){complete=true;break;}
    }
    if(!complete)throw Error('Lever pagination limit reached before the snapshot was complete.');
  }
  const jobs=items.map(item=>normalize(item,source.provider));
  if(new Set(jobs.map(job=>job.externalId)).size!==jobs.length)throw Error('Job source returned duplicate posting IDs.');
  return {jobs,complete:true};
}
