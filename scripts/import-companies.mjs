import { mkdir, readFile, writeFile, rename, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createCompanyStore } from '../company-store.mjs';
import { GOOGLE_LOCATIONS_URL, googleOffices, allThePlaces } from '../import-adapters.mjs';

const args=process.argv.slice(2),command=args.shift()||'refresh',cache=resolve('data/imports');
await mkdir(cache,{recursive:true});
async function download(url,file,{json=false}={}){
  const response=await fetch(url,{signal:AbortSignal.timeout(60000),headers:{'User-Agent':'AtlasCompanyLocationImporter/1.0'}});
  if(!response.ok)throw Error(`Download failed (${response.status}): ${url}`);
  const value=await response.text();if(json)JSON.parse(value);
  // Interrupted downloads never replace a complete source snapshot.
  await writeFile(file+'.tmp',value);await rename(file+'.tmp',file);return value;
}
const store=createCompanyStore();
try{
  if(command==='cache'||command==='refresh'){console.log('Indexing cached Overture locations…');await store.backfill();}
  if(command==='google'||command==='refresh'){
    console.log('Importing Google’s official worldwide office directory…');
    const file=resolve(cache,'google.html'),html=args.includes('--offline')?await readFile(file,'utf8'):await download(GOOGLE_LOCATIONS_URL,file);
    const {rows,unresolved}=googleOffices(html,{checkedAt:(await stat(file)).mtime.toISOString()});const result=store.add(rows,{key:'google-offices',version:rows[0].lastChecked});store.relinkOfficialAliases();
    await writeFile(resolve(cache,'google-unresolved.json'),JSON.stringify(unresolved,null,2));
    console.log(JSON.stringify({source:'Google official directory',imported:rows.length,unresolved:unresolved.length,merged:result.merged}));
  }
  if(command==='atp'||command==='refresh'){
    const spiders=command==='atp'?[args.find(a=>!a.startsWith('--'))]:JSON.parse(await readFile(new URL('../data/company-sources.json',import.meta.url),'utf8')).allThePlacesSpiders;
    if(!Array.isArray(spiders))throw Error('company-sources.json must contain an allThePlacesSpiders array');
    for(const spider of spiders){
    if(!/^[a-z0-9_]+$/.test(spider||''))throw Error('Usage: npm run data:import -- atp SPIDER_NAME [--offline]');
    const file=resolve(cache,`${spider}.geojson`);
    const content=args.includes('--offline')?await readFile(file,'utf8'):await download(`https://data.alltheplaces.xyz/runs/latest/output/${spider}.geojson`,file,{json:true});
    const collection=JSON.parse(content),collected=collection.dataset_attributes?.['spider:collection_time']||collection.dataset_attributes?.['@timestamp']||'latest successful spider run';
    const {rows,unresolved}=allThePlaces(collection,{spider,release:collected,checkedAt:(await stat(file)).mtime.toISOString()});
    const result=store.add(rows,{key:`atp-${spider}`,version:rows[0].lastChecked});
    await writeFile(resolve(cache,`${spider}-unresolved.json`),JSON.stringify(unresolved,null,2));
    console.log(JSON.stringify({source:'AllThePlaces',spider,imported:rows.length,unresolved:unresolved.length,merged:result.merged}));
    }
  }
  if(command==='atp-folder'){
    if(!args[0])throw Error('Usage: npm run data:import -- atp-folder PATH_TO_EXTRACTED_ATP_OUTPUT');
    const directory=resolve(args[0]),checkpoints=new Map(store.stats().imports.map(i=>[i.key,i.version]));let completed=0,failed=0;
    for(const name of (await readdir(directory)).filter(n=>n.endsWith('.geojson')).sort()){
      const path=resolve(directory,name),info=await stat(path),key=`atp-file-${name}`,version=`${info.size}:${info.mtimeMs}`;
      if(checkpoints.get(key)===version)continue;
      let parsed;try{const collection=JSON.parse(await readFile(path,'utf8'));parsed=allThePlaces(collection,{spider:name.slice(0,-8),release:collection.dataset_attributes?.['spider:collection_time']||collection.dataset_attributes?.['@timestamp']||'local snapshot',checkedAt:info.mtime.toISOString()});}
      catch(error){failed++;console.error(`${name}: ${error.message}. Previous records preserved.`);continue;}
      const {rows,unresolved}=parsed;
      if(unresolved.length)await writeFile(resolve(cache,`${name.slice(0,-8)}-unresolved.json`),JSON.stringify(unresolved,null,2));
      let merged=0;for(let start=0;start<rows.length;start+=5000)merged+=store.add(rows.slice(start,start+5000)).merged;
      store.add([],{key,version});completed++;
      console.log(JSON.stringify({file:name,imported:rows.length,unresolved:unresolved.length,merged}));
    }console.log(`Completed ${completed} source files; ${failed} failed. Unchanged files were skipped.`);if(failed)process.exitCode=1;
  }
  if(command==='file'){
    if(!args[0])throw Error('Usage: npm run data:import -- file PATH_TO_NORMALIZED_JSON');
    const rows=JSON.parse(await readFile(resolve(args[0]),'utf8'));if(!Array.isArray(rows))throw Error('Expected an array of normalized location records');
    console.log(JSON.stringify(store.add(rows,{key:`file-${resolve(args[0])}`,version:new Date().toISOString()})));
  }
  if(!['cache','refresh','google','atp','atp-folder','file','status'].includes(command))throw Error('Commands: refresh, cache, google, atp SPIDER_NAME, atp-folder DIRECTORY, file PATH, status');
  const {imports,...summary}=store.stats();console.log(JSON.stringify({...summary,completedImports:imports.length},null,2));
}finally{store.close();}
