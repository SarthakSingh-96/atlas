import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { globalDirectory, readGlobalState, createGlobalConnection, sqlString } from '../global-data.mjs';
const state=await readGlobalState();if(!state?.files?.length)throw Error('Import global data first');
await mkdir(globalDirectory,{recursive:true});const manifest=resolve(globalDirectory,'points.json');let index;
try{index=JSON.parse(await readFile(manifest,'utf8'));}catch{index={release:state.release,files:[]};}
if(index.release!==state.release)throw Error('Point index release mismatch');
const connection=await createGlobalConnection({memory:'512MB',threads:'1'});
try{for(const file of state.files){
 if(index.files.some(f=>f.source===file.path)&&await stat(resolve(globalDirectory,'points-'+basename(file.path))).catch(()=>null))continue;
 const source=resolve(globalDirectory,basename(file.path)),name='points-'+basename(file.path),target=resolve(globalDirectory,name);
 console.log(`Indexing company locations: ${index.files.length+1}/${state.files.length}…`);
 await connection.run(`COPY (SELECT company_id,id,lat,lng,file_row_number AS row_number FROM read_parquet(${sqlString(source.replaceAll('\\','/'))},file_row_number=true) ORDER BY company_id) TO ${sqlString((target+'.tmp').replaceAll('\\','/'))} (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 25000)`);
 await rename(target+'.tmp',target);index.files.push({source:file.path,path:name,records:file.records});await writeFile(manifest+'.tmp',JSON.stringify(index,null,2));await rename(manifest+'.tmp',manifest);console.log(`Company point files ready: ${index.files.length}`);
}console.log(`Company point index complete: ${index.files.length} files.`);}finally{connection.closeSync();connection.atlasEngine.closeSync();}
