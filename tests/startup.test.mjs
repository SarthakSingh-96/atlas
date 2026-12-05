import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('startup waits for a choice and skipping loads New York even without map initialization', async () => {
  const nodes = new Map();
  const node = () => ({value:'', checked:false, hidden:true, textContent:'', children:[], classList:{toggle(){}}, addEventListener(){}, replaceChildren(){this.children=[];}, append(n){this.children.push(n);}, setAttribute(){}, querySelector(){return {};}});
  const get = id => {if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
  get('include-shops').checked=true;
  let requested = '';
  const location = {id:'osm-node-1',company:'Real office',industry:'it',kind:'Office',address:'Test street',city:'Test city',lat:37.78,lng:-122.41};
  runInNewContext(await readFile('dist/explorer.js','utf8'), {
    window:{}, document:{getElementById:get,createElement:node,addEventListener(){}},
    localStorage:{getItem(){return null;}}, AbortSignal,AbortController,setTimeout,clearTimeout,
    fetch:async url=>{requested=url;return {ok:true,json:async()=>({locations:[location],total:1,release:'2026-09-23.1'})};}
  });
  assert.equal(requested,'');
  get('skip-location').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(requested,/^\/api\/world\?bbox=/);
  assert.match(requested,/bbox=40.744/);
  assert.equal(get('results').children.length,1);
  assert.match(get('results').children[0].innerHTML,/Real office/);
  assert.match(get('data-status').textContent,/1 locations in this view/);
  assert.equal(get('load-area').disabled,false);
});
test('a late response from the previous map area cannot overwrite the new area', async()=>{
  const nodes=new Map();
  const node=()=>({value:'',checked:false,hidden:true,textContent:'',children:[],classList:{toggle(){}},addEventListener(){},replaceChildren(){this.children=[];},append(n){this.children.push(n);},setAttribute(){},querySelector(){return {};}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};get('include-shops').checked=true;
  const pending=[];
  const context={window:{},document:{getElementById:get,createElement:node,addEventListener(){}},localStorage:{getItem(){return null;}},AbortSignal,AbortController,setTimeout,clearTimeout,fetch:url=>new Promise(resolve=>pending.push({url,resolve}))};
  runInNewContext(await readFile('dist/explorer.js','utf8'),context);
  get('skip-location').onclick();
  context.loadArea([12.971,77.599,12.979,77.607]);
  const result=company=>({ok:true,json:async()=>({locations:[{id:company,company,industry:'technology',kind:'Business',lat:1,lng:2}],total:1,release:'test'})});
  pending[1].resolve(result('New area company'));await new Promise(resolve=>setImmediate(resolve));
  pending[0].resolve(result('Previous area company'));await new Promise(resolve=>setImmediate(resolve));
  assert.match(get('results').children[0].innerHTML,/New area company/);
  assert.doesNotMatch(get('results').children[0].innerHTML,/Previous area company/);
});
test('submitting company search displays a choice without panning or opening the panel',async()=>{
  const nodes=new Map();
  const node=()=>({value:'',checked:false,hidden:true,textContent:'',children:[],handlers:{},classList:{toggle(){},add(){},remove(){}},addEventListener(name,fn){this.handlers[name]=fn;},replaceChildren(){this.children=[];},append(n){this.children.push(n);},setAttribute(){},querySelector(){return {};}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};get('include-shops').checked=true;
  const calls=[],requests=[];
  const fakeMap={center:[37.785,-122.41],zoom:16,attributionControl:{addAttribution(){}},setView(center,zoom){this.center=center;this.zoom=zoom;calls.push(center);return this;},getZoom(){return this.zoom;},getBounds(){const [lat,lng]=this.center;return {getSouth:()=>lat-.002,getNorth:()=>lat+.002,getWest:()=>lng-.002,getEast:()=>lng+.002};},on(){return this;}};
  const L={map:()=>fakeMap,control:{zoom:()=>({addTo(){}})},tileLayer:()=>({addTo(){}}),layerGroup:()=>({addTo(){},clearLayers(){}}),canvas:()=>({})};
  const context={window:{L},L,document:{getElementById:get,createElement:node,addEventListener(){}},localStorage:{getItem(){return null;}},AbortSignal,AbortController,setTimeout,clearTimeout,
    fetch:async url=>{requests.push(url);return {ok:true,json:async()=>url.startsWith('/api/company-suggestions')?{companies:[{id:'google',company:'Google',lat:40.7,lng:-74}]}:{locations:[],total:0,release:'test'}};}};
  runInNewContext(await readFile('dist/explorer.js','utf8'),context);await new Promise(resolve=>setImmediate(resolve));
  get('skip-location').onclick();await new Promise(resolve=>setImmediate(resolve));
  get('city-search').value='Google';get('city-form').handlers.submit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(Array.from(calls.at(-1)),[40.748,-73.985]);assert.equal(get('search').value,'');assert.equal(get('city-results').children[0].textContent,'Google');assert.equal(get('detail').hidden,true);
  assert.ok(requests.some(url=>url.startsWith('/api/company-suggestions?q=Google')));assert.equal(get('city-results').hidden,false);
});
