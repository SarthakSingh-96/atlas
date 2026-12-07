import { fold } from './company-registry.mjs';

const country=value=>({usa:'us','united states':'us','united states of america':'us',uk:'gb','united kingdom':'gb','great britain':'gb'})[fold(value)]||fold(value);
const street=value=>fold(value).replace(/\b(street|avenue|road|boulevard|drive|lane|court)\b/g,word=>({street:'st',avenue:'ave',road:'rd',boulevard:'blvd',drive:'dr',lane:'ln',court:'ct'})[word]);
export function matchJobLocations(job,locations,companyId){
  return {...job,locations:job.locations.map(location=>{
    const basic={...location,atlasLocationId:null,matchLevel:location.street?'address':location.city?'city':job.workplace==='remote'?'remote':'unresolved'};
    if(!location.street||!location.city||!location.country||!/[0-9]/.test(location.street))return basic;
    const matches=locations.filter(row=>row.companyId===companyId&&/^(source brand ID|reviewed|official)/i.test(row.identityEvidence||'')&&!/unverified/i.test(row.identityEvidence||'')&&fold(row.city)===fold(location.city)&&country(row.country)===country(location.country)&&street(String(row.address||'').split(',')[0])===street(location.street));
    if(matches.length===1)return {...basic,atlasLocationId:matches[0].id,matchLevel:'address'};
    return basic;
  })};
}
