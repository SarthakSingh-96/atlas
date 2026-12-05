import { DuckDBInstance } from '@duckdb/node-api';
import { resolve } from 'node:path';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';

export const globalDirectory=resolve('data/global');
export const sqlString=value=>`'${String(value).replaceAll("'","''")}'`;
export const sqlFold=value=>`trim(regexp_replace(lower(strip_accents(coalesce(${value},''))), '[^\\p{L}\\p{N}.]+', ' ', 'g'))`;
export async function readGlobalState(directory=globalDirectory){try{return JSON.parse(await readFile(resolve(directory,'state.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
export async function writeGlobalState(state,directory=globalDirectory){await mkdir(directory,{recursive:true});const file=resolve(directory,'state.json');await writeFile(file+'.tmp',JSON.stringify({...state,updatedAt:new Date().toISOString()},null,2));await rename(file+'.tmp',file);}
let instanceNumber=0;
export async function createGlobalEngine({memory='384MB',threads='2'}={}){return DuckDBInstance.create(':memory:',{threads,memory_limit:memory,preserve_insertion_order:'false',temp_directory:resolve(globalDirectory,'temp',`process-${process.pid}-${instanceNumber++}`),max_temp_directory_size:'12GB'});}
export async function createGlobalConnection(options){const engine=await createGlobalEngine(options),connection=await engine.connect();connection.atlasEngine=engine;return connection;}

export async function normalizeGlobalFile(connection,input,output){
  const raw=sqlString(input.replaceAll('\\','/')),target=sqlString(output.replaceAll('\\','/'));
  const columns=(await connection.runAndReadAll(`DESCRIBE SELECT * FROM read_parquet(${raw})`)).getRowObjectsJson().map(r=>r.column_name);
  for(const column of ['id','names','bbox','taxonomy','sources'])if(!columns.includes(column))throw Error(`Missing Overture column ${column}`);
  const brand=columns.includes('brand')?'brand':'NULL';
  const display=columns.includes('brand')?"coalesce(nullif(brand.names.primary,''),names.primary)":'names.primary';
  const folded=sqlFold(display);
  const identity=columns.includes('brand')?"CASE WHEN regexp_matches(brand.wikidata, '^Q[0-9]+$') THEN 'wikidata-'||brand.wikidata WHEN company_fold='google' THEN 'wikidata-Q95' ELSE 'name-'||substr(sha256(company_fold),1,24) END":"CASE WHEN company_fold='google' THEN 'wikidata-Q95' ELSE 'name-'||substr(sha256(company_fold),1,24) END";
  const select=columns.filter(c=>['id','names','brand','addresses','websites','taxonomy','basic_category','sources','confidence','operating_status'].includes(c)).map(c=>`p.${c}`).join(',');
  await connection.run(`COPY (WITH base AS (SELECT ${select}, ${brand==='NULL'?'NULL AS brand,':''} bbox.ymin::DOUBLE AS lat,bbox.xmin::DOUBLE AS lng,${display} AS company,${folded} AS company_fold FROM read_parquet(${raw}) p WHERE names.primary IS NOT NULL AND length(trim(names.primary))>0 AND bbox.ymin BETWEEN -85 AND 85 AND bbox.xmin BETWEEN -180 AND 180), identified AS (SELECT *,${identity} AS company_id FROM base) SELECT * REPLACE(CASE WHEN company_id='wikidata-Q95' THEN 'Google' ELSE company END AS company,CASE WHEN company_id='wikidata-Q95' THEN 'google' ELSE company_fold END AS company_fold) FROM identified) TO ${target} (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 100000)`);
  const result=(await connection.runAndReadAll(`SELECT count(*)::DOUBLE AS records FROM read_parquet(${target})`)).getRowObjectsJson()[0];
  return result.records;
}
export async function buildCompanyCatalog(connection,input,output){
  const source=sqlString(input.replaceAll('\\','/')),target=sqlString(output.replaceAll('\\','/'));
  await connection.run(`COPY (SELECT DISTINCT ON (company_fold) company_fold,company,CASE WHEN starts_with(company_id,'wikidata-') THEN company_id END AS brand_id,id,lat,lng,1.0 AS location_count FROM read_parquet(${source}) ORDER BY company_fold) TO ${target} (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 25000)`);
}
