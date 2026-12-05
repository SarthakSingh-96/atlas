import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaceSearch, normalizePlaces } from '../places.mjs';

const feature=(coordinates,properties={})=>({geometry:{type:'Point',coordinates},properties:{osm_type:'W',osm_id:1,name:'Eiffel Tower',city:'Paris',country:'France',...properties}});
test('place results validate coordinates, deduplicate IDs and preserve address and locality labels',()=>{
  const places=normalizePlaces({features:[feature([2.2945,48.8584]),feature([2.2945,48.8584]),feature([0,95]),feature(['2',48]),feature([2,48],{osm_id:2,name:'',street:'Rue de Rivoli',housenumber:'10'}),feature([13.4,52.5],{osm_id:3,name:'Berlin',city:'Berlin',osm_value:'city'})]});
  assert.equal(places.length,3);assert.equal(places[0].region,'Paris');assert.equal(places[0].zoom,16);assert.equal(places[1].name,'10 Rue de Rivoli');assert.equal(places[2].zoom,14);assert.equal(places[2].region,'');
});
test('city matches use the local index without an external request',async()=>{
  const city={name:'Falls Church',lat:38.882,lng:-77.171};
  const search=createPlaceSearch({citySearch:async()=>({cities:[city]}),fetcher:()=>{throw new Error('External lookup should not run');}});
  assert.deepEqual((await search('Falls Church')).places,[city]);
});
test('landmark requests encode queries and share cached results including concurrent requests',async()=>{
  let calls=0;
  const search=createPlaceSearch({citySearch:async()=>({cities:[]}),fetcher:async url=>{calls++;assert.equal(url.searchParams.get('q'),'Eiffel Tower & Paris');return {ok:true,json:async()=>({features:[feature([2.2945,48.8584])]})};}});
  const [first,second]=await Promise.all([search('Eiffel Tower & Paris'),search('Eiffel Tower & Paris')]);
  assert.equal(calls,1);assert.deepEqual(first,second);assert.equal(first.places[0].name,'Eiffel Tower');await search('Eiffel Tower & Paris');assert.equal(calls,1);
});
test('external failures are reported and retried rather than cached as empty successful results',async()=>{
  let fail=true;
  const search=createPlaceSearch({citySearch:async()=>({cities:[]}),fetcher:async()=>{if(fail)throw new Error('Unavailable');return {ok:true,json:async()=>({features:[feature([2,48])]})};}});
  assert.match((await search('Eiffel Tower')).error,/temporarily unavailable/);fail=false;
  assert.equal((await search('Eiffel Tower')).places.length,1);assert.deepEqual((await search('x')).places,[]);
});
