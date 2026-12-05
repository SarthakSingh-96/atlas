import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeWorld,worldBounds,tilesForBounds,tileCoordinates} from '../worldwide.mjs';
test('world reader accepts any longitude and rejects oversized tile sweeps',()=>{
  for(const [lat,lng] of [[-23.55,-46.63],[12.97,77.6],[-1.28,36.82]]){const b=worldBounds(`${lat-.002},${lng-.002},${lat+.002},${lng+.002}`);assert.ok(tilesForBounds(b).length>0);assert.ok(tilesForBounds(b).length<=4);}
  assert.throws(()=>tilesForBounds(worldBounds('-80,-179,80,179')),/Zoom/);
  assert.deepEqual(tileCoordinates(0,0),[8192,8192]);
});
test('preserves global place identity, source confidence and safe websites',()=>{
  const base={geometry:{type:'Point',coordinates:[77.6,12.97]},properties:{id:'global-1',names:'{"primary":"Company"}',taxonomy:'{"primary":"software_company","hierarchy":["services_and_business","software_company"]}',addresses:'[{"locality":"Bengaluru","country":"IN"}]',websites:'["javascript:alert(1)"]',confidence:.95}};
  const row=normalizeWorld(base,'2026-09-23.1');assert.equal(row.id,'overture-global-1');assert.equal(row.city,'Bengaluru');assert.equal(row.lng,77.6);assert.equal(row.url,'');assert.equal(row.industry,'software company');assert.equal(row.confidence,.95);
  assert.equal(row.categoryCode,'software_company');assert.deepEqual(row.categoryHierarchy,['services_and_business','software_company']);
  base.properties.brand=JSON.stringify({names:{primary:'Parent company'},wikidata:'Q123'});base.properties.sources=JSON.stringify([{dataset:'AllThePlaces',record_id:'record-1',license:'CC0-1.0'}]);
  const branded=normalizeWorld(base,'2026-09-23.1');assert.equal(branded.brand.wikidata,'Q123');assert.equal(branded.provenance[0].license,'CC0-1.0');
});
