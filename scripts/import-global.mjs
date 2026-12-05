import { readFile, stat, open, rename, mkdir } from 'node:fs/promises';
import { createWriteStream, statfsSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { resolve, basename } from 'node:path';
import { globalDirectory, readGlobalState, writeGlobalState, createGlobalConnection, normalizeGlobalFile, buildCompanyCatalog } from '../global-data.mjs';

const args=process.argv.slice(2),directory=globalDirectory;
await mkdir(directory,{recursive:true});
const manifest=JSON.parse(await readFile(resolve(directory,'manifest.json'),'utf8'));
if(!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(manifest.release)||!manifest.files?.length)throw Error('Run npm run data:discover first');
let state=await readGlobalState()||{release:manifest.release,files:[],startedAt:new Date().toISOString(),status:'starting'};
if(state.release!==manifest.release)throw Error('A different release is already present. Finish it before changing releases.');
const disk=statfsSync(directory),needed=manifest.totalBytes*2+8e9;
if(disk.bavail*disk.bsize<needed&&state.files.length===0)throw Error(`Not enough storage: need approximately ${Math.ceil(needed/1e9)} GB free.`);
let connection;let stopping=false;process.on('SIGINT',()=>{stopping=true;console.log('Stopping after the current file; completed files can be resumed.');});
async function validate(path,size){const info=await stat(path).catch(()=>null);if(!info||info.size!==size)return false;const file=await open(path,'r');try{const header=Buffer.alloc(4),footer=Buffer.alloc(4);await file.read(header,0,4,0);await file.read(footer,0,4,info.size-4);return header.toString()==='PAR1'&&footer.toString()==='PAR1';}finally{await file.close();}}
async function download(file,path){
 if(await validate(path,file.size))return;
 const partial=path+'.partial';
 for(let attempt=0;attempt<4;attempt++){
  try{
   const offset=(await stat(partial).catch(()=>({size:0}))).size;
   if(offset===file.size&&await validate(partial,file.size)){await rename(partial,path);return;}
   const headers={'If-Match':`"${file.etag.replaceAll('"','')}"`};if(offset>0&&offset<file.size)headers.Range=`bytes=${offset}-`;
   const response=await fetch(file.url,{headers,signal:AbortSignal.timeout(1200000)});
   if(!response.ok||![200,206].includes(response.status))throw Error(`Download HTTP ${response.status}`);
   const resume=response.status===206;
   if(resume&&!response.headers.get('content-range')?.startsWith(`bytes ${offset}-`))throw Error('Invalid download resume range');
   await pipeline(Readable.fromWeb(response.body),createWriteStream(partial,{flags:resume?'a':'w'}));
   if(!await validate(partial,file.size))throw Error('Incomplete or invalid Parquet download');await rename(partial,path);return;
  }catch(error){if(attempt===3)throw error;console.log(`Retry ${attempt+1} for ${basename(path)}: ${error.message}`);await new Promise(r=>setTimeout(r,1000*(attempt+1)));}
 }
}
try{
 state.status='running';state.error=null;await writeGlobalState(state);
 connection=await createGlobalConnection({memory:'1GB',threads:'1'});let processed=0;
 for(const file of manifest.files){
  if(stopping)break;
  const name=basename(file.key),raw=resolve(directory,name),normalized=resolve(directory,'search-'+name),ready=state.files.find(f=>f.key===file.key);
  if(ready&&await stat(normalized).catch(()=>null)){
   if(!ready.catalog){const name='companies-'+basename(normalized);console.log(`Building company-name catalog for completed file ${state.files.indexOf(ready)+1}…`);await buildCompanyCatalog(connection,normalized,resolve(directory,name+'.tmp'));await rename(resolve(directory,name+'.tmp'),resolve(directory,name));ready.catalog=name;await writeGlobalState(state);}continue;
  }
  const free=statfsSync(directory).bavail*statfsSync(directory).bsize;if(free<file.size*3+5e9)throw Error('Storage is getting low. Import stopped with completed files preserved.');
  state.currentFile=name;await writeGlobalState(state);console.log(`Downloading ${name} (${Math.round(file.size/1e6)} MB)…`);
  await download(file,raw);
  console.log(`Building global search data for ${name}…`);
  const temp=normalized+'.tmp';const records=await normalizeGlobalFile(connection,raw,temp);await rename(temp,normalized);
  const catalog='companies-'+basename(normalized);console.log('Indexing company names…');await buildCompanyCatalog(connection,normalized,resolve(directory,catalog+'.tmp'));await rename(resolve(directory,catalog+'.tmp'),resolve(directory,catalog));
  const completed={key:file.key,path:basename(normalized),catalog,records,bytes:(await stat(normalized)).size,completedAt:new Date().toISOString()};
  state.files=state.files.filter(f=>f.key!==file.key);state.files.push(completed);state.records=state.files.reduce((n,f)=>n+f.records,0);state.completedFiles=state.files.length;state.totalFiles=manifest.files.length;await writeGlobalState(state);
  console.log(JSON.stringify({completedFiles:state.completedFiles,totalFiles:state.totalFiles,searchableLocations:state.records}));
  processed++;if(args.includes('--one')&&processed===1)break;
 }
 state.status=state.files.length===manifest.files.length?'complete':stopping?'stopped':'partial';state.currentFile=null;await writeGlobalState(state);console.log(JSON.stringify({status:state.status,records:state.records,completedFiles:state.files.length,totalFiles:manifest.files.length}));
}catch(error){state.status='failed';state.error=error.message;await writeGlobalState(state);throw error;}
finally{connection?.closeSync();connection?.atlasEngine.closeSync();}
