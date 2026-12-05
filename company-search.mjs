import { readdir, readFile } from 'node:fs/promises';

export const searchFold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}.]+/gu,' ').trim().replace(/\s+/g,' ');
export function parseHybridQuery(value){
  const text=String(value||'').trim().slice(0,120),match=text.match(/^(.+?)\s+(in|near)\s+(.+)$/i);
  return {text,term:match?match[1].trim():text,placeQuery:match?match[3].trim():'',relation:match?match[2].toLowerCase():''};
}
export function distanceKm(a,b){
  const radians=n=>n*Math.PI/180,dlat=radians(b[0]-a[0]),dlng=radians(b[1]-a[1]);
  const h=Math.sin(dlat/2)**2+Math.cos(radians(a[0]))*Math.cos(radians(b[0]))*Math.sin(dlng/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
function valid(row){return row&&typeof row.id==='string'&&typeof row.company==='string'&&row.company.trim()&&Number.isFinite(row.lat)&&Number.isFinite(row.lng)&&Math.abs(row.lat)<=85&&Math.abs(row.lng)<=180;}
function entry(row){let domain='';try{domain=new URL(row.url).hostname.replace(/^www\./,'');}catch{}return {row,name:searchFold(row.company),domain:searchFold(domain),area:searchFold(`${row.address||''} ${row.city||''} ${row.country||''}`),industry:searchFold(row.industry)};}
export function findCompanies(rows,query,options={}){
  const entries=rows.filter(valid).map(entry);return rankCompanies(entries,query,options);
}
function rankCompanies(entries,query,{companyId='',center=null,radiusKm=null,limit=8,offset=0,sort='nearest',locationQuery='',industry='',websiteOnly=false,groupNames=false,exactName=false,namesOnly=false,allMatches=false}={}){
  const raw=String(query).trim(),domainQuery=!namesOnly&&/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#].*)?$/i.test(raw);
  let term=raw;if(domainQuery){try{term=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw}`).hostname.replace(/^www\./i,'');}catch{}}
  const q=searchFold(term),tokens=q.split(' ');if(q.length<2)return {companies:[],total:0};
  const areaTokens=searchFold(locationQuery).split(' ').filter(Boolean),industryTokens=searchFold(industry).split(' ').filter(Boolean);
  const matches=[];
  for(const value of entries){
    if(!valid(value.row))continue;
    if(companyId){if(value.row.companyId!==companyId&&value.row.matchedCompanyId!==companyId)continue;}
    else{if(!tokens.every(token=>value.name.includes(token)||domainQuery&&value.domain.includes(token)))continue;if(exactName&&value.name!==q)continue;}
    if(websiteOnly&&!value.domain||!areaTokens.every(token=>value.area.includes(token))||!industryTokens.every(token=>value.industry.includes(token)))continue;
    const distance=center?distanceKm(center,[value.row.lat,value.row.lng]):null;if(radiusKm!==null&&distance!==null&&distance>radiusKm)continue;
    const rank=value.name===q||value.domain===q?1000:value.name.startsWith(q)?800:600;
    matches.push({row:value.row,rank,distance});
  }
  matches.sort((a,b)=>(groupNames?b.rank-a.rank||a.row.company.localeCompare(b.row.company):sort==='name'?a.row.company.localeCompare(b.row.company):center?(a.distance??Infinity)-(b.distance??Infinity):b.rank-a.rank)||b.rank-a.rank||a.row.company.localeCompare(b.row.company)||a.row.id.localeCompare(b.row.id));
  const groups=new Map();if(groupNames)for(const value of matches){const key=searchFold(value.row.company),previous=groups.get(key);if(!previous||!previous.row.companyId?.startsWith('wikidata-')&&value.row.companyId?.startsWith('wikidata-'))groups.set(key,value);}
  const results=groupNames?[...groups.values()]:matches;
  const start=Math.max(0,Math.floor(offset)),size=Math.max(1,Math.min(100,Math.floor(limit)));
  return {companies:(allMatches?results:results.slice(start,start+size)).map(({row,distance})=>({...row,distanceKm:distance})),total:results.length};
}
export function createCompanyIndex(directory=new URL('./data/world/',import.meta.url)){
  const records=new Map();let initialization,failures=0;
  function add(rows){for(const row of rows){
    if(!valid(row))continue;const previous=records.get(row.id)?.row;
    if(previous&&((previous.release||'')>(row.release||'')||((previous.release||'')===(row.release||'')&&(Date.parse(previous.retrievedAt)||0)>(Date.parse(row.retrievedAt)||0))))continue;
    records.set(row.id,entry(row));
  }}
  async function load(){
    let files;try{files=await readdir(directory);}catch(error){if(error.code==='ENOENT')return;throw error;}
    const tiles=files.filter(name=>/^\d{4}-\d{2}-\d{2}\.\d+-14-\d+-\d+\.json$/.test(name));
    // One file at a time bounds transient JSON memory; all records are deduplicated by place ID.
    for(const name of tiles){try{const rows=JSON.parse(await readFile(new URL(name,directory),'utf8'));if(!Array.isArray(rows))throw new Error('Invalid tile');add(rows);}catch{failures++;}}
  }
  return {add,async search(query,options){await (initialization||=load().catch(error=>{initialization=undefined;throw error;}));return {...rankCompanies(records.values(),query,options),indexedLocations:records.size,scope:'explored-areas',unreadableTiles:failures};}};
}
let persistentIndex;
async function persistent(){return (persistentIndex||=import('./company-store.mjs').then(async({createCompanyStore})=>{const store=createCompanyStore();try{await store.backfill();return store;}catch(error){store.close();throw error;}}).catch(error=>{persistentIndex=undefined;throw error;}));}
export const companyIndex={async add(rows){const store=await persistent();for(let i=0;i<rows.length;i+=250){store.add(rows.slice(i,i+250));await new Promise(resolve=>setImmediate(resolve));}},async search(query,options){const {combinedCompanySearch}=await import('./global-search.mjs');return combinedCompanySearch(await persistent(),query,options);},async stats(){const {readGlobalState}=await import('./global-data.mjs');return {...(await persistent()).stats(),global:await readGlobalState()};},async inBounds(bounds){return (await persistent()).inBounds(bounds);}};
