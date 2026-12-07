import { spawn } from 'node:child_process';
import { mkdtemp,readFile,writeFile,rm,mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve,dirname,basename } from 'node:path';
import assert from 'node:assert/strict';

// Real browser smoke check against the local SQLite jobs dataset. A temporary
// server and a separate Chrome profile leave existing browser sessions alone.
const profile=await mkdtemp(join(tmpdir(),'atlas-jobs-browser-'));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let server,browser,connection;const stderr=[],exceptions=[];
async function until(fn,timeout=30000){const start=Date.now();while(Date.now()-start<timeout){const result=await fn();if(result)return result;await delay(100);}throw Error('Browser check timed out. '+stderr.slice(-4).join('\n'));}
function cdp(ws){
  let sequence=0;const pending=new Map(),listeners=new Map();
  ws.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const entry=pending.get(message.id);if(entry){pending.delete(message.id);message.error?entry.reject(Error(JSON.stringify(message.error))):entry.resolve(message.result);}}else for(const listener of listeners.get(message.method)||[])listener(message.params);});
  return {send(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});},on(method,callback){listeners.set(method,[...(listeners.get(method)||[]),callback]);},close(){ws.close();}};
}
try{
  let address='';server=spawn(process.execPath,['serve.mjs'],{cwd:resolve('.'),env:{...process.env,ATLAS_PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
  server.stdout.on('data',chunk=>{const match=String(chunk).match(/Atlas: (http:\/\/127\.0\.0\.1:\d+)/);if(match)address=match[1];});server.stderr.on('data',chunk=>stderr.push(String(chunk)));
  await until(()=>address);
  browser=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'--window-size=1400,1000','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});browser.stderr.on('data',()=>{});
  const port=await until(async()=>{try{return (await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];}catch{return null;}});
  const target=await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json(),ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});connection=cdp(ws);
  connection.on('Runtime.exceptionThrown',event=>exceptions.push(event.exceptionDetails.text+': '+(event.exceptionDetails.exception?.description||'')));
  await connection.send('Runtime.enable');await connection.send('Page.enable');
  // Map data is unrelated to the job-panel smoke check. Keep it empty while
  // exercising real company and jobs HTTP endpoints and real browser controls.
  await connection.send('Fetch.enable',{patterns:[{urlPattern:'*/api/world?*'},{urlPattern:'https://*'}]});
  connection.on('Fetch.requestPaused',event=>{
    const external=!event.request.url.startsWith(address+'/');
    connection.send('Fetch.fulfillRequest',{requestId:event.requestId,responseCode:external?204:200,responseHeaders:external?[]:[{name:'Content-Type',value:'application/json'}],body:external?'':Buffer.from(JSON.stringify({locations:[],total:0,release:'browser-check'})).toString('base64')}).catch(error=>stderr.push(error.message));
  });
  const evaluate=async expression=>{const result=await connection.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result?.value;};
  await connection.send('Page.navigate',{url:address});await until(()=>evaluate("document.readyState==='complete' && !!window.atlasJobs"));
  await evaluate("document.getElementById('interest-all').click(); document.getElementById('skip-location').click();");
  await evaluate("document.getElementById('city-search').value='Mongodb'; document.getElementById('city-search').dispatchEvent(new Event('input',{bubbles:true}));");
  await until(()=>evaluate("[...document.querySelectorAll('#city-results button')].some(button=>button.textContent.toLowerCase()==='mongodb')"));
  await evaluate("[...document.querySelectorAll('#city-results button')].find(button=>button.textContent.toLowerCase()==='mongodb').click();");
  await until(()=>evaluate("document.querySelector('#company-title')?.textContent==='Mongodb' && document.querySelectorAll('#company-jobs .job-card').length>0"));
  await evaluate("document.querySelector('details.company-jobs').open=true;");
  const initial=await evaluate("({status:document.querySelector('#company-jobs .jobs-status').textContent,cards:document.querySelectorAll('#company-jobs .job-card').length,first:document.querySelector('#company-jobs .job-card h4').textContent,apply:document.querySelector('#company-jobs .job-apply').href})");
  assert.equal(initial.cards,10);assert.match(initial.status,/matching openings/);assert.match(initial.apply,/^https:\/\//);
  await evaluate("document.querySelector('#company-jobs [data-action=next]').click()");
  await until(()=>evaluate("document.querySelector('#company-jobs .jobs-pagination span').textContent.startsWith('2 /')"));
  const second=await evaluate("document.querySelector('#company-jobs .job-card h4').textContent");assert.notEqual(second,initial.first);
  await evaluate("document.querySelector('#company-jobs input[name=jobQuery]').value='engineer';document.querySelector('#company-jobs input[name=jobQuery]').dispatchEvent(new Event('input',{bubbles:true}));");
  await until(()=>evaluate("document.querySelector('#company-jobs .jobs-pagination span').textContent.startsWith('1 /')"));
  const filtered=await evaluate("document.querySelector('#company-jobs .jobs-status').textContent");assert.notEqual(filtered,initial.status);
  const screenshot=resolve('data/imports/jobs-browser.png');await mkdir(dirname(screenshot),{recursive:true});
  const image=await connection.send('Page.captureScreenshot',{format:'png'});await writeFile(screenshot,Buffer.from(image.data,'base64'));
  await until(()=>evaluate("document.querySelectorAll('#company-results .cluster-location').length>0"));
  await evaluate("document.querySelector('#company-results .cluster-location').click()");
  await until(()=>evaluate("document.querySelectorAll('#location-jobs .job-card').length>0"));
  const location=await evaluate("({scope:document.querySelector('#location-jobs .jobs-scope').textContent,select:[...document.querySelectorAll('#location-jobs select')].find(select=>[...select.options].some(option=>option.textContent==='Matched to this address'))?.outerHTML})");assert.match(location.scope,/Company-wide/);assert.ok(location.select);
  await evaluate("[...document.querySelectorAll('#location-jobs select')].find(select=>[...select.options].some(option=>option.textContent==='Matched to this address')).selectedIndex=1;[...document.querySelectorAll('#location-jobs select')].find(select=>[...select.options].some(option=>option.textContent==='Matched to this address')).dispatchEvent(new Event('change',{bubbles:true}));");
  await until(()=>evaluate("document.querySelector('#location-jobs .jobs-status').textContent.includes('No published jobs have been matched')"));
  await evaluate("[...document.querySelectorAll('#detail button')].find(button=>button.textContent==='Back to company locations').click()");
  await until(()=>evaluate("document.querySelector('#company-title')?.textContent==='Mongodb'"));
  let restaurant=null;
  const restaurantAvailable=await evaluate("fetch('/api/jobs?companyId=name-002b7034c2864aa04ee8d97b').then(response=>response.json()).then(data=>!!data.discoveryDetails?.unsupportedSources?.length)");
  if(restaurantAvailable){
    await evaluate("openCompanyPanel('Altair Restaurant NYC',{companyId:'name-002b7034c2864aa04ee8d97b',exactName:true});");
    await until(()=>evaluate("!!document.querySelector('#company-jobs .jobs-sources a[href^=\"https://culinaryagents.com/groups/\"]')"));
    restaurant=await evaluate("({status:document.querySelector('#company-jobs .jobs-status').textContent,jobs:document.querySelectorAll('#company-jobs .job-card').length,careersUrl:document.querySelector('#company-jobs .jobs-sources a').href})");
    assert.equal(restaurant.jobs,0);assert.match(restaurant.status,/No supported job board/);assert.match(restaurant.careersUrl,/culinaryagents\.com/);
  }
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({passed:true,company:'Mongodb',initial,filtered,restaurant,checks:['Company autocomplete and panel','Ten jobs per page','Next-page navigation','Keyword filtering and page reset','HTTPS application links','Location-panel company-wide openings','Exact-address filter avoids false branch jobs','Back navigation',...restaurant?['Detected restaurant careers link without invented job records']:[],'No browser exceptions'],screenshot},null,2));
}finally{
  if(connection){try{await connection.send('Browser.close');}catch{}connection.close();}
  if(browser&&browser.exitCode===null)browser.kill();if(server&&server.exitCode===null)server.kill();
  // Recursive cleanup is restricted to the explicitly created temporary profile.
  const target=resolve(profile);if(dirname(target)===resolve(tmpdir())&&basename(target).startsWith('atlas-jobs-browser-')){try{await rm(target,{recursive:true,force:true,maxRetries:5,retryDelay:200});}catch{}}
}
