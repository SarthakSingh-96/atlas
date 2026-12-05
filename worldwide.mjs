import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const directory=resolve('data/world');
const FALLBACK_RELEASE='2026-09-23.1';
const tilePromises=new Map();
let initialization;
export function jsonProperty(value,fallback){try{return typeof value==='string'?JSON.parse(value):(value??fallback);}catch{return fallback;}}
export function normalizeWorld(feature,release){
  const p=feature.properties||{},names=jsonProperty(p.names,{}),taxonomy=jsonProperty(p.taxonomy,{}),address=jsonProperty(p.addresses,[])[0]||{};
  const coordinates=feature.geometry?.coordinates;
  const company=p['@name']||names.primary;
  if(!company||feature.geometry?.type!=='Point'||!coordinates?.every(Number.isFinite))return null;
  let website=jsonProperty(p.websites,[])[0]||'';
  if(website&&!/^[a-z]+:/i.test(website))website='https://'+website;
  try{if(!['http:','https:'].includes(new URL(website).protocol))website='';}catch{website='';}
  return {id:`overture-${p.id||feature.id}`,company,brand:jsonProperty(p.brand,null),nameAliases:names.common||[],provenance:jsonProperty(p.sources,[]),lat:coordinates[1],lng:coordinates[0],city:address.locality||'',country:address.country||'',address:[address.freeform,address.locality,address.region,address.country].filter(Boolean).join(', '),industry:(taxonomy.primary||p.basic_category||'place').replaceAll('_',' '),categoryCode:taxonomy.primary||p.basic_category||'place',categoryHierarchy:Array.isArray(taxonomy.hierarchy)?taxonomy.hierarchy:[],kind:'Business',url:website,sourceUrl:'https://docs.overturemaps.org/guides/places/',source:'Overture Maps',release,coordinatePrecision:'Place point from a vector tile (approximate)',retrievedAt:new Date().toISOString(),confidence:p.confidence??null,operatingStatus:p.operating_status||'unknown',jobs:null};
}
export function tileCoordinates(lat,lng,z=14){const n=2**z,r=Math.max(-85.0511287,Math.min(85.0511287,lat))*Math.PI/180;return [Math.min(n-1,Math.max(0,Math.floor((lng+180)/360*n))),Math.min(n-1,Math.max(0,Math.floor((1-Math.asinh(Math.tan(r))/Math.PI)/2*n)))];}
export function worldBounds(value){
  const b=(value||'').split(',').map(Number);
  if(b.length!==4||b.some(n=>!Number.isFinite(n))||b[0]<-85.0511287||b[2]>85.0511287||b[1]<-180||b[3]>180||b[0]>=b[2]||b[1]>=b[3])throw new Error('Choose a valid map area.');
  return b;
}
export function tilesForBounds(bounds){
  const [west,north]=tileCoordinates(bounds[2],bounds[1]);const [east,south]=tileCoordinates(bounds[0],bounds[3]);
  if((east-west+1)*(south-north+1)>64)throw new Error('Zoom in further to display business locations.');
  const tiles=[];for(let x=west;x<=east;x++)for(let y=north;y<=south;y++)tiles.push([x,y]);return tiles;
}
async function initialize(){
  await mkdir(directory,{recursive:true});
  let release=FALLBACK_RELEASE;
  try{const cached=JSON.parse(await readFile(resolve(directory,'release.json'),'utf8'));if(Date.now()-cached.checkedAt<86400000&&/^\d{4}-\d{2}-\d{2}\.\d+$/.test(cached.release))release=cached.release;else throw new Error();}
  catch{try{const catalog=await (await fetch('https://stac.overturemaps.org/catalog.json',{signal:AbortSignal.timeout(10000)})).json();if(/^\d{4}-\d{2}-\d{2}\.\d+$/.test(catalog.latest))release=catalog.latest;await writeFile(resolve(directory,'release.json'),JSON.stringify({release,checkedAt:Date.now()}));}catch{}}
  const url=`https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/places.pmtiles`;
  const source={getKey:()=>url,async getBytes(offset,length,signal){
    const response=await fetch(url,{headers:{Range:`bytes=${offset}-${offset+length-1}`},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)});
    if(response.status!==206)throw new Error('The worldwide data server did not return the requested tile range.');
    return {data:await response.arrayBuffer(),etag:response.headers.get('etag')||undefined,cacheControl:response.headers.get('cache-control')||undefined};
  }};
  const archive=new PMTiles(source);await archive.getHeader();
  return {archive,release};
}
export async function worldInfo(){const data=await (initialization||=initialize().catch(error=>{initialization=undefined;throw error;}));return {release:data.release,source:'Overture Maps worldwide places',detailZoom:14};}
async function tile(x,y){
  const {archive,release}=await (initialization||=initialize().catch(error=>{initialization=undefined;throw error;}));
  const key=`${release}-14-${x}-${y}`;
  if(tilePromises.has(key))return tilePromises.get(key);
  const promise=(async()=>{
    const file=resolve(directory,key+'.json');
    try{return JSON.parse(await readFile(file,'utf8'));}catch{}
    const entry=await archive.getZxy(14,x,y);const rows=[];
    if(entry){const decoded=new VectorTile(new PbfReader(entry.data));for(const layer of Object.values(decoded.layers))for(let i=0;i<layer.length;i++){const row=normalizeWorld(layer.feature(i).toGeoJSON(x,y,14),release);if(row)rows.push(row);}}
    await writeFile(file,JSON.stringify(rows));return rows;
  })().catch(error=>{tilePromises.delete(key);throw error;});
  tilePromises.set(key,promise);if(tilePromises.size>80)tilePromises.delete(tilePromises.keys().next().value);
  return promise;
}
export async function worldLocations(bounds){
  const coords=tilesForBounds(bounds),rows=[],seen=new Set();let index=0;
  await Promise.all(Array.from({length:Math.min(4,coords.length)},async()=>{while(index<coords.length){const [x,y]=coords[index++];for(const o of await tile(x,y)){if(o.lat<bounds[0]||o.lat>bounds[2]||o.lng<bounds[1]||o.lng>bounds[3]||seen.has(o.id))continue;seen.add(o.id);rows.push(o);}}}));
  const info=await worldInfo();return {...info,locations:rows,bounds,total:rows.length,tiles:coords.length,truncated:false};
}
