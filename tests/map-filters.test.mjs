import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { findCompanies } from '../company-search.mjs';
const categories = await readFile('dist/categories.js', 'utf8');
const explorer = await readFile('dist/explorer.js', 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
const location = (id, industry, extra = {}) => ({id, company:id, industry, kind:'Business', lat:40.748, lng:-73.985, ...extra});

function setup(batches,{preferences={version:1,categories:[],mode:''},locationPreference=null,devicePreference=null,storageThrows=false,search=()=>({places:[],companies:[]}),placeSearch=()=>({cities:[]}),expandedPlaceSearch=placeSearch,companySearch=()=>({companies:[],total:0})}={}) {
  const nodes = new Map(), requests = [], icons = [];
  const storage=new Map();if(preferences!==null)storage.set('atlas-interest-preferences',typeof preferences==='string'?preferences:JSON.stringify(preferences));
  if(locationPreference)storage.set('atlas-location-preferences',JSON.stringify(locationPreference));
  if(devicePreference)storage.set('atlas-device-location',JSON.stringify(devicePreference));
  const node = () => ({value:'',checked:false,hidden:true,open:false,children:[],handlers:{},classList:{toggle(){},add(){},remove(){}},
    addEventListener(name,fn){this.handlers[name]=fn;},replaceChildren(){this.children=[];},append(...n){this.children.push(...n);},setAttribute(){},querySelector(){return {};},showModal(){this.open=true;},close(){this.open=false;}});
  const get = id => {if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};get('include-shops').checked=true;
  const map = {zoom:16,attributionControl:{addAttribution(){}},setView(center,zoom){this.center=center;this.zoom=zoom;return this;},getZoom(){return this.zoom;},
    getBounds(){return {getSouth:()=>-85,getNorth:()=>85,getWest:()=>-180,getEast:()=>180};},fits:[],fitBounds(points,options){this.fits.push({points,options});},flyTo(){},on(){}};
  const group = {pins:[],clears:0,handlers:{},addTo(){},clearLayers(){this.pins=[];this.clears++;},addLayers(pins){this.pins.push(...pins);},getLayers(){return this.pins;},on(events,fn){events.split(' ').forEach(event=>this.handlers[event]=fn);return this;}};
  let options;
  const L = {map:()=>map,control:{zoom:()=>({addTo(){}})},tileLayer:()=>({addTo(){}}),
    markerClusterGroup(config){options=config;return group;},divIcon(config){icons.push(config);return config;},
    marker(coords,config){return {coords,config,bindTooltip(){return this;},on(){return this;}};}};
  const context = {window:{L},L,document:{getElementById:get,createElement:node,addEventListener(){}},localStorage:{getItem(key){return storage.get(key)||null;},setItem(key,value){if(storageThrows)throw new Error('Storage blocked');storage.set(key,value);}},
    AbortSignal,AbortController,URL,URLSearchParams,setTimeout,clearTimeout,
    fetch:async url=>{requests.push(url);if(url.startsWith('/api/company-suggestions'))return {ok:true,json:async()=>search(url)};if(url.startsWith('/api/cities'))return {ok:true,json:async()=>placeSearch(url)};if(url.startsWith('/api/places'))return {ok:true,json:async()=>expandedPlaceSearch(url)};if(url.startsWith('/api/companies'))return {ok:true,json:async()=>companySearch(url)};const rows=batches.shift()||[];return {ok:true,json:async()=>({locations:rows,total:rows.length,release:'test'})};}};
  runInNewContext(categories,context);runInNewContext(explorer,context);
  return {get,map,group,context,requests,icons,options,storage};
}

test('categories include cuisine subtypes and distinguish tech companies from cafes, shops and services',()=>{
  const context={window:{}};runInNewContext(categories,context);const classify=context.window.AtlasCategories.classify;
  assert.ok(classify(location('restaurant','cantonese restaurant')).includes('restaurants'));
  assert.ok(classify(location('fast food','fast food restaurant')).includes('restaurants'));
  assert.ok(classify(location('coffee','coffee shop')).includes('food'));
  assert.ok(classify(location('cafe','internet cafe')).includes('cafes'));
  assert.ok(!classify(location('cafe','internet cafe')).includes('tech'));
  assert.ok(classify(location('software','software development')).includes('tech'));
  assert.ok(classify(location('old bookmark','software company')).includes('tech'));
  assert.ok(!classify(location('computer retailer','computer store')).includes('tech'));
  assert.ok(!classify(location('marketing','internet marketing service')).includes('tech'));
  assert.ok(!classify(location('food bank','food bank')).includes('finance'));
  assert.ok(classify(location('new subtype','future subtype',{categoryHierarchy:['food_and_drink','restaurant','future_subtype']})).includes('restaurants'));
  assert.deepEqual(Array.from(classify(location('unknown','unknown'))),['other']);
});

test('category, text and website filters update both pins and list, and reset restores all categories',async()=>{
  const h=setup([[location('Sushi','sushi restaurant',{url:'https://example.com'}),location('Cafe','coffee shop'),location('Software','information technology company')]]);
  h.get('skip-location').onclick();await settle();assert.equal(h.group.pins.length,3);
  h.get('industry').value='food';h.get('industry').handlers.input();assert.equal(h.group.pins.length,2);assert.equal(h.get('results').children.length,2);
  h.get('include-shops').checked=false;h.get('include-shops').handlers.input();assert.equal(h.group.pins.length,1);
  h.get('include-shops').checked=true;h.get('industry').value='tech';h.get('industry').handlers.input();assert.equal(h.group.pins[0].config.title,'Software');
  h.get('search').value='missing';h.get('search').handlers.input();assert.equal(h.group.pins.length,0);
  h.get('include-shops').checked=false;h.get('reset').onclick();assert.equal(h.group.pins.length,3);assert.equal(h.get('industry').value,'');assert.equal(h.get('include-shops').checked,true);
});

test('zooming out preserves loaded pins without a worldwide query, and revisiting deduplicates locations',async()=>{
  const a=location('A','coffee shop'),b=location('B','bank');const h=setup([[a],[a,b]]);
  h.get('skip-location').onclick();await settle();assert.equal(h.group.pins.length,1);
  await h.context.loadArea();assert.equal(h.group.pins.length,2);
  const clears=h.group.clears,requests=h.requests.length;
  h.map.zoom=3;await h.context.loadArea();assert.equal(h.group.pins.length,2);assert.equal(h.requests.length,requests);assert.equal(h.group.clears,clears);
  assert.match(h.get('data-status').textContent,/stay on the map as clusters/);
  assert.equal(h.options.zoomToBoundsOnClick,false);assert.equal(h.options.spiderfyOnMaxZoom,false);
  h.options.iconCreateFunction({getChildCount:()=>1234});assert.match(h.icons.at(-1).html,/1,234/);assert.equal(h.icons.at(-1).iconSize[0],56);
});

test('saved places use the same categories without adding explore pins to the saved view',async()=>{
  const h=setup([[location('Cafe','coffee shop'),location('Bank','bank')]]);h.get('skip-location').onclick();await settle();
  h.context.bookmark(location('Cafe','coffee shop'));h.context.setView(true);assert.equal(h.group.pins.length,1);
  h.get('industry').value='finance';h.get('industry').handlers.input();assert.equal(h.group.pins.length,0);
  h.get('industry').value='cafes';h.get('industry').handlers.input();assert.equal(h.group.pins[0].config.title,'Cafe');
});

const choose=(h,id,checked=true)=>{const input=h.get('interest-options').children.map(label=>label.children[0]).find(input=>input.value===id);input.checked=checked;input.onchange();};
test('first visit asks for multiple interests before location or data loading, and returning visits restore them',async()=>{
  const data=[location('Software','software development'),location('Bank','bank'),location('Cafe','coffee shop')];
  const h=setup([data],{preferences:null});assert.equal(h.get('interest-dialog').open,true);assert.equal(h.get('location-dialog').open,false);assert.equal(h.requests.length,0);assert.equal(h.get('interest-apply').disabled,true);
  choose(h,'tech');choose(h,'finance');h.get('interest-apply').onclick();assert.equal(h.get('interest-dialog').open,false);assert.equal(h.get('location-dialog').open,true);assert.equal(h.requests.length,0);
  h.get('skip-location').onclick();await settle();assert.deepEqual(h.group.pins.map(pin=>pin.config.title),['Bank','Software']);
  const preferences=JSON.parse(h.storage.get('atlas-interest-preferences'));assert.deepEqual(preferences.categories,['tech','finance']);assert.equal(preferences.mode,'interests');
  const returning=setup([data],{preferences,locationPreference:JSON.parse(h.storage.get('atlas-location-preferences'))});assert.equal(returning.get('interest-dialog').open,false);assert.equal(returning.get('location-dialog').open,true);assert.equal(returning.get('industry').value,'interests');
  assert.equal(returning.requests.length,0);returning.get('skip-location').onclick();await settle();assert.equal(returning.group.pins.length,2);
});
test('interests can be edited or overridden in filters, and a canceled edit does not change the map',async()=>{
  const h=setup([[location('Software','software development'),location('Cafe','coffee shop')]],{preferences:{version:1,categories:['tech'],mode:'interests'}});
  h.get('skip-location').onclick();await settle();assert.equal(h.group.pins[0].config.title,'Software');
  h.get('edit-interests').onclick();choose(h,'tech',false);choose(h,'cafes');h.get('interest-cancel').onclick();assert.equal(h.group.pins[0].config.title,'Software');
  h.get('edit-interests').onclick();choose(h,'tech',false);choose(h,'cafes');h.get('interest-apply').onclick();assert.equal(h.group.pins[0].config.title,'Cafe');assert.equal(h.requests.length,1);
  h.get('industry').value='tech';h.get('industry').handlers.input();assert.equal(h.group.pins[0].config.title,'Software');assert.equal(JSON.parse(h.storage.get('atlas-interest-preferences')).mode,'tech');
});
test('show all is an explicit remembered choice, malformed preferences re-prompt, and blocked storage still permits use',async()=>{
  const h=setup([[]],{preferences:null});h.get('interest-dialog').handlers.cancel({preventDefault(){}});assert.equal(h.get('interest-dialog').open,true);
  h.get('interest-all').onclick();assert.equal(h.get('location-dialog').open,true);assert.equal(JSON.parse(h.storage.get('atlas-interest-preferences')).mode,'');
  assert.equal(setup([],{preferences:'bad json'}).get('interest-dialog').open,true);
  assert.equal(setup([],{preferences:{version:1,categories:['invalid'],mode:'interests'}}).get('interest-dialog').open,true);
  const blocked=setup([[location('Software','software development')]],{preferences:null,storageThrows:true});choose(blocked,'tech');blocked.get('interest-apply').onclick();blocked.get('skip-location').onclick();await settle();assert.equal(blocked.group.pins.length,1);
});
test('clicking a stacked circle opens an escaped list without zooming and supports detail then back',async()=>{
  const h=setup([[location('<script>alert(1)</script>','software development'),location('Bank','bank')]]);h.get('skip-location').onclick();await settle();
  h.group.handlers.clusterclick({type:'clusterclick',layer:{getAllChildMarkers:()=>h.group.pins}});
  assert.equal(h.get('detail').hidden,false);assert.equal(h.get('cluster-results').children.length,2);assert.equal(h.map.fits.length,0);
  assert.match(h.get('cluster-results').children[0].innerHTML,/&lt;script&gt;/);h.get('cluster-results').children[0].onclick();assert.match(h.get('detail').innerHTML,/&lt;script&gt;/);
  h.get('detail').children.find(button=>button.textContent==='Back to group list').onclick();assert.equal(h.get('cluster-results').children.length,2);
  h.get('cluster-zoom').onclick();assert.equal(h.map.fits.length,1);assert.equal(h.map.fits[0].points.length,2);
});
test('large cluster lists paginate every member, search across pages, and respect category changes',async()=>{
  const rows=Array.from({length:125},(_,i)=>location(`Company ${String(i).padStart(3,'0')}`,i%2?'bank':'software development'));
  const h=setup([rows]);h.get('skip-location').onclick();await settle();
  h.group.handlers.clusterkeypress({type:'clusterkeypress',originalEvent:{key:'Enter'},layer:{getAllChildMarkers:()=>h.group.pins}});
  assert.match(h.get('cluster-count').textContent,/125/);assert.equal(h.get('cluster-results').children.length,50);
  h.get('cluster-next').onclick();assert.equal(h.get('cluster-results').children.length,50);h.get('cluster-next').onclick();assert.equal(h.get('cluster-results').children.length,25);assert.equal(h.get('cluster-next').disabled,true);
  h.get('cluster-search').value='Company 124';h.get('cluster-search').handlers.input();assert.equal(h.get('cluster-results').children.length,1);assert.match(h.get('cluster-results').children[0].innerHTML,/Company 124/);
  h.get('cluster-search').value='';h.get('cluster-search').handlers.input();h.get('industry').value='finance';h.get('industry').handlers.input();assert.match(h.get('cluster-count').textContent,/62/);
  h.context.closeDetail();assert.equal(h.get('detail').hidden,true);
});
test('the explicit maximum zoom action spreads overlapping pins',async()=>{
  const h=setup([[location('A','software development'),location('B','bank')]]);h.get('skip-location').onclick();await settle();
  h.group.handlers.clusterclick({type:'clusterclick',layer:{getAllChildMarkers:()=>h.group.pins}});h.map.zoom=19;
  let spreads=0;h.group.getVisibleParent=()=>({spiderfy(){spreads++;}});h.get('cluster-zoom').onclick();assert.equal(spreads,1);
});

const city={name:'Falls Church',region:'Virginia',country:'United States',lat:38.882,lng:-77.171};
function companyService(rows){return url=>{
  const params=new URL(url,'http://localhost').searchParams;
  return findCompanies(rows,params.get('q'),{center:[Number(params.get('lat')),Number(params.get('lng'))],limit:50,offset:Number(params.get('page'))*50,sort:params.get('sort'),radiusKm:params.has('radiusKm')?Number(params.get('radiusKm')):null,industry:params.get('industry'),locationQuery:params.get('location'),websiteOnly:params.get('website')==='1',exactName:params.get('exact')==='1'});
};}
test('Google search shows a single Google choice and opens closest-first locations only after selection',async()=>{
  const rows=[location('far','corporate or business office',{company:'Google',lat:51.5,lng:-.1,address:'London office'}),location('near','corporate or business office',{company:'Google',address:'New York office'}),location('different','software development',{company:'Google Ads Solutions'})];
  const h=setup([[]],{search:()=>({companies:rows}),companySearch:companyService(rows)});
  h.get('skip-location').onclick();await settle();assert.equal(h.get('city-search').value,'');
  await h.context.searchCompanies('google');const choices=h.get('city-results').children;assert.equal(choices.length,1);assert.equal(choices[0].textContent,'Google');assert.equal(h.get('detail').hidden,true);
  choices[0].onclick();await settle();assert.equal(h.get('company-title').textContent,'Google');assert.equal(h.get('company-sort').value,'nearest');assert.equal(h.get('company-results').children.length,2);
  assert.match(h.get('company-results').children[0].innerHTML,/New York office/);assert.match(h.get('company-results').children[1].innerHTML,/London office/);assert.match(h.get('detail').innerHTML,/Closest location/);
});

test('company search ignores addresses, cities, categories, and shared website domains',async()=>{
  const rows=[location('name','bank',{company:'Another company',address:'Google Road',city:'Google City',url:'https://google.com'})];
  const h=setup([rows],{search:()=>({companies:rows,places:[city]})});h.get('skip-location').onclick();await settle();await h.context.searchCompanies('Google');
  assert.equal(h.get('city-results').children.length,1);assert.match(h.get('city-results').children[0].textContent,/No companies found/);assert.equal(h.get('detail').hidden,true);
});

test('city selection leaves company mode, pans to the city and loads all categories without filtering by its name',async()=>{
  const google=location('google','software development',{company:'Google'});
  const bank=location('local bank','bank',{lat:city.lat,lng:city.lng}),cafe=location('local cafe','coffee shop',{lat:city.lat,lng:city.lng});
  const h=setup([[],[bank,cafe]],{preferences:{version:1,categories:['tech'],mode:'interests'},search:()=>({companies:[google]}),placeSearch:()=>({cities:[city]}),companySearch:companyService([google])});
  h.get('skip-location').onclick();await settle();const savedInterests=h.storage.get('atlas-interest-preferences');
  await h.context.searchCompanies('Google');h.get('city-results').children.find(node=>node.className==='company-suggestion').onclick();await settle();
  assert.equal(h.get('detail').hidden,false);
  h.get('include-shops').checked=false;
  await h.context.searchCompanies('Falls Church');assert.equal(h.map.center[0],40.748);
  h.get('city-results').children.find(node=>node.className==='place-suggestion').onclick();await settle();
  assert.deepEqual(Array.from(h.map.center),[city.lat,city.lng]);assert.equal(h.map.zoom,14);
  assert.equal(h.get('detail').hidden,true);assert.equal(h.get('search').value,'');assert.equal(h.get('industry').value,'');assert.equal(h.get('include-shops').checked,true);
  assert.equal(h.group.pins.length,3);assert.ok(h.group.pins.some(pin=>pin.config.title==='local bank'));assert.ok(h.group.pins.some(pin=>pin.config.title==='local cafe'));
  assert.match(h.get('city-search').value,/Falls Church/);assert.equal(h.get('city-results').hidden,true);
  assert.equal(h.storage.get('atlas-interest-preferences'),savedInterests);
  assert.equal(JSON.parse(h.storage.get('atlas-location-preferences')).label,'Falls Church, Virginia, United States');
  assert.equal(h.requests.filter(url=>url.startsWith('/api/world')).length,2);
});

test('submitting a city pans automatically, while an exact company and place collision offers labeled choices',async()=>{
  const h=setup([[],[]],{expandedPlaceSearch:()=>({places:[city]})});h.get('skip-location').onclick();await settle();
  h.get('city-search').value='Falls Church';h.get('city-form').handlers.submit({preventDefault(){}});await settle();
  assert.deepEqual(Array.from(h.map.center),[city.lat,city.lng]);assert.equal(h.get('detail').hidden,true);
  const sameName=location('brand','bank',{company:'Falls Church'});
  const ambiguous=setup([[]],{search:()=>({companies:[sameName]}),placeSearch:()=>({cities:[city]}),expandedPlaceSearch:()=>({places:[city]})});ambiguous.get('skip-location').onclick();await settle();
  await ambiguous.context.searchCompanies('Falls Church',true);
  assert.deepEqual(Array.from(ambiguous.map.center),[40.748,-73.985]);
  const children=ambiguous.get('city-results').children;assert.ok(children.some(node=>node.textContent==='Companies'));assert.ok(children.some(node=>node.textContent==='Places'));
  children.find(node=>node.className==='place-suggestion').onclick();await settle();assert.deepEqual(Array.from(ambiguous.map.center),[city.lat,city.lng]);
});

test('landmarks are looked up on submit, selected at neighborhood zoom, and stale searches cannot reopen results',async()=>{
  const landmark={name:'Eiffel Tower',region:'Paris',country:'France',lat:48.8584,lng:2.2945,zoom:16};
  let resolveCompany;
  const h=setup([[],[]],{search:()=>new Promise(resolve=>{resolveCompany=resolve;}),placeSearch:()=>({cities:[city]}),expandedPlaceSearch:()=>({places:[landmark]})});
  h.get('skip-location').onclick();await settle();const pending=h.context.searchCompanies('Falls Church');await settle();
  assert.equal(h.requests.some(url=>url.startsWith('/api/places')),false);
  h.get('city-results').children.find(node=>node.className==='place-suggestion').onclick();await settle();
  resolveCompany({companies:[location('late','bank',{company:'Falls Church'})]});await pending;
  assert.equal(h.get('city-results').hidden,true);assert.deepEqual(Array.from(h.map.center),[city.lat,city.lng]);
  const landmarkSearch=h.context.searchCompanies('Eiffel Tower',true);await settle();resolveCompany({companies:[]});await landmarkSearch;await settle();
  assert.deepEqual(Array.from(h.map.center),[landmark.lat,landmark.lng]);assert.equal(h.map.zoom,16);assert.equal(h.get('search').value,'');
});

test('place search still offers navigation when company search fails',async()=>{
  const h=setup([[],[]],{search:()=>Promise.reject(new Error('Offline')),placeSearch:()=>({cities:[city]})});h.get('skip-location').onclick();await settle();
  await h.context.searchCompanies('Falls Church');const choices=h.get('city-results').children;
  assert.ok(choices.some(node=>node.textContent?.includes('Company search is temporarily unavailable')));
  choices.find(node=>node.className==='place-suggestion').onclick();await settle();assert.deepEqual(Array.from(h.map.center),[city.lat,city.lng]);
});

test('selected companies request their stable ID and show official office labels and fetch dates',async()=>{
  const near=location('near','software company',{company:'Google',companyId:'wikidata-Q95',locationName:'Google NYC - St. John’s Terminal',address:'550 Washington St',lastChecked:'2026-10-04',source:'Google official office directory',sources:[{source:'Google official office directory'}]});
  const far=location('far','software company',{company:'Google',companyId:'wikidata-Q95',locationName:'Google London',lat:51.5,lng:-.1});
  const h=setup([[]],{search:()=>({companies:[near]}),companySearch:()=>({companies:[near,far],total:2})});h.get('skip-location').onclick();await settle();
  await h.context.searchCompanies('google');h.get('city-results').children[0].onclick();await settle();
  assert.ok(h.requests.some(url=>url.includes('companyId=wikidata-Q95')));assert.equal(h.get('company-results').children.length,2);assert.match(h.get('company-results').children[0].innerHTML,/St. John/);
  h.get('company-results').children[0].onclick();assert.ok(h.get('detail').children.some(node=>node.textContent?.includes('Last fetched:')));
});
test('unverified exact-name locations stay visible and explain their company association',async()=>{
  const brand=location('brand','software company',{company:'Acme',companyId:'wikidata-Q123'});
  const unverified=location('unverified','software company',{company:'Acme',companyId:'name-fallback',matchedCompanyId:'wikidata-Q123'});
  const h=setup([[]],{search:()=>({companies:[brand]}),companySearch:()=>({companies:[brand,unverified],total:2})});h.get('skip-location').onclick();await settle();
  await h.context.searchCompanies('Acme');h.get('city-results').children[0].onclick();await settle();
  assert.equal(h.get('company-results').children.length,2);const entry=h.get('company-results').children.find(node=>node.children.some(child=>child.textContent?.includes('affiliation unverified')));assert.ok(entry);
  entry.onclick();assert.ok(h.get('detail').children.some(node=>node.textContent?.includes('affiliation with the company is unverified')));
});

test('company branches are selectable, escaped, and do not change saved interests or home',async()=>{
  const branches=[location('one','coffee shop',{company:'<Cafe & Co>',lat:52.5,lng:13.4}),location('two','coffee shop',{company:'<Cafe & Co>',lat:40.7,lng:-74})];
  const h=setup([[]],{preferences:{version:1,categories:['tech'],mode:'interests'},search:()=>({query:{term:'Cafe',placeQuery:''},places:[],companies:branches})});
  h.get('skip-location').onclick();await settle();const home=h.storage.get('atlas-location-preferences'),interests=h.storage.get('atlas-interest-preferences');
  await h.context.searchCompanies('Cafe',true);
  await settle();assert.equal(h.get('detail').hidden,true);h.get('city-results').children.find(x=>x.className?.includes('company-suggestion')).onclick();await settle();assert.equal(h.get('city-results').hidden,true);assert.equal(h.get('company-results').children.length,2);assert.match(h.get('company-results').children[0].innerHTML,/&lt;Cafe &amp; Co&gt;/);
  assert.match(h.get('company-results').children[0].innerHTML,/km away/);h.get('company-results').children[0].onclick();await settle();
  assert.equal(h.get('industry').value,'');assert.equal(h.get('detail').hidden,false);assert.equal(h.group.pins[0].config.title,'<Cafe & Co>');
  assert.ok(h.get('detail').children.find(button=>button.textContent==='Back to company locations'));
  assert.equal(h.storage.get('atlas-location-preferences'),home);assert.equal(h.storage.get('atlas-interest-preferences'),interests);
});
test('the page has one search for companies and places without a mode selector or another business input',async()=>{
  const html=await readFile('dist/index.html','utf8');assert.ok(html.includes('placeholder="Search companies or places"'));assert.ok(!html.includes('id="search-kind"'));assert.ok(!html.includes('class="company-filter"'));assert.ok(html.includes('id="search" type="hidden"'));
});

test('an older company search response cannot replace the latest suggestions',async()=>{
  const pending=[];const h=setup([],{search:url=>new Promise(resolve=>pending.push({url,resolve}))});
  const first=h.context.searchCompanies('Old company'),second=h.context.searchCompanies('New company');await settle();
  pending[1].resolve({companies:[location('new','bank',{company:'New company'})]});await second;pending[0].resolve({companies:[location('old','bank',{company:'Old company'})]});await first;
  assert.equal(h.get('city-results').children[0].textContent,'New company');
});

test('typing a company filter sorts the sidebar by distance instead of alphabetically',async()=>{
  const h=setup([[location('Acme A far','software development',{lat:51.5,lng:-.1}),location('Acme Z near','software development')]]);
  h.get('skip-location').onclick();await settle();h.get('search').value='Acme';h.get('search').handlers.input();
  assert.match(h.get('results').children[0].innerHTML,/Acme Z near/);assert.match(h.get('results').children[0].innerHTML,/m away/);
});

test('company autocomplete shows unique names only and opens the selected company after a click',async()=>{
  const branches=[location('one','coffee shop',{company:'Starbucks',address:'SECRET FIRST ADDRESS'}),location('two','coffee shop',{company:'Starbucks',address:'SECRET SECOND ADDRESS',lat:40.8,lng:-74}),location('other','software development',{company:'Star Consulting',address:'SECRET THIRD ADDRESS'}),location('shared-domain','bank',{company:'Other Company',url:'https://starbucks.com',address:'SECRET FOURTH ADDRESS'})];
  const h=setup([branches],{search:()=>({query:{term:'Star',placeQuery:''},places:[],companies:branches}),companySearch:companyService(branches)});
  h.get('skip-location').onclick();await settle();await h.context.searchCompanies('Star');
  const suggestions=h.get('city-results').children.filter(x=>x.className?.includes('company-suggestion'));assert.equal(suggestions.length,2);
  assert.ok(suggestions.every(x=>!x.textContent.includes('SECRET')&&!x.textContent.includes('away')&&!x.textContent.includes('coffee')));
  assert.equal(h.get('detail').hidden,true);assert.equal(h.requests.some(url=>url.startsWith('/api/companies')),false);
  await h.context.searchCompanies('Star',true);assert.equal(h.get('detail').hidden,true);
  h.get('city-results').children.find(x=>x.textContent==='Starbucks').onclick();await settle();
  assert.equal(h.get('company-title').textContent,'Starbucks');assert.equal(h.get('company-results').children.length,2);assert.ok(h.get('company-results').children.every(x=>x.innerHTML.includes('Starbucks')&&!x.innerHTML.includes('Star Consulting')));
  assert.match(h.requests.find(url=>url.startsWith('/api/companies')),/q=Starbucks&/);assert.match(h.requests.find(url=>url.startsWith('/api/companies')),/exact=1/);assert.match(h.get('company-results').children[0].innerHTML,/SECRET FIRST ADDRESS/);
});
test('clearing or replacing a query closes the old company panel before showing new choices',async()=>{
  const rows=[location('one','software development',{company:'Google'})];const h=setup([[]],{search:()=>({companies:rows}),companySearch:companyService(rows)});
  h.get('skip-location').onclick();await settle();await h.context.searchCompanies('Google');h.get('city-results').children[0].onclick();await settle();assert.equal(h.get('detail').hidden,false);
  h.get('city-search').value='';h.get('city-search').handlers.input();assert.equal(h.get('detail').hidden,true);assert.equal(h.get('city-results').hidden,true);assert.equal(h.get('search').value,'');
});

test('company panel paginates the complete result set and applies radius, category, address, and website filters',async()=>{
  const rows=Array.from({length:123},(_,i)=>location(`branch-${i}`,'software development',{company:`Acme ${String(i).padStart(3,'0')}`,lat:40.748+i*.01,lng:-73.985,city:i<10?'New York':'Other town',url:i%2?'https://acme.com':undefined}));
  const h=setup([[]],{search:()=>({query:{term:'Acme',placeQuery:''},places:[],companies:rows.slice(0,8)}),companySearch:companyService(rows)});
  h.get('skip-location').onclick();await settle();h.context.openCompanyPanel('Acme',{seedRows:rows.slice(0,8)});await settle();
  assert.equal(h.get('detail').hidden,false);assert.equal(h.get('company-sort').value,'nearest');assert.equal(h.get('company-results').children.length,50);assert.match(h.get('company-count').textContent,/123/);
  assert.match(h.get('company-results').children[0].innerHTML,/Acme 000/);h.get('company-next').onclick();await settle();assert.match(h.get('company-results').children[0].innerHTML,/Acme 050/);
  h.get('company-next').onclick();await settle();assert.equal(h.get('company-results').children.length,23);assert.equal(h.get('company-next').disabled,true);
  h.get('company-radius').value='5';h.get('company-radius').handlers.change();await settle();assert.match(h.get('company-page').textContent,/1 \/ 1/);assert.equal(h.get('company-results').children.length,5);
  h.get('company-website').checked=true;h.get('company-website').handlers.change();await settle();assert.equal(h.get('company-results').children.length,2);assert.match(h.get('company-results').children[0].innerHTML,/Acme 001/);
  h.get('company-results').children[0].onclick();h.get('detail').children.find(x=>x.textContent==='Back to company locations').onclick();assert.equal(h.get('company-radius').value,'5');assert.equal(h.get('company-website').checked,true);
  h.get('company-industry').value='missing';h.get('company-industry').handlers.input();await h.context.refreshCompanyPanel();assert.equal(h.get('company-results').children.length,1);assert.match(h.get('company-results').children[0].textContent,/No locations/);
  h.get('company-industry').value='software';h.get('company-industry').handlers.input();h.get('company-area').value='other town';h.get('company-area').handlers.input();await h.context.refreshCompanyPanel();assert.match(h.get('company-count').textContent,/0 matching/);
  h.context.closeDetail();
});
test('a freshly shared device location controls company distance order even when the map is elsewhere',async()=>{
  const rows=[location('ny','bank',{company:'Acme'}),location('berlin','bank',{company:'Acme',lat:52.52,lng:13.405})];
  const h=setup([[]],{devicePreference:{version:1,center:[52.52,13.405],accuracy:20,capturedAt:Date.now()},search:()=>({query:{term:'Acme',placeQuery:''},places:[],companies:rows}),companySearch:companyService(rows)});
  h.get('skip-location').onclick();await settle();h.context.testDeviceLocation={version:1,center:[52.52,13.405],accuracy:20,capturedAt:Date.now()};runInNewContext('deviceLocation=testDeviceLocation;deviceLocationFresh=true;',h.context);await h.context.searchCompanies('Acme',true);h.get('city-results').children.find(x=>x.className?.includes('company-suggestion')).onclick();await settle();
  assert.match(h.get('company-results').children[0].innerHTML,/0 m away/);assert.match(h.get('company-origin').textContent,/your shared location/);
  assert.equal(h.get('search').value,'Acme');
});
test('late company panel responses cannot overwrite a newer query or reopen a closed panel',async()=>{
  const pending=[];const h=setup([],{companySearch:url=>new Promise(resolve=>pending.push({url,resolve}))});
  h.context.openCompanyPanel('Old company');h.context.openCompanyPanel('New company');await settle();
  pending[1].resolve({companies:[location('new','bank',{company:'New company'})],total:1});await settle();
  pending[0].resolve({companies:[location('old','bank',{company:'Old company'})],total:1});await settle();assert.equal(h.get('company-title').textContent,'New company');assert.match(h.get('company-results').children[0].innerHTML,/New company/);
  h.context.openCompanyPanel('Closed company');await settle();h.context.closeDetail();pending[2].resolve({companies:[location('closed','bank',{company:'Closed company'})],total:1});await settle();assert.equal(h.get('detail').hidden,true);
});
test('company panel errors retain local matches and retry replaces them with fresh results',async()=>{
  let fail=true;const h=setup([[location('local','bank',{company:'Acme'})]],{companySearch:()=>fail?Promise.reject(new Error('Search offline')):{companies:[location('fresh','bank',{company:'Acme',lat:40.749,lng:-73.985})],total:1}});
  h.get('skip-location').onclick();await settle();h.context.openCompanyPanel('Acme');await settle();assert.match(h.get('company-error').textContent,/Search offline/);assert.equal(h.get('company-retry').hidden,false);assert.equal(h.get('company-results').children.length,1);
  fail=false;await h.context.refreshCompanyPanel();assert.equal(h.get('company-error').hidden,true);assert.equal(h.get('company-results').children.length,1);
});
