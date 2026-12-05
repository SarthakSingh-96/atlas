import { resolve, basename } from 'node:path';
import { readFile } from 'node:fs/promises';
import { normalizeWorld } from './worldwide.mjs';
import { canonicalLocation } from './company-registry.mjs';
import { searchFold, findCompanies } from './company-search.mjs';
import { selectedCompanyIds } from './company-groups.mjs';
import { readGlobalState, globalDirectory, createGlobalEngine, sqlString, sqlFold } from './global-data.mjs';

export function createGlobalSearch({directory=globalDirectory}={}){
  const engines={},queues={names:Promise.resolve(),branches:Promise.resolve()};
  async function query(sql,signal,kind){
    const result=queues[kind].then(async()=>{
      if(signal?.aborted)throw new Error('Search canceled');
      const engine=await(engines[kind]||=createGlobalEngine({memory:kind==='names'?'128MB':'256MB',threads:kind==='names'?'1':'2'})),connection=await engine.connect(),interrupt=()=>connection.interrupt();signal?.addEventListener('abort',interrupt,{once:true});
      try{if(signal?.aborted)throw new Error('Search canceled');return (await connection.runAndReadAll(sql)).getRowObjectsJson();}
      finally{signal?.removeEventListener('abort',interrupt);connection.closeSync();}
    });queues[kind]=result.catch(()=>{});return result;
  }
  async function search(value,options={}){
    const execute=sql=>query(sql,options.signal,options.groupNames?'names':'branches');
    const state=await readGlobalState(directory),q=searchFold(value);
    if(!state?.files?.length||q.length<2)return {companies:[],total:0,globalLocations:state?.records||0,globalStatus:state?.status||'not-imported'};
    const paths=state.files.map(f=>sqlString(resolve(directory,basename(f.path)).replaceAll('\\','/'))).join(',');
    const table=`read_parquet([${paths}],union_by_name=true)`;
    const display='company',name='company_fold';
    const where=[];
    const tokens=(term,column)=>searchFold(term).split(' ').filter(Boolean).map(t=>`contains(${column},${sqlString(t)})`);
    if(options.companyId)where.push(`company_id IN (${selectedCompanyIds(value,options.companyId).map(sqlString).join(',')})`);
    else if(options.exactName)where.push(`${name}=${sqlString(q)}`);
    else{
      const domainQuery=!options.namesOnly&&/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#].*)?$/i.test(String(value).trim());
      if(domainQuery){let host='';try{host=new URL(/^https?:\/\//i.test(value)?value:`https://${value}`).hostname.replace(/^www\./,'');}catch{}where.push(`(contains(${name},${sqlString(host)}) OR contains(lower(coalesce(websites[1],'')),${sqlString(host)}))`);}
      else where.push(...tokens(value,name));
    }
    const rank=`CASE WHEN ${name}=${sqlString(q)} THEN 1000 WHEN starts_with(${name},${sqlString(q)}) THEN 800 ELSE 600 END`;
    const limit=Math.max(1,Math.min(100,Math.floor(options.limit||8))),offset=Math.max(0,Math.floor(options.offset||0));
    if(options.groupNames){
      if(state.files.every(f=>f.catalog)){
        const catalogs=state.files.map(f=>sqlString(resolve(directory,basename(f.catalog)).replaceAll('\\','/'))).join(',');
        const catalog=`read_parquet([${catalogs}],union_by_name=true)`;
        const grouped=(predicate,bounded=false)=>`SELECT company_fold,first(company) AS company,coalesce(max(brand_id),CASE WHEN company_fold='google' THEN 'wikidata-Q95' ELSE 'name-'||substr(sha256(company_fold),1,24) END) AS companyId,'overture-'||min(id) AS id,arg_min(lat,id) AS lat,arg_min(lng,id) AS lng FROM ${bounded?`(SELECT * FROM ${catalog} WHERE ${predicate} ORDER BY company_fold LIMIT ${limit*Math.max(16,state.files.length)})`:catalog} ${bounded?'':'WHERE '+predicate} GROUP BY company_fold`;
        let rows=await execute(`${grouped(`company_fold=${sqlString(q)}`)} LIMIT 1`);
        if(!rows.length){const prefix=`company_fold>=${sqlString(q)} AND company_fold<${sqlString(q+'\uffff')} AND ${tokens(value,name).join(' AND ')}`;
          rows=await execute(`SELECT * FROM (${grouped(prefix,true)}) ORDER BY ${rank} DESC,company,id LIMIT ${limit}`);
          if(!rows.length)rows=await execute(`SELECT * FROM (${grouped(tokens(value,name).join(' AND '),true)}) ORDER BY ${rank} DESC,company,id LIMIT ${limit}`);
        }
        return {companies:rows.map(({company_fold,locationCount,...r})=>({...r,source:'Overture Maps',release:state.release})),total:rows.length,globalLocations:state.records,globalStatus:state.status};
      }
      const rows=await execute(`WITH matches AS (SELECT id,${display},${name},company_id,lat,lng FROM ${table} WHERE ${where.join(' AND ')}), grouped AS (SELECT ${name},first(${display}) AS company,arg_min(company_id,CASE WHEN starts_with(company_id,'wikidata-') THEN 0 ELSE 1 END) AS companyId,'overture-'||min(id) AS id,arg_min(lat,id) AS lat,arg_min(lng,id) AS lng,count(*)::DOUBLE AS locationCount FROM matches GROUP BY ${name}) SELECT *,count(*) OVER()::DOUBLE AS match_total FROM grouped ORDER BY ${rank} DESC,company,id LIMIT ${limit} OFFSET ${offset}`);
      return {companies:rows.map(({match_total,company_fold,...r})=>({...r,source:'Overture Maps',release:state.release})),total:rows[0]?.match_total||0,globalLocations:state.records,globalStatus:state.status};
    }
    let pointIndex;try{pointIndex=JSON.parse(await readFile(resolve(directory,'points.json'),'utf8'));}catch{}
    if(options.companyId&&pointIndex?.release===state.release&&state.files.every(f=>pointIndex.files.some(p=>p.source===f.path))){
      const pointPaths=state.files.map(f=>sqlString(resolve(directory,basename(pointIndex.files.find(p=>p.source===f.path).path)).replaceAll('\\','/'))).join(',');
      const excluded=options.excludeIds?.length?` AND id NOT IN (${options.excludeIds.map(sqlString).join(',')})`:'';
      const points=await execute(`SELECT * FROM read_parquet([${pointPaths}],filename=true) WHERE company_id IN (${selectedCompanyIds(value,options.companyId).map(sqlString).join(',')})${excluded}`);
      const candidates=points.map(p=>({id:`overture-${p.id}`,company:String(value),companyId:p.company_id,matchedCompanyId:options.companyId,lat:p.lat,lng:p.lng,pointer:p}));
      const ranked=findCompanies(candidates,value,{...options,industry:'',locationQuery:'',websiteOnly:false,allMatches:true});
      const sourceFor=p=>{const file=state.files.find(f=>p.pointer.filename.endsWith('points-'+f.path));if(!file)throw Error('Point source missing');return file.path;};
      const predicates=[...tokens(options.industry,sqlFold('taxonomy.primary')),...tokens(options.locationQuery,sqlFold("concat_ws(' ',addresses[1].freeform,addresses[1].locality,addresses[1].region,addresses[1].country)"))];
      const columns=['id'];if(options.industry)columns.push('taxonomy');if(options.locationQuery)columns.push('addresses');if(options.websiteOnly){columns.push('websites');predicates.push("regexp_matches(coalesce(websites[1],''),'^(https?://|[a-zA-Z0-9-]+\\.)')");}
      if(options.excludeAtpIds?.length){columns.push('sources');predicates.push(`NOT coalesce(list_has_any(list_transform(sources,s->s.record_id),[${options.excludeAtpIds.map(sqlString).join(',')}]),false)`);}
      if(options.sort==='name')columns.push('company');
      if(predicates.length||options.sort==='name'){
        const groups=new Map(),accepted=new Map();for(const p of ranked.companies){const file=sourceFor(p),list=groups.get(file)||[];list.push(p);groups.set(file,list);}
        for(const [file,list] of groups){
          const path=sqlString(resolve(directory,basename(file)).replaceAll('\\','/'));
          // Materialize only the selected company's points before inspecting nested source fields.
          const data=await execute(`WITH selected AS MATERIALIZED (SELECT ${columns.join(',')} FROM read_parquet(${path},file_row_number=true) WHERE file_row_number IN (${list.map(p=>p.pointer.row_number).join(',')})) SELECT id${options.sort==='name'?',company':''} FROM selected ${predicates.length?'WHERE '+predicates.join(' AND '):''}`);
          for(const r of data)accepted.set(`overture-${r.id}`,r);
        }
        ranked.companies=ranked.companies.filter(p=>accepted.has(p.id)).map(p=>options.sort==='name'?{...p,company:accepted.get(p.id).company}:p);
        if(options.sort==='name')ranked.companies.sort((a,b)=>a.company.localeCompare(b.company)||a.id.localeCompare(b.id));ranked.total=ranked.companies.length;
      }
      const page=ranked.companies.slice(offset,offset+Math.max(limit,options.prefixLimit||0)),byFile=new Map(),records=new Map();
      for(const p of page){const file=sourceFor(p),list=byFile.get(file)||[];list.push(p);byFile.set(file,list);}
      for(const [file,list] of byFile){const path=sqlString(resolve(directory,basename(file)).replaceAll('\\','/'));const data=await execute(`SELECT * FROM read_parquet(${path},file_row_number=true) WHERE file_row_number IN (${list.map(p=>p.pointer.row_number).join(',')})`);for(const r of data)records.set(`overture-${r.id}`,r);}
      const companies=page.map(p=>{const r=records.get(p.id);if(!r)throw Error('Point source record missing');return {...canonicalLocation({...normalizeWorld({properties:r,geometry:{type:'Point',coordinates:[r.lng,r.lat]}},state.release),company:r.company,locationName:r.names.primary,lastChecked:state.updatedAt}),companyId:r.company_id,matchedCompanyId:options.companyId,distanceKm:p.distanceKm,coordinatePrecision:'Point from the full Overture Places release'};});
      return {companies,total:ranked.total,globalLocations:state.records,globalStatus:state.status};
    }
    where.push(...tokens(options.industry,sqlFold('taxonomy.primary')));
    where.push(...tokens(options.locationQuery,sqlFold("concat_ws(' ',addresses[1].freeform,addresses[1].locality,addresses[1].region,addresses[1].country)")));
    if(options.websiteOnly)where.push("regexp_matches(coalesce(websites[1],''),'^(https?://|[a-zA-Z0-9-]+\\.)')");
    const excludedIds=options.excludeIds||[],excludedAtp=options.excludeAtpIds||[];
    if(excludedIds.length)where.push(`id NOT IN (${excludedIds.map(sqlString).join(',')})`);
    if(excludedAtp.length)where.push(`NOT coalesce(list_has_any(list_transform(sources,s->s.record_id),[${excludedAtp.map(sqlString).join(',')}]),false)`);
    const center=options.center?.length===2&&options.center.every(Number.isFinite)?options.center:null;
    const distance=center?`6371*2*asin(sqrt(least(1.0,greatest(0.0,pow(sin(radians(lat-(${center[0]}))/2),2)+cos(radians(${center[0]}))*cos(radians(lat))*pow(sin(radians(lng-(${center[1]}))/2),2)))))`:'NULL::DOUBLE';
    const radius=Number.isFinite(options.radiusKm)?`WHERE distanceKm<=${options.radiusKm}`:'';
    const order=options.sort==='name'?'company,id':center?'distanceKm,company,id':`${rank} DESC,company,id`;
    // Count/sort a thin point projection first; read full nested source records only for page IDs.
    const points=await execute(`WITH candidates AS (SELECT id,company,company_fold,${distance} AS distanceKm FROM ${table} WHERE ${where.join(' AND ')}),filtered AS (SELECT * FROM candidates ${radius}) SELECT *,count(*) OVER()::DOUBLE AS match_total FROM filtered ORDER BY ${order} LIMIT ${Math.max(limit,options.prefixLimit||0)} OFFSET ${offset}`);
    let total=points[0]?.match_total;
    if(total===undefined&&offset>0)total=(await execute(`SELECT count(*)::DOUBLE AS n FROM (SELECT ${distance} AS distanceKm FROM ${table} WHERE ${where.join(' AND ')}) ${radius}`))[0].n;
    const byId=new Map();if(points.length){const records=await execute(`SELECT * FROM ${table} WHERE id IN (${points.map(p=>sqlString(p.id)).join(',')})`);for(const record of records)byId.set(record.id,record);}
    const companies=points.map(point=>{
      const r={...byId.get(point.id),distanceKm:point.distanceKm};
      const location=normalizeWorld({properties:r,geometry:{type:'Point',coordinates:[r.lng,r.lat]}},state.release);
      return {...canonicalLocation({...location,company:r.company,locationName:r.names?.primary||r.company,lastChecked:state.updatedAt}),companyId:r.company_id,matchedCompanyId:options.companyId||null,distanceKm:r.distanceKm,coordinatePrecision:'Point from the full Overture Places release'};
    });
    return {companies,total:total||0,globalLocations:state.records,globalStatus:state.status};
  }
  return {search,async close(){await Promise.all(Object.values(queues));for(const promise of Object.values(engines))(await promise).closeSync();}};
}
export const globalSearch=createGlobalSearch();

export async function combinedCompanySearch(store,query,options={}){
  const state=await readGlobalState();if(!state?.files?.length)return store.search(query,options);
  if(options.groupNames){
    const local=store.search(query,options),global=await globalSearch.search(query,options);
    return {...findCompanies([...local.companies,...global.companies],query,options),scope:global.globalStatus==='complete'?'global-release':'global-import-in-progress',globalLocations:global.globalLocations,globalStatus:global.globalStatus,indexedLocations:local.indexedLocations,unreadableTiles:local.unreadableTiles};
  }
  const rows=store.rowsForQuery(query,options),local=findCompanies(rows,options.companyId&&rows.length?rows[0].company:query,{...options,offset:0,allMatches:true}).companies;
  const ids=new Set(),atp=new Set();for(const r of rows)for(const id of [r.id,...(r.sources||[]).map(s=>s.recordId)]){if(id.startsWith('overture-'))ids.add(id.slice(9));else if(id.startsWith('atp-'))atp.add(id.slice(4));}
  const global=await globalSearch.search(query,{...options,offset:0,prefixLimit:(options.offset||0)+(options.limit||8),excludeIds:[...ids],excludeAtpIds:[...atp]});
  const merged=findCompanies([...local,...global.companies],options.companyId&&local.length?local[0].company:query,options);
  return {...merged,total:local.length+global.total,scope:global.globalStatus==='complete'?'global-release':'global-import-in-progress',globalLocations:global.globalLocations,globalStatus:global.globalStatus,indexedLocations:store.count(),unreadableTiles:store.stats().unreadableTiles};
}
