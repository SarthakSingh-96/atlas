import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBounds, normalize, mergeLocations } from '../locations.mjs';
test('accepts local bounds and rejects invalid or worldwide queries',()=>{
  assert.deepEqual(parseBounds('37.77,-122.43,37.80,-122.39'),[37.77,-122.43,37.8,-122.39]);
  for(const b of ['','a,1,2,3','-80,-170,80,170','2,3,1,4','1,179,2,-179'])assert.throws(()=>parseBounds(b));
});
test('merges regions, keeps distinct branches and chooses newest overlapping source record',()=>{
  const a={id:'osm-node-1',company:'Example',lat:1,lng:2,retrievedAt:'2026-01-01'};
  const branch={...a,id:'osm-node-2',lat:3};
  const newer={...a,company:'Updated',retrievedAt:'2026-02-01'};
  const rows=mergeLocations([[a,branch],[newer]]);
  assert.equal(rows.length,2);assert.equal(rows.find(o=>o.id===a.id).company,'Updated');
});
test('preserves source identity and geometry while rejecting unsafe website protocols',()=>{
  const o=normalize({type:'way',id:12,center:{lat:1,lon:2},tags:{name:'Example','office':'it',website:'javascript:alert(1)'}},'2026-10-04');
  assert.equal(o.id,'osm-way-12');assert.equal(o.url,'');assert.equal(o.coordinatePrecision,'Mapped feature center');assert.equal(o.sourceUrl,'https://www.openstreetmap.org/way/12');assert.equal(o.jobs,null);
  assert.equal(normalize({type:'node',id:1,lat:1,lon:2,tags:{name:'Example',website:'example.com'}},'now').url,'https://example.com');
  assert.equal(normalize({tags:{name:'Missing coordinate'}},'now'),null);
});
