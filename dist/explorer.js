const el = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let offices = [], selected = null, savedView = false, loading = false, requestVersion = 0, loadTimer, activeController;
const exploredLocations = new Map();
const businessCategories = window.AtlasCategories || {options:[], classify:()=>['other']};
let markerRows = [];
let interests = [], categoryMode = '', interestsReady = !businessCategories.options.length, draftInterests = new Set();
let clusterSelection = null, panelMode = null;
let companySelection=null,companyPanelVersion=0,companyPanelController,companyFilterTimer;
let deviceLocation=null,deviceLocationFresh=false,userDot=null,userAccuracy=null;
const heroCatalog=window.AtlasHeroes;
let markerPreference=heroCatalog?.validate(null)||{version:1,id:'spider-man',color:null,custom:null},markerUploadVersion=0;
try{if(heroCatalog)markerPreference=heroCatalog.validate(JSON.parse(localStorage.getItem('atlas-marker-preferences')||'null'));}catch{}
try {
  const preference=JSON.parse(localStorage.getItem('atlas-interest-preferences')||'null');
  const valid=new Set(businessCategories.options.map(([id])=>id));
  if(preference?.version===1&&Array.isArray(preference.categories)){
    const categories=[...new Set(preference.categories.filter(id=>valid.has(id)))];
    if(preference.mode===''||valid.has(preference.mode)||(preference.mode==='interests'&&categories.length)){
      interests=categories;categoryMode=preference.mode;interestsReady=true;
    }
  }
}catch{}
let locationChosen=false, locationDialogActive=false, startingPlaceVersion=0, startingPlaceTimer, geoAttempt=0;
const unsavedPreferences=new Set();
let saved = new Map();
try { const data = JSON.parse(localStorage.getItem('atlas-saved-offices') || '[]'); if(Array.isArray(data)) saved = new Map(data.filter(o=>o&&typeof o.id==='string').map(o=>[o.id,o])); } catch {}
let map = null, markers = null;
const places = {sf:[37.785,-122.41],ny:[40.748,-73.985],london:[51.515,-0.12],berlin:[52.52,13.405],bengaluru:[12.975,77.605],singapore:[1.295,103.85],tokyo:[35.68,139.765],sydney:[-33.868,151.207]};
const placeLabels={sf:'San Francisco, United States',ny:'New York, United States',london:'London, United Kingdom',berlin:'Berlin, Germany',bengaluru:'Bengaluru, India',singapore:'Singapore',tokyo:'Tokyo, Japan',sydney:'Sydney, Australia'};
function validPreferredLocation(value){return value?.version===1&&Array.isArray(value.center)&&value.center.length===2&&value.center.every(Number.isFinite)&&Math.abs(value.center[0])<=85&&Math.abs(value.center[1])<=180&&typeof value.label==='string'&&value.label.trim().length>0&&value.label.length<=160;}
let preferredLocation=null;
// A new visit must resolve its location again; old coordinates never authorize this visit.
try{localStorage.removeItem?.('atlas-device-location');if(JSON.parse(localStorage.getItem('atlas-location-preferences')||'null')?.source==='device')localStorage.removeItem?.('atlas-location-preferences');}catch{}
try { if(window.L){
  map = L.map('map',{zoomControl:false,minZoom:2,maxBounds:[[-85,-180],[85,180]],maxBoundsViscosity:1}).setView(places.ny,16);
  L.control.zoom({position:'bottomright'}).addTo(map);
  map.attributionControl.addAttribution('&copy; <a href="https://docs.overturemaps.org/attribution">Overture Maps Foundation</a>');
  L.tileLayer('https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=cb1_493b_1_b141d8e484b77382851c94d3',{attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',maxZoom:19}).addTo(map);
  markers = L.markerClusterGroup ? L.markerClusterGroup({
    maxClusterRadius:zoom=>zoom<8?100:zoom<14?80:55,
    showCoverageOnHover:false,zoomToBoundsOnClick:false,spiderfyOnMaxZoom:false,
    removeOutsideVisibleBounds:true,animate:true,
    iconCreateFunction:cluster=>{
      const count=cluster.getChildCount(),size=count<100?38:count<1000?46:56;
      return L.divIcon({html:`<span>${count.toLocaleString()}</span>`,className:'atlas-cluster',iconSize:[size,size],iconAnchor:[size/2,size/2]});
    }
  }) : L.layerGroup();
  markers.addTo(map);
  markers.on?.('clusterclick clusterkeypress',event=>{
    if(event.type!=='clusterkeypress'||event.originalEvent?.key==='Enter'||event.originalEvent?.keyCode===13)showCluster(event.layer);
  });
  map.on('moveend',()=>{if(savedView||!locationChosen)return;clearTimeout(loadTimer);loadTimer=setTimeout(loadArea,700);});
}else{el('map-error').hidden=false;} } catch(error) { map = null; markers = null; el('map-error').hidden=false; }
drawUserLocation();
function status(message){el('data-status').textContent=message;}
function drawUserLocation(){
  if(!map)return;
  if(userDot)map.removeLayer?.(userDot);if(userAccuracy)map.removeLayer?.(userAccuracy);userDot=null;userAccuracy=null;
  if(!deviceLocation||!L.marker||!L.divIcon||!heroCatalog)return;
  const label='Your shared location',appearance=heroCatalog.appearance(markerPreference);
  if(Number.isFinite(deviceLocation.accuracy)&&deviceLocation.accuracy>0&&L.circle)userAccuracy=L.circle(deviceLocation.center,{radius:deviceLocation.accuracy,color:appearance.color,weight:1,opacity:.3,fillColor:appearance.color,fillOpacity:.12,interactive:false}).addTo(map);
  let pane='overlayPane';if(map.createPane){const layer=map.getPane?.('atlasUserLocation')||map.createPane('atlasUserLocation');layer.style.zIndex='620';pane='atlasUserLocation';}
  const icon=L.divIcon({className:'atlas-user-hero',html:`<span class="hero-beacon" style="--hero-color:${appearance.color};color:${appearance.ink}">${appearance.html}</span>`,iconSize:[44,44],iconAnchor:[22,22],tooltipAnchor:[0,-24]});
  userDot=L.marker(deviceLocation.center,{pane,icon,zIndexOffset:1000,title:`${label} · ${appearance.name}`,alt:`Your location: ${appearance.name}`,bubblingMouseEvents:false}).addTo(map);
  userDot.bindTooltip?.(`${label} · ${appearance.name}${Number.isFinite(deviceLocation.accuracy)?` (accuracy about ${Math.round(deviceLocation.accuracy)} m)`:''}`);
  userDot.on?.('click',openMarkerPicker);
}
function updateMarkerSummary(){
  if(!heroCatalog)return;const appearance=heroCatalog.appearance(markerPreference);
  for(const id of ['marker-mini','marker-preview']){const node=el(id);node.innerHTML=appearance.html;node.setAttribute('style',`--hero-color:${appearance.color};color:${appearance.ink}`);}
  el('marker-name').textContent=appearance.name;el('marker-preview-name').textContent=appearance.name;el('marker-color').value=appearance.color;
}
function renderMarkerOptions(){
  if(!heroCatalog)return;
  const query=el('marker-search').value.trim().toLowerCase(),universe=el('marker-universe').value;
  const matches=heroCatalog.all.filter(hero=>(!universe||hero.universe===universe)&&hero.name.toLowerCase().includes(query));
  el('marker-options').replaceChildren();
  for(const hero of matches){
    const button=document.createElement('button'),appearance=heroCatalog.appearance({id:hero.id});button.type='button';button.className='hero-choice';
    button.setAttribute('aria-pressed',String(!markerPreference.custom&&markerPreference.id===hero.id));button.setAttribute('aria-label',`Use ${hero.name} logo`);
    button.innerHTML=`<span class="hero-choice-icon" style="--hero-color:${appearance.color};color:${appearance.ink}">${appearance.html}</span><strong>${esc(hero.name)}</strong><small>${hero.universe}</small>`;
    button.onclick=()=>setMarkerPreference({version:1,id:hero.id,color:null,custom:null});el('marker-options').append(button);
  }
  el('marker-result-count').textContent=`${matches.length} of ${heroCatalog.all.length} hero emblems`;
  if(!matches.length){const note=document.createElement('p');note.className='hero-empty';note.textContent='No matching heroes. Try another name, or upload your own logo below.';el('marker-options').append(note);}
}
function setMarkerPreference(value){
  if(!heroCatalog)return;++markerUploadVersion;markerPreference=heroCatalog.validate(value);
  persistPreference('atlas-marker-preferences',markerPreference);updateMarkerSummary();renderMarkerOptions();drawUserLocation();
  el('marker-status').textContent=`${heroCatalog.appearance(markerPreference).name} selected. ${unsavedPreferences.has('atlas-marker-preferences')?'Your choice applies to this visit; browser storage could not save it.':'Your choice is saved in this browser.'}`;
}
function openMarkerPicker(){
  if(!heroCatalog)return;updateMarkerSummary();renderMarkerOptions();el('marker-status').textContent='Choose a hero, change the glow color, or upload your own logo.';
  const dialog=el('marker-dialog');if(dialog.showModal)dialog.showModal();else{dialog.setAttribute('open','');dialog.open=true;}
  el('marker-search').focus?.();
}
function closeMarkerPicker(){const dialog=el('marker-dialog');if(dialog.close)dialog.close();else{dialog.removeAttribute?.('open');dialog.open=false;}el('customize-marker').focus?.();}
el('customize-marker').onclick=openMarkerPicker;el('marker-done').onclick=closeMarkerPicker;
el('marker-dialog').addEventListener('cancel',event=>{event.preventDefault();closeMarkerPicker();});
el('marker-search').addEventListener('input',renderMarkerOptions);el('marker-universe').addEventListener('change',renderMarkerOptions);
el('marker-color').addEventListener('input',()=>setMarkerPreference({...markerPreference,color:el('marker-color').value}));
el('marker-reset').onclick=()=>setMarkerPreference({id:'spider-man'});
el('marker-upload').addEventListener('change',()=>{
  const input=el('marker-upload'),file=input.files?.[0];if(!file)return;
  if(!['image/png','image/jpeg','image/webp','image/svg+xml'].includes(file.type)||file.size>150000){el('marker-status').textContent='Choose a PNG, JPG, WebP, or SVG smaller than 150 KB.';input.value='';return;}
  const version=++markerUploadVersion,reader=new FileReader();
  reader.onload=()=>{if(version!==markerUploadVersion)return;if(!heroCatalog.validImage(reader.result)){el('marker-status').textContent='This image could not be used. Try another file.';return;}setMarkerPreference({...markerPreference,custom:reader.result});};
  reader.onerror=()=>{if(version===markerUploadVersion)el('marker-status').textContent='This image could not be read. Try another file.';};reader.readAsDataURL(file);input.value='';
});
updateMarkerSummary();
function searchOrigin(){
  if(deviceLocation)return {center:[...deviceLocation.center],label:'your shared location'};
  if(preferredLocation)return {center:[...preferredLocation.center],label:preferredLocation.label};
  const center=map?.getCenter?.();return {center:center?[center.lat,center.lng]:[...places.ny],label:center?'the map center':'New York'};
}
function distanceFrom(center,row){
  if(!center||!Number.isFinite(row.lat)||!Number.isFinite(row.lng))return Infinity;
  const rad=n=>n*Math.PI/180,a=rad(row.lat-center[0]),b=rad(row.lng-center[1]),h=Math.sin(a/2)**2+Math.cos(rad(center[0]))*Math.cos(rad(row.lat))*Math.sin(b/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
function distanceLabel(center,row){const distance=distanceFrom(center,row);return !Number.isFinite(distance)?'Distance unavailable':distance<1?`${Math.round(distance*1000)} m away`:`${distance.toLocaleString(undefined,{maximumFractionDigits:1})} km away`;}
function validCompany(row){return row&&typeof row.id==='string'&&typeof row.company==='string'&&row.company.trim()&&Number.isFinite(row.lat)&&Number.isFinite(row.lng)&&Math.abs(row.lat)<=85&&Math.abs(row.lng)<=180;}
function companyMatches(row,term,exactName=false){
  const domainQuery=/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#].*)?$/i.test(term.trim());let value=term;
  if(domainQuery){try{value=new URL(/^https?:\/\//i.test(term)?term:`https://${term}`).hostname.replace(/^www\./i,'');}catch{}}
  const q=queryFold(value);let domain='';try{domain=new URL(row.url).hostname.replace(/^www\./,'');}catch{}
  return validCompany(row)&&(exactName?queryFold(row.company)===q:q.split(' ').filter(Boolean).every(token=>queryFold(row.company).includes(token)||domainQuery&&queryFold(domain).includes(token)));
}
function companyFilterMatches(row,state){
  return (state.companyId?(row.companyId===state.companyId||row.matchedCompanyId===state.companyId):companyMatches(row,state.term,state.exactName))&&(!state.websiteOnly||/^https?:\/\//i.test(row.url||''))&&(state.radiusKm===null||distanceFrom(state.center,row)<=state.radiusKm)&&queryFold(state.industry).split(' ').filter(Boolean).every(token=>queryFold(row.industry).includes(token))&&queryFold(state.locationQuery).split(' ').filter(Boolean).every(token=>queryFold(`${row.address||''} ${row.city||''} ${row.country||''}`).includes(token));
}
function sortCompanies(rows,state){return [...rows].sort((a,b)=>(state.sort==='name'?a.company.localeCompare(b.company):distanceFrom(state.center,a)-distanceFrom(state.center,b))||a.company.localeCompare(b.company)||a.id.localeCompare(b.id));}
function clearCompanySearch(){window.atlasJobs?.cancel();companySelection=null;++companyPanelVersion;companyPanelController?.abort();clearTimeout(companyFilterTimer);}
function matching(){
  const tokens=queryFold(el('search').value).split(' ').filter(Boolean);
  const category=el('industry').value;
  const rows=(savedView?[...saved.values()]:offices).filter(o=>(savedView||el('include-shops').checked||o.url)&&(!companySelection||companyFilterMatches(o,companySelection))&&(!category||(category==='interests'?businessCategories.classify(o).some(id=>interests.includes(id)):businessCategories.classify(o).includes(category)))&&(companySelection?.companyId||tokens.every(token=>queryFold(`${o.company} ${o.city} ${o.address} ${o.industry} ${o.url||''}`).includes(token))));
  const origin=companySelection?.center||searchOrigin().center;return rows.sort((a,b)=>distanceFrom(origin,a)-distanceFrom(origin,b)||a.company.localeCompare(b.company));
}
function visibleLocations(rows){
  if(!map)return rows;
  const b=map.getBounds();return rows.filter(o=>o.lat>=b.getSouth()&&o.lat<=b.getNorth()&&o.lng>=b.getWest()&&o.lng<=b.getEast());
}
function bookmark(o){saved.has(o.id)?saved.delete(o.id):saved.set(o.id,o);try{localStorage.setItem('atlas-saved-offices',JSON.stringify([...saved.values()]));}catch{status('Browser storage is full. This save will last only until you close the page.');}render();if(selected)showDetail(selected,false);}
function render(){
  const rows=matching(),visible=savedView?rows:visibleLocations(rows);el('saved-count').textContent=saved.size;el('results-count').textContent=`${visible.length} ${savedView?'saved locations':'locations in view'}`;
  const category=el('industry').value==='interests'?`Your interests (${interests.length})`:businessCategories.options.find(([id])=>id===el('industry').value)?.[1];
  el('map-count').textContent=`${category|| (savedView?'Saved locations':'All categories')} · ${rows.length.toLocaleString()} loaded`;
  el('results').replaceChildren();
  visible.slice(0,200).forEach(o=>{
    const card=document.createElement('article');card.className='card'+(selected?.id===o.id?' selected':'');card.tabIndex=0;card.setAttribute('aria-label',`Explore ${o.company}`);
    card.innerHTML=`<div class="card-top"><div class="logo" style="background:#426c51">${esc(o.company.slice(0,1).toUpperCase())}</div><div><div class="company-name">${esc(o.company)}</div><div class="location">${esc(o.address||o.city||'Address not recorded')}</div></div><button class="bookmark ${saved.has(o.id)?'is-saved':''}" aria-label="${saved.has(o.id)?'Unsave':'Save'} ${esc(o.company)}" aria-pressed="${saved.has(o.id)}">${saved.has(o.id)?'◆':'◇'}</button></div><div class="card-bottom"><span class="tag">${esc(o.industry)}</span><span class="tag">${esc(o.kind)}</span><span class="jobs">${esc(distanceLabel(companySelection?.center||searchOrigin().center,o))} ↗</span></div>`;
    const open=()=>{clusterSelection=null;showDetail(o);};card.onclick=open;card.onkeydown=e=>{if(e.target===card&&['Enter',' '].includes(e.key)){e.preventDefault();open();}};
    card.querySelector('button').onclick=e=>{e.stopPropagation();bookmark(o);};el('results').append(card);
  });
  if(map&&(rows.length!==markerRows.length||rows.some((o,i)=>o!==markerRows[i]))){
    const dotIcon=L.divIcon({className:'atlas-place-dot',html:'',iconSize:[10,10],iconAnchor:[5,5]});
    const pins=rows.map(o=>{const pin=L.marker([o.lat,o.lng],{icon:dotIcon,title:o.company,alt:o.company}).bindTooltip(esc(o.company)).on('click',()=>{clusterSelection=null;showDetail(o);});pin.atlasLocation=o;return pin;});
    markers.clearLayers();if(markers.addLayers)markers.addLayers(pins);else pins.forEach(pin=>markers.addLayer(pin));markerRows=rows;
  }
  if(visible.length>200){const note=document.createElement('p');note.className='empty';note.textContent='Showing the first 200 list entries. All matching locations appear on the map. Use search or categories to narrow the list.';el('results').append(note);}
  if(!visible.length)el('results').innerHTML=`<div class="empty">${!locationChosen?'Choose a starting location to explore nearby companies.':loading?'Loading worldwide place data…':savedView?'No saved locations match. Save a location from Explore.':map&&map.getZoom()<14?'Explore a city to load places. Loaded locations stay grouped as you zoom out.':'No matching locations in this view. Clear filters or explore another area. Dataset coverage varies.'}</div>`;
  if(selected&&!rows.some(o=>o.id===selected.id)){selected=null;if(!clusterSelection){panelMode=null;el('detail').hidden=true;}}
  if(clusterSelection&&!selected)renderClusterPanel();
  else if(companySelection&&!selected)renderCompanyPanel();
}
function openCompanyPanel(term,{center=null,originLabel=null,radiusKm=null,seedRows=[],exactName=false,companyId=null}={}){
  clearCompanySearch();++cityVersion;searchController?.abort();hidePlaceResults();
  const origin=searchOrigin();selected=null;clusterSelection=null;panelMode=null;savedView=false;
  el('saved').classList.remove('active');el('explore').classList.add('active');el('industry').value='';el('include-shops').checked=true;el('search').value=term;
  const seeds=new Map([...offices,...saved.values(),...seedRows].filter(row=>companyId?(row.companyId===companyId||row.matchedCompanyId===companyId):companyMatches(row,term,exactName)).map(row=>[row.id,row]));
  companySelection={term,exactName,companyId,center:center||origin.center,originLabel:originLabel||origin.label,radiusKm,industry:'',locationQuery:'',websiteOnly:false,sort:'nearest',page:0,total:seeds.size,rows:[],seedRows:[...seeds.values()],loading:false,error:''};
  companySelection.rows=sortCompanies([...seeds.values()].filter(row=>companyFilterMatches(row,companySelection)),companySelection).slice(0,50);
  for(const row of seeds.values())exploredLocations.set(row.id,{kind:'Business',industry:'Unknown category',...row});offices=[...exploredLocations.values()];
  render();refreshCompanyPanel();
}
async function refreshCompanyPanel(){
  const state=companySelection;if(!state)return;
  const version=++companyPanelVersion;companyPanelController?.abort();const controller=companyPanelController=new AbortController();
  state.loading=true;state.error='';renderCompanyPanel();
  const params=new URLSearchParams({q:state.term,lat:state.center[0],lng:state.center[1],page:state.page,limit:50,sort:state.sort,industry:state.industry,location:state.locationQuery,website:state.websiteOnly?'1':'0',exact:state.exactName?'1':'0'});
  if(state.radiusKm!==null)params.set('radiusKm',state.radiusKm);
  if(state.companyId)params.set('companyId',state.companyId);
  try{
    const response=await fetch(`/api/companies?${params}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])});const data=await response.json();
    if(companySelection!==state||version!==companyPanelVersion)return;if(!response.ok)throw new Error(data.error||'Company locations are unavailable.');
    if(!Array.isArray(data.companies)||!Number.isFinite(data.total))throw new Error('Company search returned an invalid response.');
    state.total=data.total;state.rows=data.companies.filter(validCompany);state.localOnly=false;state.globalStatus=data.globalStatus;state.globalLocations=data.globalLocations;
    if(!state.total){const local=sortCompanies(state.seedRows.filter(row=>companyFilterMatches(row,state)),state);state.total=local.length;state.rows=local.slice(state.page*50,state.page*50+50);state.localOnly=local.length>0;}
    if(state.page>0&&state.page*50>=state.total){state.page=Math.max(0,Math.ceil(state.total/50)-1);refreshCompanyPanel();return;}
    for(const row of state.rows)exploredLocations.set(row.id,{kind:'Business',industry:'Unknown category',...row});offices=[...exploredLocations.values()];
    if(data.unreadableTiles)state.error='Some cached locations could not be read.';
  }catch(error){if(companySelection!==state||version!==companyPanelVersion)return;if(error.name!=='AbortError')state.error=`${error.message} Showing available local matches. Use Retry to try again.`;const local=sortCompanies(state.seedRows.filter(row=>companyFilterMatches(row,state)),state);state.total=local.length;state.rows=local.slice(state.page*50,state.page*50+50);state.localOnly=true;}
  finally{if(companySelection===state&&version===companyPanelVersion){state.loading=false;render();}}
}
function renderCompanyPanel(){
  const state=companySelection;if(!state)return;
  const detail=el('detail');detail.hidden=false;detail.classList.toggle('cluster-panel',true);
  if(panelMode!=='company'){
    panelMode='company';detail.innerHTML='<button class="close" aria-label="Close company results">&times;</button><span class="eyebrow">COMPANY LOCATIONS</span><h3 id="company-title"></h3><p id="company-origin" class="cluster-context"></p><details class="company-jobs"><summary>Job openings</summary><div id="company-jobs"></div></details><div class="company-panel-filters"><label>Sort<select id="company-sort"><option value="nearest">Closest location</option><option value="name">Company name</option></select></label><label>Distance<select id="company-radius"><option value="">Any distance</option><option value="5">Within 5 km</option><option value="25">Within 25 km</option><option value="100">Within 100 km</option></select></label><label>Category contains<input id="company-industry" type="search" placeholder="e.g. coffee or software"></label><label>City or address contains<input id="company-area" type="search" placeholder="e.g. Manhattan"></label><label class="company-website"><input id="company-website" type="checkbox"> Has a website</label></div><p id="company-count" role="status" aria-live="polite"></p><p id="company-error" role="status"></p><button id="company-retry" type="button" class="cluster-zoom" hidden>Retry search</button><div id="company-results"></div><div class="cluster-pagination"><button id="company-prev" type="button">Previous</button><span id="company-page"></span><button id="company-next" type="button">Next</button></div><p id="company-coverage" class="search-coverage"></p>';
    detail.querySelector('.close').onclick=closeDetail;
    const change=(key,value,delay=0)=>{if(companySelection!==state)return;state[key]=value;state.page=0;++companyPanelVersion;companyPanelController?.abort();state.loading=false;clearTimeout(companyFilterTimer);render();if(delay)companyFilterTimer=setTimeout(()=>{if(companySelection===state)refreshCompanyPanel();},delay);else refreshCompanyPanel();};
    el('company-sort').value=state.sort;el('company-radius').value=state.radiusKm===null?'':String(state.radiusKm);el('company-industry').value=state.industry;el('company-area').value=state.locationQuery;el('company-website').checked=state.websiteOnly;
    el('company-sort').addEventListener('change',()=>change('sort',el('company-sort').value));
    el('company-radius').addEventListener('change',()=>change('radiusKm',el('company-radius').value?Number(el('company-radius').value):null));
    el('company-industry').addEventListener('input',()=>change('industry',el('company-industry').value,180));
    el('company-area').addEventListener('input',()=>change('locationQuery',el('company-area').value,180));
    el('company-website').addEventListener('change',()=>change('websiteOnly',el('company-website').checked));
    el('company-prev').onclick=()=>{if(!state.loading&&state.page>0){state.page--;refreshCompanyPanel();}};el('company-next').onclick=()=>{if(!state.loading&&(state.page+1)*50<state.total){state.page++;refreshCompanyPanel();}};
    el('company-retry').onclick=refreshCompanyPanel;
  }
  el('company-title').textContent=state.term;el('company-origin').textContent=`Distances from ${state.originLabel}. ${state.sort==='nearest'?'Nearest locations appear first.':'Locations are sorted by company name.'}`;
  el('company-count').textContent=state.loading?'Finding matching company locations…':`${state.total.toLocaleString()} matching locations`;
  el('company-error').textContent=state.error;el('company-error').hidden=!state.error;el('company-retry').hidden=!state.error;
  el('company-results').replaceChildren();
  sortCompanies(state.rows.filter(row=>companyFilterMatches(row,state)),state).forEach(row=>{
    const button=document.createElement('button');button.type='button';button.className='cluster-location';
    button.innerHTML=`<strong>${esc(row.locationName||row.company)}</strong><span>${esc(row.address||row.city||row.country||'Address not recorded')}</span><span class="company-distance">${esc(distanceLabel(state.center,row))}</span><span class="tag">${esc(row.industry||'Unknown category')}</span>`;
    if(row.matchedCompanyId&&row.companyId!==row.matchedCompanyId){const note=document.createElement('span');note.className='source-metadata';note.textContent='Name match · company affiliation unverified';button.append(note);}
    button.onclick=()=>{const value={kind:'Business',industry:'Unknown category',...row};exploredLocations.set(row.id,value);offices=[...exploredLocations.values()];showDetail(value);};el('company-results').append(button);
  });
  if(!el('company-results').children.length){const message=document.createElement('p');message.className='empty';message.textContent=state.loading?'Loading company locations…':'No locations match these filters. Try increasing the distance or clearing a filter.';el('company-results').append(message);}
  const pages=Math.max(1,Math.ceil(state.total/50));el('company-page').textContent=`${state.page+1} / ${pages}`;el('company-prev').disabled=state.loading||state.page===0;el('company-next').disabled=state.loading||state.page+1>=pages;
  const jobWebsite=state.jobWebsite||[...state.seedRows,...state.rows].find(row=>row.companyId===state.companyId&&row.url)?.url||'';if(jobWebsite)state.jobWebsite=jobWebsite;
  window.atlasJobs?.mount(el('company-jobs'),{companyId:state.companyId,company:state.term,website:jobWebsite});
  el('company-coverage').textContent=state.localOnly?'Showing matching saved locations and locations available in this visit.':state.globalStatus==='complete'?`Searching ${state.globalLocations.toLocaleString()} places from the full worldwide release plus company imports. Source coverage varies; distances are straight-line estimates.`:state.globalStatus?`Global import in progress: ${(state.globalLocations||0).toLocaleString()} places ready. Results will expand as files finish.`:'Showing imported and explored locations. Coverage varies by company. Distances are straight-line estimates.';
}
function showCluster(cluster){
  const ids=new Set(cluster.getAllChildMarkers().map(pin=>pin.atlasLocation?.id).filter(Boolean));
  if(!ids.size)return;
  selected=null;clusterSelection={ids,query:'',page:0};renderClusterPanel();el('cluster-search').focus?.();
}
function clusterRows(){return clusterSelection?matching().filter(o=>clusterSelection.ids.has(o.id)).sort((a,b)=>a.company.localeCompare(b.company)):[];}
function renderClusterPanel(){
  if(!clusterSelection)return;
  const detail=el('detail');detail.hidden=false;detail.classList.toggle('cluster-panel',true);
  if(panelMode!=='cluster'){
    panelMode='cluster';detail.innerHTML='<button class="close" aria-label="Close group list">&times;</button><span class="eyebrow">INSIDE THIS MAP CIRCLE</span><h3>Locations in this group</h3><p id="cluster-count" role="status" aria-live="polite"></p><p class="cluster-context">These places are grouped on the map. They may share an address or be in nearby buildings.</p><input id="cluster-search" type="search" placeholder="Search this group" aria-label="Search locations in this group"><button id="cluster-zoom" class="cluster-zoom" type="button">Zoom to locations</button><div id="cluster-results"></div><div class="cluster-pagination"><button id="cluster-prev" type="button">Previous</button><span id="cluster-page"></span><button id="cluster-next" type="button">Next</button></div>';
    detail.querySelector('.close').onclick=closeDetail;
    el('cluster-search').value=clusterSelection.query;
    el('cluster-search').addEventListener('input',()=>{clusterSelection.query=el('cluster-search').value;clusterSelection.page=0;renderClusterPanel();});
    el('cluster-prev').onclick=()=>{clusterSelection.page--;renderClusterPanel();};el('cluster-next').onclick=()=>{clusterSelection.page++;renderClusterPanel();};
    el('cluster-zoom').onclick=()=>{
      const rows=clusterRows();if(!map||!rows.length)return;
      if(map.getZoom()>=(map.getMaxZoom?.()||19)){
        const pin=markers.getLayers?.().find(pin=>clusterSelection.ids.has(pin.atlasLocation?.id));
        const parent=pin&&markers.getVisibleParent?.(pin);if(parent?.spiderfy){parent.spiderfy();return;}
      }
      map.fitBounds(rows.map(o=>[o.lat,o.lng]),{padding:[40,40],maxZoom:19});
    };
  }
  const all=clusterRows(),q=clusterSelection.query.trim().toLowerCase(),rows=all.filter(o=>`${o.company} ${o.address||''} ${o.city||''} ${o.industry||''}`.toLowerCase().includes(q));
  const pages=Math.max(1,Math.ceil(rows.length/50));clusterSelection.page=Math.max(0,Math.min(clusterSelection.page,pages-1));
  el('cluster-count').textContent=`${all.length.toLocaleString()} loaded locations${q?` · ${rows.length.toLocaleString()} search matches`:''}`;
  el('cluster-results').replaceChildren();
  rows.slice(clusterSelection.page*50,(clusterSelection.page+1)*50).forEach(o=>{
    const button=document.createElement('button');button.type='button';button.className='cluster-location';
    button.innerHTML=`<strong>${esc(o.company)}</strong><span>${esc(o.address||o.city||'Address not recorded')}</span><span class="tag">${esc(o.industry)}</span>`;
    button.onclick=()=>showDetail(o,false);el('cluster-results').append(button);
  });
  if(!rows.length){const message=document.createElement('p');message.className='empty';message.textContent=q?'No locations match this search.':'No locations in this group match your current filters. Choose another circle or change the filters.';el('cluster-results').append(message);}
  el('cluster-page').textContent=`${clusterSelection.page+1} / ${pages}`;el('cluster-prev').disabled=clusterSelection.page===0;el('cluster-next').disabled=clusterSelection.page===pages-1;
  el('cluster-zoom').disabled=!map||!all.length;el('cluster-zoom').textContent=map&&map.getZoom()>=(map.getMaxZoom?.()||19)?'Spread overlapping pins':'Zoom to locations';
}
function showDetail(o,fly=true){
  selected=o;panelMode='location';el('detail').hidden=false;el('detail').classList.toggle('cluster-panel',false);
  el('detail').innerHTML=`<button class="close" aria-label="Close location details">×</button><span class="eyebrow">${esc(o.kind.toUpperCase())} LOCATION</span><h3>${esc(o.company)}</h3><p>${esc(o.address||o.city||'Address not recorded')}</p><div class="tag">${esc(o.industry)}</div><div class="detail-label">LOCATION INFORMATION</div><p>Coordinates: ${Number(o.lat).toFixed(5)}, ${Number(o.lng).toFixed(5)}<br>${esc(o.coordinatePrecision)}<br>Source: ${esc(o.source||'OpenStreetMap')}<br>Data release: ${esc(o.release||'Unknown')}<br>Operating status: ${esc(o.operatingStatus||'Unknown')}</p><div class="detail-label">JOB OPENINGS</div><div id="location-jobs"></div><div class="sample">This dataset includes businesses and other places. Records may be incomplete or outdated; branches are not yet linked to parent companies.</div>${o.url&&/^https?:\/\//i.test(o.url)?`<a class="career-link" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">Visit business website ↗</a>`:''}<a class="source-link" href="${esc(o.sourceUrl)}" target="_blank" rel="noopener noreferrer">View data source ↗</a><button class="career-link" id="detail-save" style="width:100%;border:0;background:#edf2e7;color:#386747">${saved.has(o.id)?'Remove from saved':'Save location'}</button>`;
  const coverage=el('detail').querySelector('.sample');if(coverage)coverage.textContent='Coverage varies by company and source. Locations may be incomplete or outdated.';
  if(o.lastChecked){const metadata=document.createElement('p');metadata.className='source-metadata';const checked=new Date(o.lastChecked);metadata.textContent=`Last fetched: ${Number.isFinite(checked.getTime())?checked.toLocaleDateString():o.lastChecked}. Sources: ${(o.sources||[{source:o.source}]).map(s=>s.source).filter(Boolean).join(', ')}.`;el('detail').append(metadata);}
  if(o.matchedCompanyId&&o.companyId!==o.matchedCompanyId){const association=document.createElement('p');association.className='source-metadata';association.textContent='This location matches the company name. Its affiliation with the company is unverified.';el('detail').append(association);}
  if(clusterSelection){const back=document.createElement('button');back.type='button';back.className='cluster-back';back.textContent='Back to group list';back.onclick=()=>{selected=null;render();el('cluster-search').focus?.();};el('detail').append(back);}
  else if(companySelection){const back=document.createElement('button');back.type='button';back.className='cluster-back';back.textContent='Back to company locations';back.onclick=()=>{selected=null;panelMode=null;render();el('company-sort').focus?.();};el('detail').append(back);}
  window.atlasJobs?.mount(el('location-jobs'),{companyId:o.companyId,company:o.company,website:o.url||'',locationId:o.id});
  el('detail').querySelector('.close').onclick=closeDetail;el('detail-save').onclick=()=>bookmark(o);render();if(map&&fly)map.flyTo([o.lat,o.lng],Math.max(map.getZoom(),16),{duration:.6});
}
function closeDetail(){clearCompanySearch();selected=null;clusterSelection=null;panelMode=null;el('detail').hidden=true;render();}
async function loadArea(startBounds=null){
  if(savedView||!locationChosen||!interestsReady)return;
  if(activeController)activeController.abort();
  const version=++requestVersion;
  let bounds;
  if(Array.isArray(startBounds)) bounds=startBounds;
  else if(map){if(map.getZoom()<14){loading=false;el('load-area').disabled=false;el('load-area').textContent='Refresh this area';status(`${offices.length.toLocaleString()} loaded locations stay on the map as clusters. Click a circle to see its list. Zoom to neighborhood level (14+) to discover new places.`);render();return;}const b=map.getBounds();bounds=[Math.max(-85.0511287,b.getSouth()),Math.max(-180,b.getWest()),Math.min(85.0511287,b.getNorth()),Math.min(180,b.getEast())];}
  else {status('The map could not initialize. Reload the page to search another area.');return;}
  activeController=new AbortController();const controller=activeController;loading=true;el('load-area').disabled=true;el('load-area').textContent='Loading…';status('Loading businesses in this view from the worldwide dataset…');render();
  try{
    const bbox=bounds.join(',');
    const response=await fetch(`/api/world?bbox=${encodeURIComponent(bbox)}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(90000)])});
    const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not load this area.');if(version!==requestVersion)return;
    data.locations.forEach(o=>exploredLocations.set(o.id,o));offices=[...exploredLocations.values()];updateIndustries();
    status(`${data.total} locations in this view · Overture ${data.release}. Pan or zoom anywhere to load more. Coverage is not exhaustive.`);
  }catch(error){if(version===requestVersion&&error.name!=='AbortError')status(`${error.message} Please retry or zoom in further.`);}finally{if(version===requestVersion){loading=false;el('load-area').disabled=false;el('load-area').textContent='Refresh this area';render();}}
}
function updateIndustries(){const previous=el('industry').value;el('industry').innerHTML='<option value="">All categories</option>'+(interests.length?`<option value="interests">Your interests (${interests.length})</option>`:'')+businessCategories.options.map(([id,label])=>`<option value="${id}">${esc(label)}</option>`).join('');const valid=(previous==='interests'&&interests.length)||businessCategories.options.some(([id])=>id===previous);el('industry').value=valid?previous:'';}
function setView(value){clearCompanySearch();selected=null;clusterSelection=null;panelMode=null;el('detail').hidden=true;savedView=value;el('saved').classList.toggle('active',value);el('explore').classList.toggle('active',!value);updateIndustries();render();if(value){activeController?.abort();if(map&&saved.size)map.fitBounds([...saved.values()].map(o=>[o.lat,o.lng]),{padding:[40,40],maxZoom:16});}else loadArea();}
function persistPreference(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));unsavedPreferences.delete(key);}catch{unsavedPreferences.add(key);}
  el('preference-status').hidden=!unsavedPreferences.size;
  el('preference-status').textContent=unsavedPreferences.size?'Your preferences apply to this visit, but browser storage could not save them. You may be asked again next time.':'';
}
function persistInterests(){persistPreference('atlas-interest-preferences',{version:1,categories:interests,mode:categoryMode});}
function rememberLocation(center,label,region='custom',source='city'){
  const value={version:1,center:[...center],label:source==='device'?'Your shared location':label,region,source};
  if(!validPreferredLocation(value))return;
  preferredLocation=value;if(source!=='device')persistPreference('atlas-location-preferences',value);
}
function openInterests(){
  draftInterests=new Set(categoryMode&&categoryMode!=='interests'?[categoryMode]:interests);
  el('interest-title').textContent=interestsReady?'Choose your categories':'What would you like to discover?';
  el('interest-description').textContent='Choose one or more interests to keep your map focused. You can change them in the filters anytime.';
  el('interest-apply').textContent=interestsReady?'Apply filters':'Continue';el('interest-cancel').hidden=!interestsReady;
  el('interest-status').textContent='';el('interest-options').replaceChildren();
  businessCategories.options.forEach(([id,name])=>{
    const label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');input.type='checkbox';input.value=id;input.checked=draftInterests.has(id);text.textContent=name;
    input.onchange=()=>{input.checked?draftInterests.add(id):draftInterests.delete(id);el('interest-apply').disabled=!draftInterests.size;};label.append(input,text);el('interest-options').append(label);
  });
  el('interest-apply').disabled=!draftInterests.size;const dialog=el('interest-dialog');if(dialog.showModal)dialog.showModal();else{dialog.setAttribute('open','');dialog.open=true;}
  el('interest-options').querySelector('input')?.focus?.();
}
function closeInterests(){const dialog=el('interest-dialog');if(dialog.close)dialog.close();else{dialog.removeAttribute?.('open');dialog.open=false;}}
function applyInterests(showAll=false){
  if(!showAll&&!draftInterests.size){el('interest-status').textContent='Choose a category, or select Show all categories.';return;}
  const first=!interestsReady;interests=showAll?[]:[...draftInterests];categoryMode=showAll?'':'interests';interestsReady=true;
  closeInterests();updateIndustries();el('industry').value=categoryMode;render();persistInterests();
  if(first){if(locationChosen)loadArea();else continueOnboarding();}
}
el('edit-interests').onclick=openInterests;el('interest-apply').onclick=()=>applyInterests();el('interest-all').onclick=()=>applyInterests(true);el('interest-cancel').onclick=closeInterests;
el('interest-dialog').addEventListener('cancel',event=>{event.preventDefault();if(interestsReady)closeInterests();else el('interest-status').textContent='Choose a category, or select Show all categories.';});
el('load-area').onclick=loadArea;
el('region').onchange=()=>{if(!map)return;clearCompanySearch();++cityVersion;searchController?.abort();hidePlaceResults();selected=null;clusterSelection=null;panelMode=null;el('detail').hidden=true;el('city-search').value='';el('search').value='';clearTimeout(loadTimer);if(el('region').value==='world'){map.setView([25,5],2,{animate:false});loadArea();}else if(places[el('region').value]){const region=el('region').value;rememberLocation(places[region],placeLabels[region],region);map.setView(places[region],16,{animate:false});clearTimeout(loadTimer);loadArea();}};
['search','include-shops'].forEach(id=>el(id).addEventListener('input',render));
el('industry').addEventListener('input',()=>{categoryMode=el('industry').value;persistInterests();render();});
el('reset').onclick=()=>{if(companySelection)closeDetail();el('search').value='';el('industry').value='';categoryMode='';el('include-shops').checked=true;persistInterests();render();};el('saved').onclick=()=>setView(true);el('explore').onclick=()=>setView(false);
document.addEventListener('keydown',e=>{if(e.key==='/'&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)){e.preventDefault();el('city-search').focus();}if(e.key==='Escape'){++cityVersion;searchController?.abort();hidePlaceResults();closeDetail();}});
let cityTimer,cityVersion=0,searchController;
function hidePlaceResults(){el('city-results').hidden=true;el('city-search').setAttribute('aria-expanded','false');}
function cityLabel(city){return [city.name,city.region,city.country].filter(Boolean).join(', ');}
const queryFold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}.]+/gu,' ').trim().replace(/\s+/g,' ');
function goToCompany(value,options={}){
  if(!value||typeof value.id!=='string'||typeof value.company!=='string'||!Number.isFinite(value.lat)||!Number.isFinite(value.lng)||Math.abs(value.lat)>85||Math.abs(value.lng)>180){status('This company location cannot be displayed on the map.');return;}
  el('city-search').value=value.company;openCompanyPanel(value.company,{seedRows:[value],...options,companyId:value.companyId||null,exactName:true});
}
function goToPlace(city){
  if(!city||!Number.isFinite(city.lat)||!Number.isFinite(city.lng)||Math.abs(city.lat)>85||Math.abs(city.lng)>180)return;
  if(!map){status('Reload to initialize the map.');return;}
  clearTimeout(cityTimer);clearCompanySearch();++cityVersion;searchController?.abort();
  el('city-search').value=cityLabel(city);hidePlaceResults();el('search').value='';selected=null;clusterSelection=null;panelMode=null;el('detail').hidden=true;
  el('industry').value='';el('include-shops').checked=true;
  el('region').value='custom';rememberLocation([city.lat,city.lng],cityLabel(city));
  savedView=false;el('saved').classList.remove('active');el('explore').classList.add('active');
  clearTimeout(loadTimer);map.setView([city.lat,city.lng],city.zoom===16?16:14,{animate:false});clearTimeout(loadTimer);loadArea();
}
async function searchCompanies(value,navigate=false){
  const q=value.trim().slice(0,120),version=++cityVersion;
  searchController?.abort();
  if(q.length<2){el('city-results').replaceChildren();hidePlaceResults();return;}
  const controller=searchController=new AbortController();
  const message=value=>{const note=document.createElement('p');note.className='company-search-message';note.textContent=value;el('city-results').replaceChildren();el('city-results').append(note);el('city-results').hidden=false;el('city-search').setAttribute('aria-expanded','true');};
  let suggestions=[],rows=[],places=[],companiesDone=false,placesDone=false,errors=[];
  const renderSuggestions=()=>{
    if(version!==cityVersion)return;
    el('city-results').replaceChildren();el('city-results').hidden=false;el('city-search').setAttribute('aria-expanded','true');
    const heading=text=>{const node=document.createElement('p');node.className='search-result-heading';node.textContent=text;el('city-results').append(node);};
    if(suggestions.length&&places.length)heading('Companies');
    for(const row of suggestions){
      const button=document.createElement('button');button.type='button';button.className='company-suggestion';button.textContent=row.company;button.setAttribute('aria-label','Show locations for '+row.company);
      button.onclick=()=>goToCompany(row,{seedRows:rows.filter(value=>queryFold(value.company)===queryFold(row.company))});el('city-results').append(button);
    }
    if(places.length){heading('Places');for(const place of places){
      const button=document.createElement('button');button.type='button';button.className='place-suggestion';button.textContent=cityLabel(place);button.setAttribute('aria-label','Explore companies in '+cityLabel(place));button.onclick=()=>goToPlace(place);el('city-results').append(button);
    }}
    const note=document.createElement('p');note.className='company-search-message';
    if(!companiesDone||!placesDone)note.textContent='Searching companies and places…';
    else if(errors.length)note.textContent=errors.join(' ');
    else if(!suggestions.length&&!places.length)note.textContent=navigate?'No companies or places found. Try a city, country, or a more specific address.':'No companies found. Press Enter to search landmarks and addresses.';
    if(note.textContent)el('city-results').append(note);
  };
  message('Searching companies and places…');
  const request=async path=>{const response=await fetch(path+encodeURIComponent(q),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])});const data=await response.json();if(!response.ok)throw new Error(data.error||'Search is temporarily unavailable.');return data;};
  await Promise.allSettled([
  (async()=>{try{
    const data=await request('/api/company-suggestions?q=');if(version!==cityVersion)return;
    const matches=row=>validCompany(row)&&queryFold(q).split(' ').filter(Boolean).every(token=>queryFold(row.company).includes(token));
    rows=[...(data.companies||[]),...offices,...saved.values()].filter(matches);const names=new Map();
    for(const row of rows){const key=queryFold(row.company);if(!names.has(key))names.set(key,row);}
    const exact=[...names.values()].filter(row=>queryFold(row.company)===queryFold(q));
    const relevance=row=>queryFold(row.company).startsWith(queryFold(q))?1:0;
    suggestions=exact.length?exact:[...names.values()].sort((a,b)=>relevance(b)-relevance(a)||a.company.localeCompare(b.company)).slice(0,8);
  }catch(error){if(error.name!=='AbortError')errors.push('Company search is temporarily unavailable.');}finally{companiesDone=true;renderSuggestions();}})(),
  (async()=>{try{
    const data=await request(navigate?'/api/places?q=':'/api/cities?q=');if(version!==cityVersion)return;
    places=(data.places||data.cities||[]).filter(place=>typeof place.name==='string'&&Number.isFinite(place.lat)&&Number.isFinite(place.lng)&&Math.abs(place.lat)<=85&&Math.abs(place.lng)<=180);if(data.error)errors.push(data.error);
  }catch(error){if(error.name!=='AbortError')errors.push('Place search is temporarily unavailable.');}finally{placesDone=true;renderSuggestions();}})()
  ]);
  if(version!==cityVersion||!navigate)return;
  const exactCompany=suggestions.some(row=>queryFold(row.company)===queryFold(q));
  if(!exactCompany&&!errors.length&&places.length&&(places.length===1||queryFold(places[0].name)===queryFold(q)||queryFold(cityLabel(places[0]))===queryFold(q)))goToPlace(places[0]);
}
el('city-search').addEventListener('input',()=>{
  clearTimeout(cityTimer);++cityVersion;searchController?.abort();const q=el('city-search').value.trim();el('city-results').replaceChildren();hidePlaceResults();
  if(companySelection){closeDetail();el('search').value='';render();}
  if(q.length<2)return;
  cityTimer=setTimeout(()=>searchCompanies(q),180);
});
el('city-search').addEventListener('keydown',event=>{if(event.key==='ArrowDown'&&!el('city-results').hidden){event.preventDefault();el('city-results').querySelector('button')?.focus();}});
el('city-form').addEventListener('submit',event=>{event.preventDefault();clearTimeout(cityTimer);searchCompanies(el('city-search').value,true);});
function finishStartingLocation(center,label,isDefault=false,region=isDefault?'ny':'custom',remember=true,source='city'){
  if(locationChosen&&!locationDialogActive)return;
  if(!validPreferredLocation({version:1,center,label})){showManualLocation('Choose a valid location, or use New York.');return;}
  locationChosen=true;locationDialogActive=false;++geoAttempt;++startingPlaceVersion;clearTimeout(startingPlaceTimer);
  const dialog=el('location-dialog');if(typeof dialog.close==='function')dialog.close();else{dialog.removeAttribute?.('open');dialog.open=false;}
  clearCompanySearch();++cityVersion;searchController?.abort();hidePlaceResults();selected=null;clusterSelection=null;panelMode=null;el('detail').hidden=true;
  el('city-search').value='';el('search').value='';el('region').value=region;
  if(remember)rememberLocation(center,label,region,source);
  if(source!=='device'){deviceLocation=null;deviceLocationFresh=false;drawUserLocation();}
  if(map){map.setView(center,16,{animate:false});clearTimeout(loadTimer);loadArea();}
  else loadArea([Math.max(-85.0511287,center[0]-.004),Math.max(-180,center[1]-.005),Math.min(85.0511287,center[0]+.004),Math.min(180,center[1]+.005)]);
  el('city-search').focus?.();
}
function showManualLocation(message='Enter a city to choose where you start.'){
  ++geoAttempt;el('location-manual').hidden=false;el('location-status').textContent=message;
  el('use-location').disabled=false;el('use-location').textContent='Use my current location';el('starting-city').focus?.();
}
el('use-location').onclick=()=>{
  if(!navigator.geolocation){showManualLocation('Location access is unavailable. Enter a city, or skip to New York.');return;}
  const attempt=++geoAttempt;el('use-location').disabled=true;el('use-location').textContent='Finding your location…';el('location-status').textContent='Allow location access in your browser, or enter a city instead.';
  navigator.geolocation.getCurrentPosition(position=>{
    if(!locationDialogActive||attempt!==geoAttempt)return;
    const {latitude,longitude,accuracy}=position.coords;
    if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>85||Math.abs(longitude)>180){showManualLocation('This location cannot be displayed. Enter a city, or skip to New York.');return;}
    deviceLocation={version:1,center:[latitude,longitude],accuracy:Number.isFinite(accuracy)&&accuracy>=0?accuracy:null,capturedAt:Date.now()};deviceLocationFresh=true;
    drawUserLocation();
    finishStartingLocation([latitude,longitude],'Your current location',false,'custom',true,'device');
  },error=>{
    if(!locationDialogActive||attempt!==geoAttempt)return;
    showManualLocation(error.code===1?'Location access was declined. Enter a city, or skip to New York.':error.code===3?'Location lookup timed out. Enter a city, retry location access, or skip.':'We could not find your location. Enter a city, or skip to New York.');
  },{enableHighAccuracy:true,timeout:15000,maximumAge:0});
};
el('enter-location').onclick=()=>showManualLocation();
el('skip-location').onclick=()=>finishStartingLocation(places.ny,'New York, United States',true);
function cancelLocationChange(){
  if(!locationChosen){finishStartingLocation(places.ny,'New York, United States',true);return;}
  locationDialogActive=false;++geoAttempt;++startingPlaceVersion;clearTimeout(startingPlaceTimer);
  const dialog=el('location-dialog');if(dialog.close)dialog.close();else{dialog.removeAttribute?.('open');dialog.open=false;}
}
el('change-location').onclick=showStartingLocation;el('location-cancel').onclick=cancelLocationChange;
el('location-dialog').addEventListener('cancel',event=>{event.preventDefault();cancelLocationChange();});
async function findStartingPlace(q,navigate=false){
  const version=++startingPlaceVersion;if(q.length<2){el('location-status').textContent='Enter at least two characters of a city name.';return;}
  try{
    el('location-status').textContent='Searching for your city…';
    const response=await fetch(`/api/cities?q=${encodeURIComponent(q)}`);const data=await response.json();if(!locationDialogActive||version!==startingPlaceVersion)return;if(!response.ok)throw new Error(data.error);
    el('starting-results').replaceChildren();
    if(!data.cities.length){el('location-status').textContent='No matching city or town. Try a name with its region or country, or choose New York.';return;}
    if(navigate){const city=data.cities[0];finishStartingLocation([city.lat,city.lng],cityLabel(city));return;}
    el('location-status').textContent='Choose your city below, or press Enter to use the first match.';
    data.cities.forEach(city=>{const button=document.createElement('button');button.type='button';button.textContent=cityLabel(city);button.onclick=()=>finishStartingLocation([city.lat,city.lng],button.textContent);el('starting-results').append(button);});
  }catch(error){if(locationDialogActive&&version===startingPlaceVersion)el('location-status').textContent=error.message;}
}
el('starting-city').addEventListener('input',()=>{clearTimeout(startingPlaceTimer);++startingPlaceVersion;el('starting-results').replaceChildren();const q=el('starting-city').value.trim();if(q.length>=2)startingPlaceTimer=setTimeout(()=>findStartingPlace(q),180);});
el('starting-form').addEventListener('submit',event=>{event.preventDefault();clearTimeout(startingPlaceTimer);findStartingPlace(el('starting-city').value.trim(),true);});
function showStartingLocation(){
  locationDialogActive=true;++geoAttempt;++startingPlaceVersion;clearTimeout(startingPlaceTimer);
  el('location-title').textContent=locationChosen?'Change your location':'Where are you exploring today?';
  el('location-description').textContent='Share your current location to explore with your saved interests, enter a city, or skip to New York. We ask on every visit.';
  el('location-manual').hidden=true;el('starting-city').value='';el('starting-results').replaceChildren();
  el('use-location').disabled=false;el('use-location').textContent='Use my current location';
  el('location-status').textContent='Use your current location, enter a city, or choose New York.';
  el('location-cancel').hidden=!locationChosen;el('skip-location').textContent=locationChosen?'Use New York instead':'Skip and explore New York';
  const dialog=el('location-dialog');if(dialog.showModal)dialog.showModal();else{dialog.setAttribute('open','');dialog.open=true;}
  el('use-location').focus?.();
}
function continueOnboarding(){
  status('Choose your starting location, or skip to explore New York.');showStartingLocation();
}
updateIndustries();el('industry').value=categoryMode;render();
if(interestsReady)continueOnboarding();else{status('Choose your interests to personalize your map.');openInterests();}
