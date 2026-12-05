import { searchCities } from './cities.mjs';
import { companyIndex, parseHybridQuery } from './company-search.mjs';

export async function hybridSearch(value,{mode='all',center=null}={}){
  const query=parseHybridQuery(value);if(query.text.length<2)return {query,places:[],companies:[],companyTotal:0,companyScope:'explored-areas'};
  const unsupportedNearby=query.placeQuery&&/^(me|here|my location)$/i.test(query.placeQuery);
  const wantsPlaces=!unsupportedNearby&&(mode==='all'||mode==='places'||Boolean(query.placeQuery));
  const [placeResult]=await Promise.allSettled([wantsPlaces?searchCities(query.placeQuery||query.text):Promise.resolve({cities:[]})]);
  const places=placeResult.status==='fulfilled'?placeResult.value.cities:[],resolvedPlace=query.placeQuery?places[0]||null:null;
  const errors=[];if(placeResult.status==='rejected')errors.push('Place search is temporarily unavailable.');
  if(unsupportedNearby)errors.push('Use a city name after “in” or “near”, or choose your location with Change saved location.');
  let result={companies:[],total:0,indexedLocations:0,scope:'explored-areas',unreadableTiles:0};
  if(mode!=='places'&&mode!=='categories'){
    try{result=await companyIndex.search(query.placeQuery&&!resolvedPlace?query.text:query.term,{center:resolvedPlace?[resolvedPlace.lat,resolvedPlace.lng]:center,radiusKm:resolvedPlace?25:null,groupNames:true,limit:12});}
    catch{errors.push('Company search is temporarily unavailable.');}
  }
  if(result.unreadableTiles)errors.push('Some explored locations could not be read.');
  return {query,places,companies:result.companies,companyTotal:result.total,indexedLocations:result.indexedLocations,companyScope:result.scope,resolvedPlace,companyRadiusKm:resolvedPlace?25:null,errors};
}
