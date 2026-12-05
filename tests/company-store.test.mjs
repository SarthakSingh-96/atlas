import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCompanyStore } from '../company-store.mjs';
import { googleOffices, allThePlaces } from '../import-adapters.mjs';
const row=(id,extra={})=>({id,company:'Acme',lat:40,lng:-74,industry:'software company',source:'Overture Maps',release:'2026-09-23.1',lastChecked:'2026-10-04T10:00:00Z',...extra});
test('persistent company locations survive reopening and query full nearest-first pages',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-db-')),path=join(directory,'companies.sqlite');
  let store=createCompanyStore(path);store.add(Array.from({length:121},(_,i)=>row(`branch-${i}`,{lat:40+i*.01})));store.close();store=createCompanyStore(path);
  try{const first=store.search('Acme',{exactName:true,center:[40,-74],limit:50}),last=store.search('Acme',{exactName:true,center:[40,-74],limit:50,offset:100});
    assert.equal(first.total,121);assert.equal(first.companies[0].id,'branch-0');assert.equal(last.companies.length,21);assert.equal(first.scope,'imported-and-explored');
    assert.equal(store.inBounds([39.99,-74.01,40.015,-73.99]).length,2);
    assert.equal(store.search('Unknown address').total,0);
  }finally{store.close();}
});
test('brand IDs link differently named branches without joining unrelated shared-domain companies',()=>{
  const store=createCompanyStore(':memory:');try{
    store.add([row('one',{company:'Acme City',brandName:'Acme',brandWikidata:'Q123'}),row('two',{company:'Acme North',brandName:'ACME stores',brandWikidata:'Q123',lat:41}),row('other',{company:'Acme Consulting',url:'https://acme.com'})]);
    const selected=store.search('Acme',{companyId:'wikidata-Q123'});assert.equal(selected.total,2);assert.ok(selected.companies.every(r=>r.company==='Acme'));assert.equal(store.search('Acme',{groupNames:true,namesOnly:true}).total,2);
  }finally{store.close();}
});
test('exact-name records are included as unverified matches without changing their source identity',()=>{
  const store=createCompanyStore(':memory:');try{
    store.add([row('brand',{brandWikidata:'Q123'}),row('name-only',{lat:41}),row('another-brand',{brandWikidata:'Q999',lat:42}),row('partial-name',{company:'Acme Consulting',lat:43})]);
    const result=store.search('Acme',{companyId:'wikidata-Q123'});assert.equal(result.total,2);
    const unverified=result.companies.find(r=>r.id==='name-only');assert.ok(unverified.companyId.startsWith('name-'));assert.equal(unverified.matchedCompanyId,'wikidata-Q123');
    assert.ok(!result.companies.some(r=>r.id==='another-brand'||r.id==='partial-name'));
    assert.equal(store.search('Acme',{exactName:true}).companies.find(r=>r.id==='name-only').matchedCompanyId,undefined);
  }finally{store.close();}
});
test('cross-source duplicates retain stronger coordinates and all provenance without merging colocated categories',()=>{
  const store=createCompanyStore(':memory:');try{
    const base=row('overture-one',{company:'IKEA',brandWikidata:'Q54078',industry:'furniture store',address:'1 Main Street'});
    store.add([base]);store.add([{...base,id:'atp-one',lat:40.0001,source:'AllThePlaces',license:'CC0-1.0'}]);
    store.add([{...base,id:'overture-restaurant',industry:'restaurant'}]);store.add([base]);
    const rows=store.search('IKEA').companies;assert.equal(rows.length,2);const furniture=rows.find(r=>r.industry==='furniture store');assert.equal(furniture.lat,40.0001);assert.equal(furniture.sources.length,2);assert.equal(furniture.source,'AllThePlaces');
    assert.equal(store.search('IKEA',{industry:'restaurant'}).total,1);assert.equal(store.stats().sources.find(s=>s.source==='Overture Maps').observations,2);
  }finally{store.close();}
});
test('reviewed official aliases require geographic evidence and relink existing records',()=>{
  const store=createCompanyStore(':memory:');try{
    store.add([row('cached',{company:'Google New York',industry:'business office'}),row('imposter',{company:'Google New York',lat:0,lng:0})]);
    store.add([row('official',{company:'Google',verifiedCompanyId:'wikidata-Q95',source:'Google official office directory',locationName:'Google New York',companyAliases:['Google New York'],lat:40.0001})]);store.relinkOfficialAliases();
    const offices=store.search('Google',{companyId:'wikidata-Q95'});assert.equal(offices.total,1);assert.equal(offices.companies[0].source,'Google official office directory');assert.equal(offices.companies[0].sources.length,2);
    assert.equal(store.search('Google New York',{exactName:true}).total,1);assert.equal(store.search('Google New York',{exactName:true}).companies[0].id,'imposter');
  }finally{store.close();}
});
test('invalid input is excluded and cache imports resume while preserving newer source records',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-cache-db-'));await writeFile(join(directory,'2026-09-23.1-14-1-1.json'),JSON.stringify([row('cached')]));
  const store=createCompanyStore(':memory:');try{
    await store.backfill(directory);await store.backfill(directory);assert.equal(store.stats().locations,1);assert.equal(store.stats().imports.length,1);
    store.add([row('cached',{company:'Older name',release:'2026-08-20.0'}),row('bad',{lat:Infinity})]);assert.equal(store.search('Older').total,0);assert.equal(store.stats().locations,1);
    assert.throws(()=>store.add([row('rollback'),row('circular',{provenance:1n})]));assert.equal(store.stats().locations,1);
  }finally{store.close();}
});

test('refreshing an existing official office merges earlier cached duplicates with equivalent street addresses',()=>{
  const store=createCompanyStore(':memory:');try{
    store.add([row('cache',{company:'Google',industry:'corporate or business office',address:'111 8th Avenue, New York, NY, US'})]);
    const official=row('official',{company:'Google',verifiedCompanyId:'wikidata-Q95',source:'Google official office directory',locationName:'Google NYC - 9th Avenue',address:'111 8th Ave, New York, NY 10011',lat:40.0001});
    store.add([official]);store.add([official]);const results=store.search('Google',{companyId:'wikidata-Q95'});assert.equal(results.total,1);assert.equal(results.companies[0].source,'Google official office directory');assert.equal(results.companies[0].sources.length,2);
  }finally{store.close();}
});
test('official Google parser uses published building points, preserves labels, and quarantines unresolved offices',()=>{
  const html='<div data-city-name="New York"><li data-building-name="Google NYC &amp; Pier" data-coords="40.75,-74"><p class="js-accordion-location-address">11th Ave<br>New York</p><a href="https://www.google.com/maps/@0,0">Maps</a></li><li data-building-name="Unresolved" data-coords="oops"><p class="js-accordion-location-address">Address</p></li>';
  const parsed=googleOffices(html,{checkedAt:'2026-10-04T12:00:00Z'});assert.equal(parsed.rows.length,1);assert.equal(parsed.unresolved.length,1);assert.equal(parsed.rows[0].lat,40.75);assert.equal(parsed.rows[0].locationName,'Google NYC & Pier');assert.equal(parsed.rows[0].city,'New York');assert.equal(parsed.rows[0].address,'11th Ave, New York');assert.equal(parsed.rows[0].verifiedCompanyId,'wikidata-Q95');assert.throws(()=>googleOffices('<html>Changed</html>'),/structure changed/);
});
test('AllThePlaces retains brand IDs, street_address, branch names, licenses and safe source URLs',()=>{
  const parsed=allThePlaces({type:'FeatureCollection',features:[{id:'123',geometry:{type:'Point',coordinates:[54,24]},properties:{brand:'IKEA',name:'IKEA Restaurant',branch:'Abu Dhabi','brand:wikidata':'Q54078','addr:street_address':'1 Yas Street','addr:city':'Abu Dhabi',amenity:'fast_food',website:'javascript:alert(1)','@source_uri':'https://ikea.com/stores'}}]},{spider:'ikea'});
  const place=parsed.rows[0];assert.equal(place.lat,24);assert.equal(place.brandWikidata,'Q54078');assert.ok(place.address.startsWith('1 Yas Street'));assert.equal(place.locationName,'IKEA Restaurant — Abu Dhabi');assert.equal(place.url,'');assert.equal(place.license,'CC0-1.0');assert.equal(place.categoryCode,'fast_food_restaurant');assert.throws(()=>allThePlaces({features:[]}),/FeatureCollection/);
});
