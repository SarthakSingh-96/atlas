import assert from 'node:assert/strict';
const base='http://127.0.0.1:3000';
async function get(path){const response=await fetch(base+path,{signal:AbortSignal.timeout(60000)});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;}
const status=await get('/api/data-status');assert.ok(status.global?.records>5000000);console.log(JSON.stringify({records:status.global.records,files:status.global.completedFiles,totalFiles:status.global.totalFiles,status:status.global.status}));
for(const name of ['Microsoft','Starbucks','Walmart']){
  const start=Date.now(),suggestions=await get('/api/company-suggestions?q='+name);const choice=suggestions.companies.find(r=>r.company.toLowerCase()===name.toLowerCase());assert.ok(choice,`No ${name} suggestion`);
  const rows=await get(`/api/companies?q=${name}&companyId=${choice.companyId}&lat=40.7128&lng=-74.006&limit=50`);
  assert.ok(rows.total>0);assert.ok(rows.companies.every((row,i)=>!i||row.distanceKm>=rows.companies[i-1].distanceKm));assert.ok(rows.globalLocations>=status.global.records);assert.ok(rows.companies.every(r=>r.companyId===choice.companyId||r.matchedCompanyId===choice.companyId));
  console.log(JSON.stringify({company:name,companyId:choice.companyId,locations:rows.total,nearest:rows.companies[0].address,seconds:(Date.now()-start)/1000,scope:rows.scope}));
}
const google=await get('/api/company-suggestions?q=Google');assert.equal(google.companies.length,1);assert.equal(google.companies[0].company,'Google');
const company='wikidata-Q37158',query=`q=Starbucks&companyId=${company}&lat=40.7128&lng=-74.006&limit=50`;
const first=await get('/api/companies?'+query),second=await get('/api/companies?'+query+'&page=1');
assert.equal(first.total,second.total);assert.equal(new Set([...first.companies,...second.companies].map(r=>r.id)).size,100);assert.ok(first.companies.at(-1).distanceKm<=second.companies[0].distanceKm);
const filtered=await get('/api/companies?'+query+'&radiusKm=5&industry=coffee&website=1&location=New%20York');
assert.ok(filtered.total>0&&filtered.total<first.total);assert.ok(filtered.companies.every(r=>r.distanceKm<=5&&r.industry.includes('coffee')&&r.url&&['new','york'].every(token=>`${r.address} ${r.city} ${r.country}`.toLowerCase().includes(token))));
const prefix=await get('/api/company-suggestions?q=Goo');assert.ok(prefix.companies.length>0&&prefix.companies.some(r=>r.company.toLowerCase().startsWith('goo')));
console.log(JSON.stringify({pagination:'two distinct nearest-first pages',filteredStarbucks:filtered.total,prefixAutocomplete:true}));
console.log('Worldwide company suggestions and nearest-first branch queries passed.');
