import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createGlobalConnection, normalizeGlobalFile, buildCompanyCatalog, writeGlobalState, sqlString } from '../global-data.mjs';
import { createGlobalSearch } from '../global-search.mjs';

test('full-release import preserves evidence and searches names, branches, radius and all pages with negative coordinates',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-global-')),connection=await createGlobalConnection();
  const raw=join(directory,'raw.parquet'),output=join(directory,'search.parquet'),catalog=join(directory,'companies.parquet');
  try{
    await connection.run(`COPY (SELECT 'global-'||i AS id,{'primary':CASE WHEN i=122 THEN 'Acme Consulting' ELSE 'Acme New York Office' END} AS names,{'names':{'primary':CASE WHEN i=122 THEN 'Other' ELSE 'Acme' END},'wikidata':CASE WHEN i=122 THEN 'Q999' ELSE 'Q123' END} AS brand,{'xmin':-74.0,'ymin':40.0+i*.001} AS bbox,[{'freeform':'1 Main St','locality':'New York','region':'NY','country':'US'}] AS addresses,['https://acme.com'] AS websites,{'primary':'software_company','hierarchy':['services_and_business','software_company']} AS taxonomy,[{'dataset':'Example source','record_id':'source-'||i,'license':'CC0-1.0'}] AS sources,1.0 AS confidence,'open' AS operating_status FROM range(123) t(i)) TO ${sqlString(raw.replaceAll('\\','/'))} (FORMAT PARQUET)`);
    const records=await normalizeGlobalFile(connection,raw,output);assert.equal(records,123);await buildCompanyCatalog(connection,output,catalog);
    await writeGlobalState({release:'2026-09-23.1',records,files:[{path:'search.parquet',catalog:'companies.parquet'}],status:'complete'},directory);
    const search=createGlobalSearch({directory});try{
      const names=await search.search('Acme',{groupNames:true,namesOnly:true});assert.equal(names.companies.length,1);assert.equal(names.companies[0].companyId,'wikidata-Q123');
      assert.equal((await search.search('New York',{groupNames:true,namesOnly:true})).total,0);
      const first=await search.search('Acme',{companyId:'wikidata-Q123',center:[40,-74],limit:50}),last=await search.search('Acme',{companyId:'wikidata-Q123',center:[40,-74],limit:50,offset:100});
      assert.equal(first.total,122);assert.equal(first.companies[0].id,'overture-global-0');assert.equal(first.companies[0].distanceKm,0);assert.equal(last.companies.length,22);
      assert.equal(first.companies[0].provenance[0].license,'CC0-1.0');assert.equal(first.companies[0].locationName,'Acme New York Office');assert.equal(first.companies[0].company,'Acme');
      const filter=await search.search('Acme',{companyId:'wikidata-Q123',center:[40,-74],radiusKm:.3,industry:'software',locationQuery:'New York',websiteOnly:true});assert.equal(filter.total,3);
      assert.equal((await search.search('Acme',{companyId:'wikidata-Q123',excludeIds:['global-0']})).total,121);
      assert.equal((await search.search('Acme',{companyId:'wikidata-Q123',excludeAtpIds:['source-0']})).total,121);
      assert.equal((await search.search('Acme',{companyId:'wikidata-Q123',offset:500})).total,122);
      const southern=await search.search('Acme',{companyId:'wikidata-Q123',center:[-33.8,151.2]});assert.ok(southern.companies[0].distanceKm>10000);
      assert.equal((await search.search("Acme' OR 1=1 --",{groupNames:true})).total,0);
      const pointFile=join(directory,'points-search.parquet');await connection.run(`COPY (SELECT company_id,id,lat,lng,file_row_number AS row_number FROM read_parquet(${sqlString(output.replaceAll('\\','/'))},file_row_number=true) ORDER BY company_id) TO ${sqlString(pointFile.replaceAll('\\','/'))} (FORMAT PARQUET)`);
      await writeFile(join(directory,'points.json'),JSON.stringify({release:'2026-09-23.1',files:[{source:'search.parquet',path:'points-search.parquet'}]}));
      const indexed=await search.search('Acme',{companyId:'wikidata-Q123',center:[40,-74],limit:50,offset:100});assert.equal(indexed.total,122);assert.equal(indexed.companies.length,22);assert.equal(indexed.companies[0].id,'overture-global-100');
      const radius=await search.search('Acme',{companyId:'wikidata-Q123',center:[40,-74],radiusKm:.3});assert.equal(radius.total,3);
      const indexedFilter=await search.search('Acme',{companyId:'wikidata-Q123',center:[40,-74],radiusKm:.3,industry:'software',locationQuery:'New York',websiteOnly:true,excludeAtpIds:['source-0']});assert.equal(indexedFilter.total,2);assert.equal(indexedFilter.companies[0].id,'overture-global-1');
      const controller=new AbortController();controller.abort();await assert.rejects(search.search('Acme',{companyId:'wikidata-Q123',signal:controller.signal}),/canceled/);
    }finally{await search.close();}
  }finally{connection.closeSync();}
});
test('global search is empty before import rather than pretending full coverage',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-empty-global-')),search=createGlobalSearch({directory});assert.equal((await search.search('Google')).globalStatus,'not-imported');await search.close();
});
