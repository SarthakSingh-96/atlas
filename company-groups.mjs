import { createHash } from 'node:crypto';
import { fold } from './company-registry.mjs';
// Group exact-name source records alongside identified brands without claiming verified ownership.
export function selectedCompanyIds(query,companyId){
  const ids=[companyId];if(companyId?.startsWith('wikidata-'))ids.push(`name-${createHash('sha256').update(fold(query)).digest('hex').slice(0,24)}`);return [...new Set(ids.filter(Boolean))];
}
export const companyMember=(row,id)=>row.companyId===id||row.matchedCompanyId===id;
