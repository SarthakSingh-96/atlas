import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { canonicalLocation, fold } from './company-registry.mjs';
import { findCompanies, distanceKm } from './company-search.mjs';
import { selectedCompanyIds } from './company-groups.mjs';

const valid=row=>row&&typeof row.id==='string'&&typeof row.company==='string'&&row.company.trim()&&Number.isFinite(row.lat)&&Number.isFinite(row.lng)&&Math.abs(row.lat)<=85&&Math.abs(row.lng)<=180;
const priority=row=>row.source==='Google official office directory'?3:row.source==='AllThePlaces'?2:1;
const streetKey=value=>fold(String(value||'').split(',')[0]).replace(/\b(street|avenue|road|drive|boulevard|lane|court)\b/g,n=>({street:'st',avenue:'ave',road:'rd',drive:'dr',boulevard:'blvd',lane:'ln',court:'ct'}[n]));
export function createCompanyStore(path=resolve('data/company-index.sqlite')){
  if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
  const db=new DatabaseSync(path,{timeout:10000});
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY,name TEXT NOT NULL,name_fold TEXT NOT NULL,evidence TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS company_names ON companies(name_fold);
    CREATE TABLE IF NOT EXISTS locations(id TEXT PRIMARY KEY,company_id TEXT NOT NULL REFERENCES companies(id),name_fold TEXT NOT NULL,domain TEXT NOT NULL,lat REAL NOT NULL,lng REAL NOT NULL,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS company_locations ON locations(company_id,lat,lng);
    CREATE INDEX IF NOT EXISTS location_names ON locations(name_fold);
    CREATE INDEX IF NOT EXISTS map_locations ON locations(lat,lng);
    CREATE TABLE IF NOT EXISTS company_aliases(alias TEXT NOT NULL,company_id TEXT NOT NULL REFERENCES companies(id),lat REAL NOT NULL,lng REAL NOT NULL,evidence TEXT NOT NULL,PRIMARY KEY(alias,company_id,lat,lng));
    CREATE TABLE IF NOT EXISTS observations(id TEXT PRIMARY KEY,location_id TEXT NOT NULL REFERENCES locations(id),source TEXT NOT NULL,checked_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS imports(key TEXT PRIMARY KEY,version TEXT NOT NULL,checked_at TEXT NOT NULL,records INTEGER NOT NULL);
  `);
  const company=db.prepare('INSERT INTO companies VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING');
  const getCompany=db.prepare('SELECT name FROM companies WHERE id=?');
  const alias=db.prepare('INSERT OR IGNORE INTO company_aliases VALUES (?,?,?,?,?)');
  const findAliases=db.prepare('SELECT * FROM company_aliases WHERE alias=?');
  const put=db.prepare('INSERT INTO locations VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET company_id=excluded.company_id,name_fold=excluded.name_fold,domain=excluded.domain,lat=excluded.lat,lng=excluded.lng,data=excluded.data');
  const observe=db.prepare('INSERT INTO observations VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET location_id=excluded.location_id,source=excluded.source,checked_at=excluded.checked_at');
  const previous=db.prepare('SELECT l.data FROM observations o JOIN locations l ON l.id=o.location_id WHERE o.id=?');
  const nearby=db.prepare('SELECT data FROM locations WHERE company_id=? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?');
  const checkpoint=db.prepare('INSERT INTO imports VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET version=excluded.version,checked_at=excluded.checked_at,records=excluded.records');
  let failures=0;
  function add(rows,{key=null,version=''}={}){
    let accepted=0,rejected=0,merged=0;db.exec('BEGIN IMMEDIATE');
    try{for(const input of rows){
      if(!valid(input)){rejected++;continue;}
      let row=canonicalLocation(input);
      if(!row.companyId.startsWith('wikidata-'))for(const match of findAliases.all(fold(row.locationName))){
        // A reviewed official alias must also be geographically consistent with that office.
        if(distanceKm([row.lat,row.lng],[match.lat,match.lng])<.25){row={...row,companyId:match.company_id,company:getCompany.get(match.company_id).name,identityEvidence:match.evidence};break;}
      }
      const existingName=getCompany.get(row.companyId)?.name;if(existingName)row.company=existingName;
      let old=previous.get(row.id);old=old?JSON.parse(old.data):null;let obsolete=null;
      if(row.companyId.startsWith('wikidata-')){
        for(const candidate of nearby.all(row.companyId,row.lat-.001,row.lat+.001,row.lng-.0015,row.lng+.0015)){
          const value=JSON.parse(candidate.data);
          // Conservative cross-source merge: identity + near-identical point + matching address/name.
          const officialPair=[value.source,row.source].includes('Google official office directory');
          const sameType=fold(value.industry)===fold(row.industry)||officialPair&&[value.industry,row.industry].every(i=>/^(software company|corporate or business office|business office|office)$/i.test(i||''));
          const sameName=fold(row.locationName)===fold(value.locationName)||(value.companyAliases||[]).some(n=>fold(n)===fold(row.locationName))||(row.companyAliases||[]).some(n=>fold(n)===fold(value.locationName));
          const sameAddress=row.address&&value.address&&(fold(row.address)===fold(value.address)||officialPair&&streetKey(row.address)===streetKey(value.address));
          if(value.id!==old?.id&&value.source!==row.source&&sameType&&distanceKm([value.lat,value.lng],[row.lat,row.lng])<(officialPair?.075:.03)&&(sameAddress||sameName)){obsolete=old;old=value;merged++;break;}
        }
      }
      const datedRelease=old&&/^\d{4}-\d{2}-\d{2}/.test(old.release||'')&&/^\d{4}-\d{2}-\d{2}/.test(row.release||'');
      if(old&&!obsolete&&priority(old)===priority(row)&&(datedRelease&&old.release>row.release||(old.release||'')===(row.release||'')&&old.companyId===row.companyId&&Date.parse(old.lastChecked)>=Date.parse(row.lastChecked))){accepted++;continue;}
      const evidence={source:row.source||'Unknown',sourceUrl:row.sourceUrl||'',recordId:row.id,release:row.release||'',lastChecked:row.lastChecked,license:row.license||'',provenance:row.provenance||[]};
      const sources=new Map([...(obsolete?.sources||[]),...(old?.sources||[])].map(s=>[s.recordId,s]));sources.set(row.id,evidence);
      const result={...(old&&priority(old)>priority(row)?old:row),id:old?.id||row.id,sources:[...sources.values()]};
      let domain='';try{domain=new URL(result.url).hostname.replace(/^www\./,'');}catch{}
      company.run(result.companyId,result.company,fold(result.company),result.identityEvidence);
      for(const name of row.companyAliases||[])alias.run(fold(name),row.companyId,row.lat,row.lng,row.identityEvidence);
      put.run(result.id,result.companyId,fold(result.company),fold(domain),result.lat,result.lng,JSON.stringify(result));
      observe.run(row.id,result.id,row.source||'Unknown',row.lastChecked);accepted++;
      if(obsolete){db.prepare('UPDATE observations SET location_id=? WHERE location_id=?').run(result.id,obsolete.id);db.prepare('DELETE FROM locations WHERE id=?').run(obsolete.id);}
    }
    if(key)checkpoint.run(key,version,new Date().toISOString(),accepted);db.exec('COMMIT');}
    catch(error){db.exec('ROLLBACK');throw error;}
    return {accepted,rejected,merged};
  }
  function relinkOfficialAliases(){
    // Revisits only alias candidates; importing official data does not rescan all locations.
    let linked=0;for(const match of db.prepare('SELECT DISTINCT alias FROM company_aliases').all()){
      const rows=db.prepare('SELECT data FROM locations WHERE name_fold=?').all(match.alias).map(r=>JSON.parse(r.data));
      const before=rows.filter(r=>r.companyId.startsWith('name-')).length;if(before){add(rows);linked+=before;}
    }return linked;
  }
  function inBounds(bounds){return db.prepare('SELECT data FROM locations WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?').all(bounds[0],bounds[2],bounds[1],bounds[3]).map(r=>JSON.parse(r.data));}
  function stats(){return {...db.prepare('SELECT count(*) AS locations,count(DISTINCT company_id) AS companies FROM locations').get(),sources:db.prepare('SELECT source,count(*) AS observations FROM observations GROUP BY source').all(),imports:db.prepare('SELECT * FROM imports ORDER BY key').all(),unreadableTiles:failures};}
  async function backfill(directory=resolve('data/world')){
    let files;try{files=await readdir(directory);}catch(error){if(error.code==='ENOENT')return;throw error;}
    for(const name of files.filter(n=>/^\d{4}-\d{2}-\d{2}\.\d+-14-\d+-\d+\.json$/.test(n))){
      try{const path=resolve(directory,name),info=await stat(path),version=`${info.size}:${info.mtimeMs}`;if(db.prepare('SELECT version FROM imports WHERE key=?').get(name)?.version===version)continue;
        const rows=JSON.parse(await readFile(path,'utf8'));if(!Array.isArray(rows))throw new SyntaxError('Invalid tile');add(rows,{key:name,version});
      }catch(error){failures++;if(!['SyntaxError'].includes(error.name)&&error.code!=='ENOENT')throw error;}
    }
  }
  function rowsForQuery(query,options={}){
    const q=fold(query);if(q.length<2)return [];
    let where,params;
    if(options.companyId){params=selectedCompanyIds(query,options.companyId);where=`company_id IN (${params.map(()=>'?').join(',')})`;}
    else if(options.exactName){where='company_id IN (SELECT id FROM companies WHERE name_fold=?)';params=[q];}
    else{
      const domainQuery=!options.namesOnly&&/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#].*)?$/i.test(String(query).trim());
      if(domainQuery){let host='';try{host=fold(new URL(/^https?:\/\//i.test(query)?query:`https://${query}`).hostname.replace(/^www\./,''));}catch{}
        where='(name_fold LIKE ? OR domain LIKE ?)';params=[`%${host}%`,`%${host}%`];
      }else{where=`company_id IN (SELECT id FROM companies WHERE ${q.split(' ').map(()=> 'name_fold LIKE ?').join(' AND ')})`;params=q.split(' ').map(t=>`%${t}%`);}
    }
    return db.prepare(`SELECT data FROM locations WHERE ${where}`).all(...params).map(r=>{const row=JSON.parse(r.data);return options.companyId&&row.companyId!==options.companyId?{...row,matchedCompanyId:options.companyId}:row;});
  }
  function count(){return db.prepare('SELECT count(*) AS n FROM locations').get().n;}
  function search(query,options={}){
    let rows;
    if(options.groupNames&&options.namesOnly){
      const q=fold(query),tokens=q.split(' ').filter(Boolean);if(q.length<2)rows=[];else{
        const where=tokens.map(()=> 'name_fold LIKE ?').join(' AND '),params=tokens.map(t=>`%${t}%`);
        rows=db.prepare(`SELECT (SELECT data FROM locations WHERE company_id=c.id LIMIT 1) AS data FROM (SELECT id FROM companies WHERE ${where} ORDER BY CASE WHEN name_fold=? THEN 1000 WHEN name_fold LIKE ? THEN 800 ELSE 600 END DESC,name_fold,CASE WHEN id LIKE 'wikidata-%' THEN 0 ELSE 1 END LIMIT ?) c`).all(...params,q,q+'%',Math.min(200,(options.limit||8)*2)).filter(r=>r.data).map(r=>JSON.parse(r.data));
      }
    }else rows=rowsForQuery(query,options);
    const result=findCompanies(rows,options.companyId&&rows.length?rows[0].company:query,{...options,exactName:options.companyId?true:options.exactName});
    return {...result,indexedLocations:count(),scope:'imported-and-explored',unreadableTiles:failures};
  }
  return {add,search,rowsForQuery,count,backfill,stats,inBounds,relinkOfficialAliases,close:()=>db.close()};
}
