import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCities,parseRegions,findCities,searchCities} from '../cities.mjs';
test('city search supports country names, aliases and diacritics',()=>{
  const row=(id,name,ascii,aliases,country,pop)=>[id,name,ascii,aliases,1,2,'P','PPL',country,'','','','','',pop,'','','',''].join('\t');
  const cities=parseCities([row('1','São Paulo','Sao Paulo','','BR',100),row('2','Bengaluru','Bengaluru','Bangalore','IN',200),row('3','Paris','Paris','','FR',300)].join('\n'));
  assert.equal(findCities(cities,'sao paulo brazil')[0].id,'1');assert.equal(findCities(cities,'bangalore')[0].id,'2');assert.equal(findCities(cities,'paris france')[0].id,'3');assert.equal(findCities(cities,'Paris, France')[0].id,'3');assert.deepEqual(findCities(cities,'x'),[]);
});

test('exact place names and word prefixes outrank larger nearby places, with region qualifiers',()=>{
  const row=(id,name,pop,region,alias='')=>[id,name,name,alias,38.8,-77.1,'P','PPL','US','',region,'','','',pop,'','','',''].join('\t');
  const regions=parseRegions('US.VA\tVirginia\tVirginia\t1\nUS.TX\tTexas\tTexas\t2\n');
  const cities=parseCities([row('west','West Falls Church',29207,'VA'),row('falls','Falls Church',13892,'VA'),row('other','Falls Church',40000,'TX'),row('town','Small Town',600,'VA','Village Name')].join('\n'),regions);
  assert.equal(findCities(cities,'Falls Church, Virginia')[0].id,'falls');assert.equal(findCities(cities,'fall church va')[0].id,'falls');
  assert.equal(findCities(cities,'West Falls Church')[0].id,'west');assert.equal(findCities(cities,'village name')[0].id,'town');
  assert.equal(findCities(cities,'small town')[0].population,600);assert.equal(findCities(cities,'small town')[0].region,'Virginia');
  assert.equal('key' in findCities(cities,'small town')[0],false);assert.equal('nameKeys' in findCities(cities,'small town')[0],false);
});
test('the expanded real index finds Falls Church and keeps West Falls Church as a separate place',async()=>{
  for(const query of ['Falls Church','fall church','Falls Church, Virginia']){
    const result=await searchCities(query);assert.equal(result.cities[0].id,'4758390');assert.equal(result.cities[0].name,'Falls Church');assert.equal(result.cities[0].region,'Virginia');assert.ok(result.totalCities>100000);
  }
  assert.equal((await searchCities('West Falls Church')).cities[0].id,'7258780');
});
