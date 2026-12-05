import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCompanyIndex, findCompanies, parseHybridQuery } from '../company-search.mjs';
const row=(id,company,lat=40.748,lng=-73.985,extra={})=>({id,company,lat,lng,industry:'software development',...extra});
test('company names and domains rank exact matches first and retain distinct branches',()=>{
  const rows=[row('a','Microsoft Consulting'),row('b','Microsoft',40.75,-73.98),row('c','Microsoft',51.5,-.12),row('d','Other company',40.7,-73.9,{url:'https://www.microsoft.com/careers'})];
  const name=findCompanies(rows,'Microsoft',{center:[40.748,-73.985]});assert.equal(name.companies[0].id,'a');assert.ok(name.companies.some(r=>r.id==='c'));assert.equal(name.total,3);assert.ok(!name.companies.some(r=>r.id==='d'));
  assert.equal(findCompanies(rows,'Microsoft').companies[0].id,'b');
  assert.equal(findCompanies(rows,'microsoft.com').companies[0].id,'d');assert.equal(findCompanies(rows,'https://www.microsoft.com').companies[0].id,'d');
  assert.equal(findCompanies(rows,'https://www.microsoft.com/careers').companies[0].id,'d');
  assert.equal(findCompanies([row('accent','Café Büro')],'cafe buro').total,1);assert.equal(findCompanies([null,{company:'Bad coordinates'}],'bad').total,0);
});
test('company plus place searches use a radius without excluding remote branches from plain name search',()=>{
  const rows=[row('ny','Starbucks'),row('berlin','Starbucks',52.52,13.405)];assert.equal(findCompanies(rows,'Starbucks').total,2);
  const nearby=findCompanies(rows,'Starbucks',{center:[52.52,13.405],radiusKm:25});assert.equal(nearby.total,1);assert.equal(nearby.companies[0].id,'berlin');
  assert.deepEqual(parseHybridQuery('tech companies in Falls Church'),{text:'tech companies in Falls Church',term:'tech companies',placeQuery:'Falls Church',relation:'in'});
  assert.equal(parseHybridQuery('LinkedIn').placeQuery,'');assert.equal(parseHybridQuery('Microsoft near Berlin').relation,'near');
});

test('nearest ordering precedes name relevance and pagination spans all matching locations',()=>{
  const rows=Array.from({length:123},(_,i)=>row(`branch-${i}`,i===0?'Acme Consulting':'Acme',40+i*.01,-74));
  const options={center:[40,-74],limit:50};const first=findCompanies(rows,'Acme',options),second=findCompanies(rows,'Acme',{...options,offset:50}),third=findCompanies(rows,'Acme',{...options,offset:100});
  assert.equal(first.total,123);assert.equal(first.companies[0].id,'branch-0');assert.equal(first.companies.length,50);assert.equal(second.companies.length,50);assert.equal(third.companies.length,23);
  const all=[...first.companies,...second.companies,...third.companies];assert.equal(new Set(all.map(x=>x.id)).size,123);
  assert.ok(all.every((x,i)=>i===0||all[i-1].distanceKm<=x.distanceKm));
});
test('company filters apply across all records before distance sorting and pagination',()=>{
  const rows=[row('near','Acme',40,-74,{industry:'coffee shop',city:'New York',address:'West 5th Street'}),row('middle','Acme',40.02,-74,{industry:'software development',city:'New York',url:'https://acme.com'}),row('far','Acme',51,-.1,{industry:'software development',city:'London',url:'https://acme.com'})];
  assert.deepEqual(findCompanies(rows,'Acme',{center:[40,-74],industry:'software',websiteOnly:true,radiusKm:5}).companies.map(x=>x.id),['middle']);
  assert.deepEqual(findCompanies(rows,'Acme',{locationQuery:'london'}).companies.map(x=>x.id),['far']);assert.equal(findCompanies(rows,'Acme',{locationQuery:'west street'}).companies[0].id,'near');
  assert.equal(findCompanies(rows,'Acme',{industry:'missing'}).total,0);
});

test('company suggestions group names before limiting and never match an address',()=>{
  const rows=[...Array.from({length:30},(_,i)=>row(`branch-${i}`,'Starbucks',40+i*.001,-74)),row('reserve','Starbucks Reserve'),row('other','Star Technology'),row('address-only','Other business',40,-74,{address:'Starbucks Street',city:'Star City'})];
  const suggestions=findCompanies(rows,'Star',{groupNames:true,limit:3,center:[40,-74]});assert.equal(suggestions.total,3);assert.equal(suggestions.companies.length,3);assert.equal(new Set(suggestions.companies.map(x=>x.company)).size,3);
  assert.ok(suggestions.companies.some(x=>x.company==='Star Technology'));assert.equal(findCompanies(rows,'Street',{groupNames:true}).total,0);
  assert.equal(findCompanies(rows,'Starbucks',{groupNames:true}).companies[0].company,'Starbucks');
});
test('a company suggestion prefers a known brand identity over an exact-name fallback',()=>{
  const suggestions=findCompanies([row('a','Acme',40,-74,{companyId:'name-fallback'}),row('z','Acme',41,-74,{companyId:'wikidata-Q123'})],'Acme',{groupNames:true});
  assert.equal(suggestions.total,1);assert.equal(suggestions.companies[0].companyId,'wikidata-Q123');
});
test('selecting a company name keeps other partial-name and domain matches out of its branch list',()=>{
  const rows=[row('one','Acme'),row('two','ACME',40.01,-74),row('other-name','Acme Consulting'),row('same-domain','Other company',40,-74,{url:'https://acme.com'})];
  const selected=findCompanies(rows,'Acme',{exactName:true,center:[40,-74]});assert.equal(selected.total,2);assert.deepEqual(new Set(selected.companies.map(x=>x.id)),new Set(['one','two']));
});
test('selected brand IDs include localized names while excluding unrelated name matches',()=>{
  const result=findCompanies([row('en','Acme',40,-74,{companyId:'wikidata-Q123'}),row('translated','別名',41,-74,{companyId:'wikidata-Q123'}),row('unrelated','Acme',40,-74,{companyId:'name-other'})],'Acme',{companyId:'wikidata-Q123',exactName:true});assert.equal(result.total,2);assert.ok(result.companies.some(r=>r.id==='translated'));
});
test('the cache index deduplicates tile overlaps, preserves newest data, and learns newly explored areas',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-company-search-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const old=row('a','Old name',40,-74,{release:'2026-08-20.0',retrievedAt:'2026-08-20'}),newer=row('a','New name',40,-74,{release:'2026-09-23.1',retrievedAt:'2026-09-23'});
  await writeFile(join(directory,'2026-08-20.0-14-1-1.json'),JSON.stringify([old]));await writeFile(join(directory,'2026-09-23.1-14-1-1.json'),JSON.stringify([newer,row('b','New name')]));await writeFile(join(directory,'2026-09-23.1-14-1-2.json'),'not json');await writeFile(join(directory,'release.json'),'{}');
  const index=createCompanyIndex(pathToFileURL(directory+'/'));const results=await index.search('new');assert.equal(results.total,2);assert.equal(results.indexedLocations,2);assert.equal(results.unreadableTiles,1);assert.equal(results.scope,'explored-areas');assert.equal((await index.search('old')).total,0);
  index.add([row('c','Fresh company')]);assert.equal((await index.search('fresh')).total,1);index.add([old]);assert.equal((await index.search('old')).total,0);
});
