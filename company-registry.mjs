import { createHash } from 'node:crypto';

export const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}.]+/gu,' ').trim().replace(/\s+/g,' ');
const digest=value=>createHash('sha256').update(value).digest('hex').slice(0,24);
export function safeWebsite(value){try{const url=new URL(/^[a-z]+:/i.test(value||'')?value:`https://${value}`);return ['http:','https:'].includes(url.protocol)&&url.hostname.includes('.')?url.href:'';}catch{return '';}}
export function companyIdentity(row){
  const brand=row.brand||{},wikidata=brand.wikidata||row.brandWikidata;
  const name=brand.names?.primary||row.brandName||row.company;
  if(/^Q\d+$/.test(wikidata||''))return {id:`wikidata-${wikidata}`,name:wikidata==='Q95'?'Google':name,evidence:'source brand ID'};
  // Explicit identities are supplied by a reviewed source adapter, never inferred from a URL.
  if(row.verifiedCompanyId)return {id:row.verifiedCompanyId,name:row.company,evidence:row.identityEvidence||'reviewed source adapter'};
  if(fold(name)==='google')return {id:'wikidata-Q95',name:'Google',evidence:'name grouping; ownership unverified'};
  return {id:`name-${digest(fold(name))}`,name,evidence:'name grouping; ownership unverified'};
}
export function canonicalLocation(row){
  const identity=companyIdentity(row);
  return {...row,companyId:identity.id,company:identity.name,locationName:row.locationName||row.company,identityEvidence:identity.evidence,url:safeWebsite(row.url),sourceUrl:safeWebsite(row.sourceUrl),lastChecked:row.lastChecked||row.retrievedAt||new Date().toISOString()};
}
