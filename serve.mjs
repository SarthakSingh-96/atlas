import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { locations, parseBounds, catalog } from './locations.mjs';
import { worldInfo, worldLocations, worldBounds } from './worldwide.mjs';
import { searchCities } from './cities.mjs';
import { searchPlaces } from './places.mjs';
import { hybridSearch } from './hybrid-search.mjs';
import { companyIndex, searchFold } from './company-search.mjs';
import { createJobsService } from './jobs-service.mjs';
import { createJobsHandler } from './jobs-api.mjs';
const jobsService=createJobsService({getLocations:async context=>{const result=await companyIndex.search(context.company,{companyId:context.companyId,limit:100});return result.total<=100?result.companies:[];}});jobsService.start();
const jobsHandler=createJobsHandler({companyIndex,getService:()=>jobsService});
const root = resolve('dist');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript'};
http.createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const controller=new AbortController();res.on('close',()=>{if(!res.writableFinished)controller.abort();});
    if(await jobsHandler(req,res,url))return;
    if(pathname==='/api/company-suggestions'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      const query=(url.searchParams.get('q')||'').trim().slice(0,120);
      try{const result=await companyIndex.search(query,{signal:controller.signal,groupNames:true,namesOnly:true,limit:12});
        const exact=result.companies.filter(row=>searchFold(row.company)===searchFold(query));
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({...result,companies:exact.length?exact:result.companies,total:exact.length||result.total}));
      }catch{res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Company search is temporarily unavailable. Please try again.'}));}return;
    }
    if(pathname==='/api/companies'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      const lat=Number(url.searchParams.get('lat')),lng=Number(url.searchParams.get('lng'));
      const center=url.searchParams.has('lat')&&url.searchParams.has('lng')&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=85&&Math.abs(lng)<=180?[lat,lng]:null;
      const page=Number(url.searchParams.get('page')||0),limit=Number(url.searchParams.get('limit')||50),radius=url.searchParams.get('radiusKm'),radiusKm=radius===null||radius===''?null:Number(radius),sort=url.searchParams.get('sort')||'nearest';
      if(!Number.isInteger(page)||page<0||page>100000||!Number.isInteger(limit)||limit<1||limit>100||!['nearest','name'].includes(sort)||(radiusKm!==null&&(!center||!Number.isFinite(radiusKm)||radiusKm<=0))){res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Choose valid company filters and pagination.'}));return;}
      try{const result=await companyIndex.search((url.searchParams.get('q')||'').slice(0,120),{signal:controller.signal,companyId:(url.searchParams.get('companyId')||'').slice(0,120),center,radiusKm,limit,offset:page*limit,sort,locationQuery:(url.searchParams.get('location')||'').slice(0,120),industry:(url.searchParams.get('industry')||'').slice(0,120),websiteOnly:url.searchParams.get('website')==='1',exactName:url.searchParams.get('exact')==='1'});
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({...result,page,limit}));}
      catch{res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Company search is temporarily unavailable.'}));}return;
    }
    if(pathname==='/api/data-status'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(await companyIndex.stats()));return;
    }
    if(pathname==='/api/search'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      const mode=url.searchParams.get('mode')||'all',lat=Number(url.searchParams.get('lat')),lng=Number(url.searchParams.get('lng'));
      if(!['all','places','companies','categories'].includes(mode)){res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Choose a valid search mode.'}));return;}
      const center=url.searchParams.has('lat')&&url.searchParams.has('lng')&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=85&&Math.abs(lng)<=180?[lat,lng]:null;
      try{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(await hybridSearch(url.searchParams.get('q')||'',{mode,center})));}
      catch{res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Search is temporarily unavailable. You can still use map filters.'}));}
      return;
    }
    if(pathname==='/api/places'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(await searchPlaces(url.searchParams.get('q')||'')));
      return;
    }
    if(pathname==='/api/cities'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      try{res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(await searchCities(url.searchParams.get('q')||'')));}
      catch{res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({error:'City search is unavailable. You can still pan and zoom anywhere on the map.'}));}
      return;
    }
    if(pathname==='/api/world' || pathname==='/api/world/info'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      try{
        const result=pathname.endsWith('/info')?await worldInfo():await worldLocations(worldBounds(url.searchParams.get('bbox')));
        if(result.locations){await companyIndex.add(result.locations);result.locations=await companyIndex.inBounds(result.bounds);result.total=result.locations.length;result.source='Overture Maps and imported company locations';}
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(result));
      }catch(error){res.writeHead(/Choose|Zoom/.test(error.message)?400:503,{'Content-Type':'application/json'}).end(JSON.stringify({error:error.message||'Worldwide data is temporarily unavailable.'}));}
      return;
    }
    if (pathname === '/api/catalog') {
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(await catalog()));
      return;
    }
    if (pathname === '/api/locations') {
      if (req.method !== 'GET') { res.writeHead(405).end(); return; }
      try {
        const bounds = parseBounds(url.searchParams.get('bbox'));
        const result = await locations(bounds, url.searchParams.get('shops') === '1');
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(error.status || (/Choose|Zoom/.test(error.message) ? 400 : 503),{'Content-Type':'application/json'}).end(JSON.stringify({error: error.message || 'Could not load locations. Please retry.'}));
      }
      return;
    }
    const file = resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if (!file.startsWith(root+sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-cache'}).end(data);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(Number(process.env.ATLAS_PORT||3000),'127.0.0.1',function(){console.log(`Atlas: http://127.0.0.1:${this.address().port}`);});
