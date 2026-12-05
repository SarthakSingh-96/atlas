import { mkdir, writeFile } from 'node:fs/promises';
import { statfsSync } from 'node:fs';
const directory=new URL('../data/global/',import.meta.url);await mkdir(directory,{recursive:true});
const catalog=await(await fetch('https://stac.overturemaps.org/catalog.json',{signal:AbortSignal.timeout(30000)})).json();
const release=catalog.latest;if(!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(release))throw Error('Invalid release');
const root='https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/';let token,files=[];
do{
 const url=new URL(root);url.searchParams.set('list-type','2');url.searchParams.set('prefix',`release/${release}/theme=places/type=place/`);if(token)url.searchParams.set('continuation-token',token);
 const r=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error(`S3 listing ${r.status}`);const xml=await r.text();
 for(const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)){const key=m[1].match(/<Key>(.*?)<\/Key>/)?.[1];if(key?.endsWith('.parquet'))files.push({key,url:root+key,size:Number(m[1].match(/<Size>(\d+)<\/Size>/)?.[1]),etag:m[1].match(/<ETag>(.*?)<\/ETag>/)?.[1]?.replaceAll('&quot;','')});}
 token=xml.match(/<NextContinuationToken>(.*?)<\/NextContinuationToken>/)?.[1];
}while(token);
if(!files.length)throw Error('No published place files');
const manifest={release,source:'Overture Maps',discoveredAt:new Date().toISOString(),files,totalBytes:files.reduce((n,f)=>n+f.size,0)};
await writeFile(new URL('manifest.json',directory),JSON.stringify(manifest,null,2));const disk=statfsSync('.');
console.log(JSON.stringify({release,files:files.length,downloadGB:manifest.totalBytes/1e9,freeGB:disk.bavail*disk.bsize/1e9,first:files[0]},null,2));
