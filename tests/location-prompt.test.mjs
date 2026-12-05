import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const script=await readFile('dist/explorer.js','utf8');
const categories=await readFile('dist/categories.js','utf8');
const heroes=await readFile('dist/heroes.js','utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function setup(geolocation,{storage=new Map(),storageThrows=false,mapEnabled=true,interests={version:1,categories:[],mode:''}}={}){
  if(!storage.has('atlas-interest-preferences')&&interests!==null)storage.set('atlas-interest-preferences',JSON.stringify(interests));
  const nodes=new Map(),requests=[],positions=[],circles=[];
  const node=()=>({value:'',checked:false,hidden:true,open:false,textContent:'',children:[],handlers:{},classList:{toggle(){},add(){},remove(){}},focus(){},showModal(){this.open=true;},close(){this.open=false;},addEventListener(name,fn){this.handlers[name]=fn;},replaceChildren(){this.children=[];},append(n){this.children.push(n);},setAttribute(){},querySelector(){return {};}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};get('include-shops').checked=true;
  const panes={};const map={center:[40.748,-73.985],removeLayer(layer){const index=circles.indexOf(layer);if(index>=0)circles.splice(index,1);},createPane(name){return panes[name]={style:{}};},getPane(name){return panes[name];},attributionControl:{addAttribution(){}},setView(center){this.center=center;positions.push(Array.from(center));return this;},getZoom(){return 16;},getBounds(){const [lat,lng]=this.center;return {getSouth:()=>lat-.002,getNorth:()=>lat+.002,getWest:()=>lng-.002,getEast:()=>lng+.002};},on(){return this;}};
  const circle=(type,center,options)=>{const layer={type,center:Array.from(center),options,addTo(){circles.push(this);return this;},bindTooltip(text){this.tooltip=text;return this;}};return layer;};
  const L={map:()=>map,control:{zoom:()=>({addTo(){}})},tileLayer:()=>({addTo(){}}),layerGroup:()=>({addTo(){},clearLayers(){}}),canvas:()=>({}),circle:(center,options)=>circle('accuracy',center,options),divIcon:options=>options,marker:(center,options)=>({...circle('hero',center,options),on(event,fn){this[event]=fn;return this;}})};
  const readers=[];
  const context={window:mapEnabled?{L}:{},L,navigator:{geolocation},document:{getElementById:get,createElement:node,addEventListener(){}},localStorage:{getItem(key){return storage.get(key)||null;},removeItem(key){storage.delete(key);},setItem(key,value){if(storageThrows)throw new Error('Storage blocked');storage.set(key,value);}},FileReader:class{constructor(){readers.push(this);}readAsDataURL(){}},AbortSignal,AbortController,setTimeout,clearTimeout,
    fetch:async url=>{requests.push(url);return {ok:true,json:async()=>url.startsWith('/api/cities')?{cities:[{name:'Mumbai',country:'India',lat:19.076,lng:72.8777}]}:url.startsWith('/api/search')?{places:[{name:'Mumbai',country:'India',lat:19.076,lng:72.8777}],companies:[],query:{term:'Mumbai',placeQuery:''}}:{locations:[],total:0,release:'test'}};}};
  runInNewContext(categories,context);runInNewContext(heroes,context);runInNewContext(script,context);
  return {get,requests,positions,storage,context,circles,readers};
}
test('visits without a saved location offer a choice without requesting device location automatically',()=>{
  let calls=0;const geo={getCurrentPosition(){calls++;}};
  const first=setup(geo),second=setup(geo);
  assert.equal(first.get('location-dialog').open,true);assert.equal(second.get('location-dialog').open,true);assert.equal(calls,0);assert.equal(first.requests.length,0);
});
test('denied device permission offers manual entry and skip defaults to New York',async()=>{
  let fail;const h=setup({getCurrentPosition(success,error){fail=error;}});
  h.get('use-location').onclick();fail({code:1});
  assert.equal(h.get('location-manual').hidden,false);assert.match(h.get('location-status').textContent,/declined/);assert.equal(h.requests.length,0);
  h.get('skip-location').onclick();await settle();assert.deepEqual(h.positions.at(-1),[40.748,-73.985]);assert.equal(h.get('location-dialog').open,false);assert.equal(h.get('region').value,'ny');
});
test('granted device location centers the map and late permission results cannot override skip',async()=>{
  let grant;const h=setup({getCurrentPosition(success){grant=success;}});
  h.get('use-location').onclick();grant({coords:{latitude:12.97,longitude:77.6}});await settle();assert.deepEqual(h.positions.at(-1),[12.97,77.6]);assert.equal(h.get('location-dialog').open,false);
  let delayed;const other=setup({getCurrentPosition(success){delayed=success;}});other.get('use-location').onclick();other.get('skip-location').onclick();delayed({coords:{latitude:12.97,longitude:77.6}});await settle();assert.deepEqual(other.positions.at(-1),[40.748,-73.985]);
});

test('granting location draws a glowing Spider-Man and accuracy circle, and a new visit requires fresh permission',async()=>{
  let calls=0;const geo={getCurrentPosition(success){calls++;success({coords:{latitude:38.88,longitude:-77.17,accuracy:35}});}};
  const h=setup(geo);assert.equal(h.circles.length,0);h.get('use-location').onclick();await settle();
  assert.equal(h.circles.length,2);assert.equal(h.circles[0].type,'accuracy');assert.equal(h.circles[0].options.radius,35);assert.equal(h.circles[1].type,'hero');assert.equal(h.circles[1].options.icon.className,'atlas-user-hero');assert.match(h.circles[1].options.title,/Spider-Man/);assert.deepEqual(h.circles[1].center,[38.88,-77.17]);assert.match(h.circles[1].tooltip,/Your shared location/);
  assert.equal(h.circles[1].options.pane,'atlasUserLocation');h.get('industry').value='tech';h.get('industry').handlers.input();assert.equal(h.circles.length,2);
  assert.equal(h.storage.has('atlas-device-location'),false);
  assert.equal(h.storage.has('atlas-location-preferences'),false);
  const restored=setup(geo,{storage:h.storage});await settle();assert.equal(calls,1);assert.equal(restored.circles.length,0);assert.equal(restored.get('location-dialog').open,true);
  restored.get('use-location').onclick();await settle();assert.equal(calls,2);assert.equal(restored.circles.length,2);
});
test('denied, invalid and canceled location requests never draw a user dot at a fallback city',async()=>{
  const denied=setup({getCurrentPosition(success,error){error({code:1});}});denied.get('use-location').onclick();denied.get('skip-location').onclick();await settle();assert.equal(denied.circles.length,0);
  const invalid=setup({getCurrentPosition(success){success({coords:{latitude:95,longitude:0,accuracy:1}});}});invalid.get('use-location').onclick();assert.equal(invalid.circles.length,0);
  let grant;const canceled=setup({getCurrentPosition(success){grant=success;}});canceled.get('use-location').onclick();canceled.get('skip-location').onclick();grant({coords:{latitude:38,longitude:-77,accuracy:10}});await settle();assert.equal(canceled.circles.length,0);assert.equal(canceled.storage.has('atlas-device-location'),false);
});
test('manual city entry centers the map without calling device geolocation',async()=>{
  let calls=0;const h=setup({getCurrentPosition(){calls++;}});
  h.get('enter-location').onclick();h.get('starting-city').value='Mumbai';h.get('starting-form').handlers.submit({preventDefault(){}});await settle();
  assert.deepEqual(h.positions.at(-1),[19.076,72.8777]);assert.equal(h.get('location-dialog').open,false);assert.equal(calls,0);assert.equal(h.get('city-search').value,'');
});
test('unavailable geolocation offers manual entry',()=>{const h=setup();h.get('use-location').onclick();assert.equal(h.get('location-manual').hidden,false);assert.match(h.get('location-status').textContent,/unavailable/);});

test('saved interests restore while returning visitors must choose their location again',async()=>{
  const storage=new Map();const first=setup(undefined,{storage,interests:{version:1,categories:['tech','finance'],mode:'interests'}});
  first.get('enter-location').onclick();first.get('starting-city').value='Mumbai';first.get('starting-form').handlers.submit({preventDefault(){}});await settle();
  assert.deepEqual(JSON.parse(storage.get('atlas-location-preferences')).center,[19.076,72.8777]);
  let geoCalls=0;const returning=setup({getCurrentPosition(){geoCalls++;}},{storage});await settle();
  assert.equal(returning.get('location-dialog').open,true);assert.equal(returning.get('interest-dialog').open,false);assert.equal(returning.get('industry').value,'interests');
  assert.deepEqual(returning.positions.at(-1),[40.748,-73.985]);assert.equal(returning.get('city-search').value,'');assert.equal(geoCalls,0);assert.equal(returning.requests.length,0);
  returning.get('enter-location').onclick();returning.get('starting-city').value='Mumbai';returning.get('starting-form').handlers.submit({preventDefault(){}});await settle();
  assert.deepEqual(returning.positions.at(-1),[19.076,72.8777]);assert.equal(returning.get('industry').value,'interests');
});
test('skipping, manual entry, and device permission are requested on every visit',async()=>{
  const skipped=setup();skipped.get('skip-location').onclick();await settle();const again=setup(undefined,{storage:skipped.storage});await settle();assert.equal(again.get('location-dialog').open,true);assert.equal(again.requests.length,0);again.get('skip-location').onclick();await settle();assert.equal(again.get('region').value,'ny');
  let calls=0;const device=setup({getCurrentPosition(success){calls++;success({coords:{latitude:12.97,longitude:77.6}});}});device.get('use-location').onclick();await settle();
  const restored=setup({getCurrentPosition(success){calls++;success({coords:{latitude:52.52,longitude:13.405}});}},{storage:device.storage});await settle();assert.equal(calls,1);assert.equal(restored.get('location-dialog').open,true);restored.get('use-location').onclick();await settle();assert.equal(calls,2);assert.deepEqual(restored.positions.at(-1),[52.52,13.405]);assert.equal(restored.get('city-search').value,'');
});
test('changing the saved location works and canceling keeps it while ignoring a pending device lookup',async()=>{
  const h=setup();h.get('skip-location').onclick();await settle();h.get('change-location').onclick();assert.equal(h.get('location-dialog').open,true);assert.equal(h.get('location-cancel').hidden,false);
  h.get('enter-location').onclick();h.get('starting-city').value='Mumbai';h.get('starting-form').handlers.submit({preventDefault(){}});await settle();assert.deepEqual(h.positions.at(-1),[19.076,72.8777]);assert.equal(h.get('location-dialog').open,false);
  let grant;const returning=setup({getCurrentPosition(success){grant=success;}},{storage:h.storage});await settle();returning.get('enter-location').onclick();returning.get('starting-city').value='Mumbai';returning.get('starting-form').handlers.submit({preventDefault(){}});await settle();returning.get('change-location').onclick();returning.get('use-location').onclick();returning.get('location-cancel').onclick();grant({coords:{latitude:1,longitude:2}});await settle();
  assert.deepEqual(returning.positions.at(-1),[19.076,72.8777]);assert.deepEqual(JSON.parse(h.storage.get('atlas-location-preferences')).center,[19.076,72.8777]);
  returning.get('change-location').onclick();returning.get('location-dialog').handlers.cancel({preventDefault(){}});assert.equal(returning.get('location-dialog').open,false);assert.deepEqual(returning.positions.at(-1),[19.076,72.8777]);
});
test('manual city entry and shortcuts update the saved starting location while world navigation leaves it intact',async()=>{
  const h=setup();h.get('skip-location').onclick();await settle();h.get('change-location').onclick();h.get('enter-location').onclick();h.get('starting-city').value='Mumbai';h.get('starting-form').handlers.submit({preventDefault(){}});await settle();assert.deepEqual(JSON.parse(h.storage.get('atlas-location-preferences')).center,[19.076,72.8777]);
  h.get('region').value='berlin';h.get('region').onchange();await settle();assert.equal(JSON.parse(h.storage.get('atlas-location-preferences')).region,'berlin');assert.equal(h.get('city-search').value,'');
  h.get('region').value='world';h.get('region').onchange();await settle();assert.equal(JSON.parse(h.storage.get('atlas-location-preferences')).region,'berlin');
});
test('invalid saved locations re-prompt and storage failures leave a visible notice without breaking exploration',async()=>{
  for(const value of ['bad json',JSON.stringify({version:1,center:['19',72],label:'City'}),JSON.stringify({version:1,center:[91,72],label:'City'}),JSON.stringify({version:1,center:[19,72],label:''})]){
    const storage=new Map([['atlas-location-preferences',value]]);const h=setup(undefined,{storage});assert.equal(h.get('location-dialog').open,true);assert.equal(h.requests.length,0);
  }
  const blocked=setup(undefined,{storageThrows:true});blocked.get('skip-location').onclick();await settle();assert.equal(blocked.requests.length,1);assert.equal(blocked.get('preference-status').hidden,false);assert.match(blocked.get('preference-status').textContent,/could not save/);
});
test('new visits ask for a location without a map too, after any missing interests are chosen',async()=>{
  const location={version:1,center:[19.076,72.8777],label:'Mumbai, India',region:'custom'};
  const storage=new Map([['atlas-location-preferences',JSON.stringify(location)]]);const noMap=setup(undefined,{storage,mapEnabled:false});await settle();assert.equal(noMap.get('location-dialog').open,true);assert.equal(noMap.requests.length,0);noMap.get('skip-location').onclick();await settle();assert.match(decodeURIComponent(noMap.requests[0]),/bbox=40\.744/);
  const incomplete=setup(undefined,{storage:new Map([['atlas-location-preferences',JSON.stringify(location)]]),interests:null});assert.equal(incomplete.get('interest-dialog').open,true);assert.equal(incomplete.requests.length,0);incomplete.get('interest-all').onclick();await settle();assert.equal(incomplete.get('location-dialog').open,true);assert.equal(incomplete.requests.length,0);incomplete.get('skip-location').onclick();await settle();assert.equal(incomplete.requests.length,1);assert.deepEqual(incomplete.positions.at(-1),[40.748,-73.985]);
});

test('saved coordinates are never restored before fresh permission, and rejected visits retain saved interests',async()=>{
  const storage=new Map([['atlas-device-location',JSON.stringify({version:1,center:[52.52,13.405],accuracy:25,capturedAt:Date.now()})],['atlas-location-preferences',JSON.stringify({version:1,center:[52.52,13.405],label:'Saved device location',source:'device'})]]);
  const h=setup({getCurrentPosition(success,error){error({code:1});}},{storage,interests:{version:1,categories:['tech'],mode:'interests'}});
  assert.equal(h.get('location-dialog').open,true);assert.equal(h.circles.length,0);assert.equal(storage.has('atlas-device-location'),false);assert.equal(h.requests.length,0);
  h.get('use-location').onclick();assert.equal(h.get('location-manual').hidden,false);h.get('skip-location').onclick();await settle();
  assert.deepEqual(h.positions.at(-1),[40.748,-73.985]);assert.equal(h.get('industry').value,'interests');assert.equal(h.circles.length,0);
});

test('each permission request requires fresh coordinates and leaves the current interest filter active',async()=>{
  let options;
  const h=setup({getCurrentPosition(success,error,value){options=value;success({coords:{latitude:38.88,longitude:-77.17,accuracy:35}});}},{interests:{version:1,categories:['tech','finance'],mode:'interests'}});
  h.get('use-location').onclick();await settle();assert.equal(options.maximumAge,0);assert.equal(options.enableHighAccuracy,true);assert.equal(h.get('industry').value,'interests');assert.equal(h.get('location-dialog').open,false);
});

test('logo and glow choices persist across visits and redraw only the user marker and accuracy layer',async()=>{
  const geo={getCurrentPosition(success){success({coords:{latitude:38.88,longitude:-77.17,accuracy:25}});}};
  const h=setup(geo);h.get('use-location').onclick();await settle();const before=h.requests.length,home=h.positions.at(-1);
  h.get('customize-marker').onclick();assert.equal(h.get('marker-dialog').open,true);
  h.get('marker-search').value='Batman';h.get('marker-search').handlers.input();assert.equal(h.get('marker-options').children.length,1);
  h.get('marker-options').children[0].onclick();assert.equal(h.get('marker-name').textContent,'Batman');assert.equal(h.circles.length,2);assert.match(h.circles[1].options.title,/Batman/);
  h.get('marker-color').value='#43c7ff';h.get('marker-color').handlers.input();assert.match(h.circles[1].options.icon.html,/#43c7ff/);assert.equal(h.circles[0].options.color,'#43c7ff');assert.equal(h.requests.length,before);assert.deepEqual(h.positions.at(-1),home);
  h.get('marker-dialog').handlers.cancel({preventDefault(){}});assert.equal(h.get('marker-dialog').open,false);
  const again=setup(geo,{storage:h.storage});assert.equal(again.get('marker-name').textContent,'Batman');assert.equal(again.get('location-dialog').open,true);assert.equal(again.circles.length,0);
  again.get('use-location').onclick();await settle();assert.match(again.circles[1].options.icon.html,/#43c7ff/);assert.match(again.circles[1].options.title,/Batman/);
  again.get('marker-reset').onclick();assert.equal(again.get('marker-name').textContent,'Spider-Man');assert.equal(JSON.parse(again.storage.get('atlas-marker-preferences')).id,'spider-man');
});

test('custom logos reject oversized uploads, persist safe images and ignore uploads superseded by a new hero',async()=>{
  const h=setup();h.get('marker-upload').files=[{type:'image/png',size:200000}];h.get('marker-upload').handlers.change();assert.equal(h.readers.length,0);assert.match(h.get('marker-status').textContent,/150 KB/);
  h.get('marker-upload').files=[{type:'image/png',size:100}];h.get('marker-upload').handlers.change();const data='data:image/png;base64,aGVsbG8=';h.readers[0].result=data;h.readers[0].onload();assert.equal(h.get('marker-name').textContent,'Custom logo');assert.equal(JSON.parse(h.storage.get('atlas-marker-preferences')).custom,data);
  const again=setup(undefined,{storage:h.storage});assert.equal(again.get('marker-name').textContent,'Custom logo');
  h.get('marker-upload').handlers.change();h.get('marker-reset').onclick();h.readers[1].result=data;h.readers[1].onload();assert.equal(h.get('marker-name').textContent,'Spider-Man');
});

test('logo selection works without storage and explains that the choice lasts for the current visit',()=>{
  const h=setup(undefined,{storageThrows:true});h.get('customize-marker').onclick();h.get('marker-search').value='Wonder Woman';h.get('marker-search').handlers.input();h.get('marker-options').children[0].onclick();
  assert.equal(h.get('marker-name').textContent,'Wonder Woman');assert.match(h.get('marker-status').textContent,/could not save/);assert.equal(h.get('preference-status').hidden,false);
});

test('choosing manual entry or skip after sharing location removes the personal marker and its distance origin',async()=>{
  const h=setup({getCurrentPosition(success){success({coords:{latitude:52.52,longitude:13.405,accuracy:25}});}});h.get('use-location').onclick();await settle();assert.equal(h.circles.length,2);
  h.get('change-location').onclick();h.get('skip-location').onclick();await settle();assert.equal(h.circles.length,0);assert.deepEqual(Array.from(h.context.searchOrigin().center),[40.748,-73.985]);
});
