import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise the vendored plugin's actual spatial hierarchy without rendering a map.
const element=()=>({style:{},getContext(){return null;},setAttribute(){},appendChild(){},removeChild(){}});
const document={documentElement:element(),createElement:element,createElementNS:element,addEventListener(){}};
const navigator={userAgent:'node',platform:'Win32'};
const window={document,navigator,screen:{},addEventListener(){},removeEventListener(){}};
const context={window,document,navigator,setTimeout,clearTimeout,console};
runInNewContext(await readFile('dist/vendor/leaflet.js','utf8'),context);
context.L=window.L;
runInNewContext(await readFile('dist/vendor/leaflet.markercluster.js','utf8'),context);
const L=context.L;
function hierarchy(points){
  const group=L.markerClusterGroup({maxClusterRadius:z=>z<8?100:z<14?80:55,animate:false});
  group._map={getMaxZoom:()=>19,getMinZoom:()=>2,project:(point,zoom)=>L.CRS.EPSG3857.latLngToPoint(point,zoom)};
  group._generateInitialClusters();
  const markers=points.map(point=>L.marker(point));markers.forEach(marker=>group._addLayer(marker,19));
  const atZoom=zoom=>new Set(markers.map(marker=>{let node=marker;while(node.__parent&&node.__parent._zoom>=zoom)node=node.__parent;return node;}));
  return {group,markers,atZoom};
}
test('the real cluster plugin merges small clusters into larger clusters and splits them again',()=>{
  const h=hierarchy([[40.748,-73.985],[40.7481,-73.9851],[40.758,-73.985],[40.7581,-73.9851]]);
  assert.equal(h.atZoom(19).size,4);assert.equal(h.atZoom(16).size,2);assert.equal(h.atZoom(10).size,1);
  assert.equal([...h.atZoom(10)][0].getChildCount(),4);assert.equal(h.atZoom(16).size,2);assert.equal(h.atZoom(19).size,4);
});
test('the plugin supports zooming to children and spreading coincident points',()=>{
  const h=hierarchy([[40.748,-73.985],[40.748,-73.985]]);const cluster=[...h.atZoom(19)][0];
  let spiderfied=0;cluster.spiderfy=()=>spiderfied++;h.group._zoomOrSpiderfy({layer:cluster});assert.equal(spiderfied,1);
  const other=hierarchy([[40.748,-73.985],[40.758,-73.985]]);const broad=[...other.atZoom(10)][0];
  let expanded=0;broad.zoomToBounds=()=>expanded++;other.group._zoomOrSpiderfy({layer:broad});assert.equal(expanded,1);
});
