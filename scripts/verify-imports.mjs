import assert from 'node:assert/strict';
const base='http://127.0.0.1:3000';
async function get(path){const response=await fetch(base+path,{signal:AbortSignal.timeout(45000)});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;}
const suggestions=await get('/api/company-suggestions?q=google');assert.equal(suggestions.companies.length,1);assert.equal(suggestions.companies[0].company,'Google');
const companyId=suggestions.companies[0].companyId;assert.equal(companyId,'wikidata-Q95');
let closest;
for(const [city,lat,lng] of [['New York',40.7128,-74.006],['London',51.5074,-.1278],['Tokyo',35.6762,139.6503],['Bengaluru',12.9716,77.5946],['Sydney',-33.8688,151.2093]]){
  const result=await get(`/api/companies?q=Google&companyId=${companyId}&lat=${lat}&lng=${lng}&page=0&limit=50&exact=1`);
  assert.ok(result.total>=121);assert.ok(result.companies.every((row,i)=>!i||row.distanceKm>=result.companies[i-1].distanceKm));
  if(city==='New York')closest=result.companies[0];
  console.log(JSON.stringify({origin:city,total:result.total,nearest:result.companies[0].locationName,distanceKm:result.companies[0].distanceKm}));
}
const pages=[];let total=0;for(let page=0;page===0||pages.length<total;page++){
  const result=await get(`/api/companies?q=Google&companyId=${companyId}&lat=40.7128&lng=-74.006&page=${page}&limit=50`);total=result.total;assert.ok(result.companies.length);pages.push(...result.companies);
}
assert.equal(new Set(pages.map(r=>r.id)).size,total);assert.ok(pages.filter(r=>r.source==='Google official office directory').length>=121);
const ikea=await get('/api/company-suggestions?q=IKEA');assert.equal(ikea.companies[0].companyId,'wikidata-Q54078');
const locations=await get('/api/companies?q=IKEA&companyId=wikidata-Q54078&lat=40.7128&lng=-74.006&limit=100');assert.ok(locations.total>=1800);
const bbox=[closest.lat-.001,closest.lng-.001,closest.lat+.001,closest.lng+.001].join(',');const area=await get(`/api/world?bbox=${bbox}`);assert.ok(area.locations.some(row=>row.id===closest.id),'Imported Google office must appear when browsing its map area');
const status=await get('/api/data-status');console.log(JSON.stringify({google:total,ikea:locations.total,indexedLocations:status.locations,sources:status.sources,mapContainsImportedOffice:true}));
