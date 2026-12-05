import { createHash } from 'node:crypto';
import { safeWebsite } from './company-registry.mjs';

export const GOOGLE_LOCATIONS_URL='https://about.google/company-info/locations/';
function text(value){return String(value||'').replace(/<br\s*\/?\s*>/gi,', ').replace(/<[^>]*>/g,'').replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>String.fromCodePoint(n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n))).replace(/&(amp|quot|apos|lt|gt|nbsp);/g,(_,n)=>({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[n])).replace(/\s+/g,' ').trim();}
const id=value=>createHash('sha256').update(value).digest('hex').slice(0,24);
export function googleOffices(html,{checkedAt=new Date().toISOString()}={}){
  const rows=[],unresolved=[];let city='';
  // Read only Google's own directory markup; no Google Maps requests or geocoding.
  const blocks=/<div\b[^>]*data-city-name="([^"]+)"[^>]*>|<li\b([^>]*data-building-name="[^"]+"[^>]*)>([\s\S]*?)<\/li>/g;
  for(const match of html.matchAll(blocks)){
    if(match[1]){city=text(match[1]);continue;}
    const name=text(match[2].match(/data-building-name="([^"]+)"/)?.[1]),coords=match[2].match(/data-coords="([^"]+)"/)?.[1]?.split(',').map(Number);
    const address=text(match[3].match(/<p\b[^>]*class="[^"]*js-accordion-location-address[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1]);
    const record={id:`google-office-${id(`${name}|${address}`)}`,company:'Google',verifiedCompanyId:'wikidata-Q95',identityEvidence:'Google official office directory',companyAliases:[name,`Google ${city}`],locationName:name,city,address,country:'',industry:'software company',categoryCode:'software_company',kind:'Office',url:'https://about.google/',source:'Google official office directory',sourceUrl:GOOGLE_LOCATIONS_URL,release:checkedAt.slice(0,10),retrievedAt:checkedAt,lastChecked:checkedAt,coordinatePrecision:'Coordinates published by Google in its official office directory',operatingStatus:'Listed by company; operating status not independently checked',license:'Official directory; factual addresses and coordinates',jobs:null};
    if(coords?.length===2&&coords.every(Number.isFinite)&&Math.abs(coords[0])<=85&&Math.abs(coords[1])<=180&&address)rows.push({...record,lat:coords[0],lng:coords[1]});else unresolved.push(record);
  }
  if(!rows.length)throw Error('Google directory structure changed or contains no valid coordinates. Existing records were preserved.');
  return {rows,unresolved};
}
export function allThePlaces(collection,{spider,release='',checkedAt=new Date().toISOString()}={}){
  if(collection?.type!=='FeatureCollection'||!Array.isArray(collection.features))throw Error('Expected an AllThePlaces GeoJSON FeatureCollection');
  const rows=[],unresolved=[];
  for(const feature of collection.features){
    const p=feature.properties||{},coords=feature.geometry?.coordinates,company=p.brand||p.name;
    const address=p['addr:full']||[p['addr:street_address']||[p['addr:housenumber'],p['addr:street']].filter(Boolean).join(' '),p['addr:city'],p['addr:state'],p['addr:postcode'],p['addr:country']].filter(Boolean).join(', ');
    const row={id:`atp-${feature.id||id(`${p['@spider']||spider}|${p.ref||p.website||JSON.stringify(coords)}|${company}`)}`,company,locationName:p.name||company,brandName:p.brand,brandWikidata:p['brand:wikidata'],city:p['addr:city']||'',country:p['addr:country']||'',address,industry:p.shop||p.amenity||p.office||p.tourism||'Business',kind:'Business',url:safeWebsite(p.website),source:'AllThePlaces',sourceUrl:safeWebsite(p['@source_uri'])||'https://www.alltheplaces.xyz/',release,retrievedAt:checkedAt,lastChecked:checkedAt,sourceCheckedAt:p['@timestamp']||null,coordinatePrecision:'Point supplied by AllThePlaces store-locator output',operatingStatus:'unknown',license:'CC0-1.0',spider:p['@spider']||spider,provenance:[{dataset:'AllThePlaces',recordId:feature.id,sourceUrl:p['@source_uri'],license:'CC0-1.0'}],jobs:null};
    const categories={fast_food:'fast_food_restaurant',cafe:'cafe',restaurant:'restaurant',furniture:'furniture_store',supermarket:'supermarket',coffee_shop:'coffee_shop'};
    row.categoryCode=categories[row.industry]||'';row.industry=row.categoryCode?row.categoryCode.replaceAll('_',' '):row.industry;
    row.sourceCheckedAt=collection.dataset_attributes?.['spider:collection_time']||row.sourceCheckedAt;
    row.locationName=[p.name||company,p.branch].filter(Boolean).join(' — ');
    if(company&&feature.geometry?.type==='Point'&&coords?.length>=2&&coords.slice(0,2).every(Number.isFinite)&&Math.abs(coords[1])<=85&&Math.abs(coords[0])<=180)rows.push({...row,lat:coords[1],lng:coords[0]});else unresolved.push(row);
  }
  if(!rows.length)throw Error('No valid places found; existing records were preserved.');
  return {rows,unresolved};
}
