import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fold } from './company-registry.mjs';
import { boardFromUrl } from './jobs-adapters.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,32);
const json=value=>value?JSON.parse(value):null;
const staleAfter=24*60*60*1000;
export function canonicalJobUrl(value){const url=new URL(value);for(const key of [...url.searchParams.keys()])if(/^(utm_|gh_src$|lever-source$)/i.test(key))url.searchParams.delete(key);url.searchParams.sort();return url.href;}

export function createJobsStore(path=resolve('data/jobs.sqlite'),{now=()=>new Date()}={}) {
  if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
  const db=new DatabaseSync(path,{timeout:10000});
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS job_employers(company_id TEXT PRIMARY KEY,name TEXT NOT NULL,website TEXT NOT NULL DEFAULT '',discovery_status TEXT NOT NULL DEFAULT 'unconnected',last_discovery_at TEXT,error TEXT);
    CREATE TABLE IF NOT EXISTS job_sources(id TEXT PRIMARY KEY,company_id TEXT NOT NULL REFERENCES job_employers(company_id),provider TEXT NOT NULL,board TEXT NOT NULL,region TEXT NOT NULL,careers_url TEXT NOT NULL,evidence TEXT NOT NULL,last_attempt_at TEXT,last_success_at TEXT,error TEXT,UNIQUE(company_id,provider,board,region));
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,source_id TEXT NOT NULL REFERENCES job_sources(id),company_id TEXT NOT NULL,external_id TEXT NOT NULL,canonical_url TEXT NOT NULL,title TEXT NOT NULL,search_text TEXT NOT NULL,workplace TEXT NOT NULL,status TEXT NOT NULL,first_seen_at TEXT NOT NULL,last_seen_at TEXT NOT NULL,missing_since TEXT,data TEXT NOT NULL,UNIQUE(source_id,external_id));
    CREATE INDEX IF NOT EXISTS jobs_company ON jobs(company_id,status,last_seen_at);
    CREATE TABLE IF NOT EXISTS job_locations(id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,location_text TEXT NOT NULL,city TEXT NOT NULL,atlas_location_id TEXT,match_level TEXT NOT NULL,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS job_sync_runs(id INTEGER PRIMARY KEY,source_id TEXT NOT NULL REFERENCES job_sources(id),started_at TEXT NOT NULL,finished_at TEXT,status TEXT NOT NULL,records INTEGER NOT NULL DEFAULT 0,error TEXT);
  `);
  if(!db.prepare('PRAGMA table_info(job_employers)').all().some(column=>column.name==='discovery_details'))db.exec("ALTER TABLE job_employers ADD COLUMN discovery_details TEXT NOT NULL DEFAULT '{}'");
  function employer({companyId,company,website=''}){
    if(typeof companyId!=='string'||!companyId||companyId.length>120||typeof company!=='string'||!company.trim())throw Error('Choose a valid company.');
    db.prepare(`INSERT INTO job_employers(company_id,name,website) VALUES(?,?,?) ON CONFLICT(company_id) DO UPDATE SET name=excluded.name,website=CASE WHEN excluded.website<>'' THEN excluded.website ELSE website END`).run(companyId,company.trim().slice(0,200),website);
    return db.prepare('SELECT * FROM job_employers WHERE company_id=?').get(companyId);
  }
  function discovered(context,result){
    employer(context);db.prepare('UPDATE job_employers SET discovery_status=?,last_discovery_at=?,error=?,discovery_details=? WHERE company_id=?').run(result.status,now().toISOString(),result.error||null,JSON.stringify({pages:result.pages||[],unsupportedSources:result.unsupportedSources||[]}),context.companyId);
    for(const source of result.sources||[])connect(context,source);
  }
  function connect(context,source){
    employer(context);const parsed=boardFromUrl(source.careersUrl);if(!parsed||parsed.provider!==source.provider||parsed.board!==source.board||parsed.region!==(source.region||'global'))throw Error('Choose a supported, complete careers-board URL.');
    const id=hash([context.companyId,parsed.provider,parsed.region,parsed.board].join(':'));
    db.prepare(`INSERT INTO job_sources(id,company_id,provider,board,region,careers_url,evidence) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET evidence=excluded.evidence,careers_url=excluded.careers_url`).run(id,context.companyId,parsed.provider,parsed.board,parsed.region,parsed.careersUrl,JSON.stringify(source.evidence||{type:'provided-careers-url',url:parsed.careersUrl}));
    db.prepare("UPDATE job_employers SET discovery_status='connected',error=NULL WHERE company_id=?").run(context.companyId);return id;
  }
  function sources(companyId){return db.prepare(`SELECT s.*,e.name AS company,e.website FROM job_sources s JOIN job_employers e ON e.company_id=s.company_id ${companyId?'WHERE s.company_id=?':''} ORDER BY last_success_at,id`).all(...companyId?[companyId]:[]).map(row=>({...row,evidence:json(row.evidence)}));}
  function begin(sourceId){const at=now().toISOString();db.prepare('UPDATE job_sources SET last_attempt_at=? WHERE id=?').run(at,sourceId);return Number(db.prepare("INSERT INTO job_sync_runs(source_id,started_at,status) VALUES(?,?,'running')").run(sourceId,at).lastInsertRowid);}
  function failure(sourceId,runId,error){const message=String(error?.message||error).slice(0,500);db.prepare('UPDATE job_sources SET error=? WHERE id=?').run(message,sourceId);db.prepare("UPDATE job_sync_runs SET finished_at=?,status='error',error=? WHERE id=?").run(now().toISOString(),message,runId);}
  function snapshot(source,runId,result){
    if(result.complete!==true||!Array.isArray(result.jobs))throw Error('Only a complete successful job snapshot can replace records.');
    if(new Set(result.jobs.map(job=>job.externalId)).size!==result.jobs.length)throw Error('Duplicate job IDs in snapshot.');
    const at=now().toISOString(),ids=new Set();db.exec('BEGIN IMMEDIATE');
    try{
      const put=db.prepare(`INSERT INTO jobs(id,source_id,company_id,external_id,canonical_url,title,search_text,workplace,status,first_seen_at,last_seen_at,data) VALUES(?,?,?,?,?,?,?,?,'open',?,?,?) ON CONFLICT(id) DO UPDATE SET canonical_url=excluded.canonical_url,title=excluded.title,search_text=excluded.search_text,workplace=excluded.workplace,status='open',last_seen_at=excluded.last_seen_at,missing_since=NULL,data=excluded.data`);
      const location=db.prepare('INSERT INTO job_locations VALUES(?,?,?,?,?,?,?)');
      for(const job of result.jobs){
        if(!job.externalId||!job.title||!job.applyUrl)throw Error('Invalid job in snapshot.');
        const id=hash(source.id+':'+job.externalId);ids.add(id);
        put.run(id,source.id,source.company_id,job.externalId,canonicalJobUrl(job.jobUrl||job.applyUrl),job.title,fold([job.title,job.description,job.department,...job.locations.map(loc=>loc.text)].join(' ')),job.workplace,at,at,JSON.stringify(job));
        db.prepare('DELETE FROM job_locations WHERE job_id=?').run(id);
        job.locations.forEach((loc,index)=>location.run(hash(id+':'+index),id,loc.text||'',loc.city||'',loc.atlasLocationId||null,loc.matchLevel||(loc.street?'address':loc.city?'city':job.workplace==='remote'?'remote':'unresolved'),JSON.stringify(loc)));
      }
      for(const previous of db.prepare("SELECT id,missing_since FROM jobs WHERE source_id=? AND status='open'").all(source.id))if(!ids.has(previous.id)){
        // A second complete snapshot at least a day later confirms disappearance.
        if(previous.missing_since&&Date.parse(at)-Date.parse(previous.missing_since)>=staleAfter)db.prepare("UPDATE jobs SET status='closed' WHERE id=?").run(previous.id);
        else db.prepare('UPDATE jobs SET missing_since=coalesce(missing_since,?) WHERE id=?').run(at,previous.id);
      }
      db.prepare('UPDATE job_sources SET last_success_at=?,error=NULL WHERE id=?').run(at,source.id);
      db.prepare("UPDATE job_sync_runs SET finished_at=?,status='success',records=? WHERE id=?").run(at,result.jobs.length,runId);db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function list(companyId,{query='',location='',locationId='',workplace='',page=0,limit=20}={}){
    const sourceRows=sources(companyId),info=db.prepare('SELECT * FROM job_employers WHERE company_id=?').get(companyId);
    const filters=["j.company_id=?","j.status='open'"],params=[companyId];
    for(const token of fold(query).split(' ').filter(Boolean)){filters.push('instr(j.search_text,?)>0');params.push(token);}
    if(workplace){filters.push('j.workplace=?');params.push(workplace);}
    if(location){filters.push('EXISTS(SELECT 1 FROM job_locations l WHERE l.job_id=j.id AND instr(lower(l.location_text),lower(?))>0)');params.push(location);}
    if(locationId){filters.push('EXISTS(SELECT 1 FROM job_locations l WHERE l.job_id=j.id AND l.atlas_location_id=?)');params.push(locationId);}
    const cte=`WITH ranked AS (SELECT j.*,row_number() OVER(PARTITION BY j.canonical_url ORDER BY j.last_seen_at DESC,j.id) AS position FROM jobs j WHERE ${filters.join(' AND ')}), visible AS (SELECT * FROM ranked WHERE position=1)`;
    const total=db.prepare(cte+' SELECT count(*) AS n FROM visible').get(...params).n;
    const rows=db.prepare(cte+' SELECT * FROM visible ORDER BY first_seen_at DESC,title,id LIMIT ? OFFSET ?').all(...params,limit,page*limit);
    const jobs=rows.map(row=>({...json(row.data),id:row.id,firstSeenAt:row.first_seen_at,lastSeenAt:row.last_seen_at,possiblyClosed:!!row.missing_since,sources:db.prepare('SELECT s.provider,s.careers_url AS careersUrl,s.last_success_at AS lastSuccessAt,s.error FROM jobs j JOIN job_sources s ON s.id=j.source_id WHERE j.company_id=? AND j.canonical_url=? AND j.status=\'open\'').all(companyId,row.canonical_url)}));
    const status=!sourceRows.length?(info?.discovery_status||'unconnected'):sourceRows.some(source=>source.error)?'error':sourceRows.some(source=>!source.last_success_at)?'pending':sourceRows.some(source=>now().getTime()-Date.parse(source.last_success_at)>staleAfter)?'stale':'ready';
    return {companyId,company:info?.name||'',jobs,total,page,limit,status,error:info?.error||null,lastDiscoveryAt:info?.last_discovery_at||null,discoveryDetails:json(info?.discovery_details)||{},sources:sourceRows.map(source=>({id:source.id,provider:source.provider,board:source.board,careersUrl:source.careers_url,evidence:source.evidence,lastSuccessAt:source.last_success_at,lastAttemptAt:source.last_attempt_at,error:source.error})),coverage:'Connected public job boards only. Openings are company-wide; a branch match has not been established.'};
  }
  function stats(){return {employers:db.prepare('SELECT count(*) AS n FROM job_employers').get().n,sources:db.prepare('SELECT count(*) AS n FROM job_sources').get().n,openPostings:db.prepare("SELECT count(*) AS n FROM jobs WHERE status='open'").get().n,lastRuns:db.prepare('SELECT * FROM job_sync_runs ORDER BY id DESC LIMIT 20').all()};}
  return {employer,discovered,connect,sources,begin,failure,snapshot,list,stats,close:()=>db.close()};
}
