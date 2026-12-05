import { readFile } from 'node:fs/promises';
const fold=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
let citiesPromise;
export function parseRegions(text){return new Map(text.split('\n').filter(Boolean).map(line=>{const f=line.trimEnd().split('\t');return [f[0],f[1]];}));}
export function parseCities(text,regions=new Map()){
  const names=new Intl.DisplayNames(['en'],{type:'region'});
  const cities=[];
  for(const line of text.split('\n')){
    const f=line.split('\t');if(f.length<15||f[6]!=='P'||!/^[A-Z]{2}$/.test(f[8])||!f[4]||!f[5])continue;
    const lat=Number(f[4]),lng=Number(f[5]);if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)continue;
    const country=names.of(f[8])||f[8],region=regions.get(`${f[8]}.${f[10]}`)||'';
    const nameKeys=[...new Set([f[1],f[2],...f[3].split(',')].filter(Boolean).map(fold))];
    cities.push({id:f[0],name:f[1],country,countryCode:f[8],region,regionCode:f[10],lat,lng,population:Number(f[14])||0,nameKeys,key:fold([f[1],f[2],f[3],region,f[10],country,f[8]].join(' '))});
  }
  return cities;
}
export function findCities(cities,query){
  const q=fold(query.trim().slice(0,80)).replace(/,/g,' ').replace(/\s+/g,' ').trim();if(q.length<2)return [];
  const tokens=q.split(/\s+/);
  const score=name=>{
    if(name===q)return 1000;
    if(q.startsWith(name+' '))return 900;
    if(name.startsWith(q))return 800;
    const words=name.split(/\s+/);return words.every((word,i)=>tokens[i]&&word.startsWith(tokens[i]))?700+Math.min(20,words.length):100;
  };
  return cities.filter(c=>tokens.every(t=>c.key.includes(t))).map(city=>({city,rank:Math.max(...city.nameKeys.map((name,i)=>score(name)+(i===0?2:0)))}))
    .sort((a,b)=>b.rank-a.rank||b.city.population-a.city.population).slice(0,8).map(({city:{key,nameKeys,...city}})=>city);
}
export async function searchCities(query){
  const cities=await (citiesPromise||=Promise.all([readFile(new URL('./data/cities/cities500.txt',import.meta.url),'utf8'),readFile(new URL('./data/cities/admin1CodesASCII.txt',import.meta.url),'utf8')])
    .then(([text,regions])=>parseCities(text,parseRegions(regions))).catch(error=>{citiesPromise=undefined;throw error;}));
  return {cities:findCities(cities,query),totalCities:cities.length,source:'GeoNames cities500 · CC BY 4.0'};
}
