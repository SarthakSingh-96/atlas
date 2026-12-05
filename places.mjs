import { searchCities } from './cities.mjs';

export function normalizePlaces(collection) {
  const seen = new Set();
  return (collection?.features || []).flatMap(feature => {
    const p = feature.properties || {}, coordinates = feature.geometry?.coordinates;
    if (feature.geometry?.type !== 'Point' || !Array.isArray(coordinates)) return [];
    const [lng, lat] = coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) return [];
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
    if (!name) return [];
    const id = `osm-${p.osm_type}-${p.osm_id}`;
    if (seen.has(id)) return [];
    seen.add(id);
    const locality = [p.city, p.district, p.state].filter(value => value && value !== name);
    return [{id, name, region:[...new Set(locality)].join(', '), country:p.country || '',
      lat, lng, zoom:['city','town','village','suburb','country','state'].includes(p.osm_value) ? 14 : 16,
      source:'OpenStreetMap / Photon'}];
  }).slice(0,8);
}

export function createPlaceSearch({fetcher = fetch, citySearch = searchCities} = {}) {
  const cache = new Map();
  let queue = Promise.resolve(), lastRequest = 0;
  return async value => {
    const query = String(value || '').trim().slice(0,120);
    if (query.length < 2) return {places:[]};
    const key = query.toLowerCase(), cached = cache.get(key);
    if (cached && Date.now() - cached.at < 86400000) return cached.promise;
    const promise = (async () => {
      const cities = await citySearch(query).catch(() => ({cities:[]}));
      if (cities.cities.length) return {places:cities.cities,source:'GeoNames cities500'};
      try {
        const job = queue.catch(() => {}).then(async () => {
          const delay = 1000 - (Date.now() - lastRequest);
          if (delay > 0) await new Promise(resolve => setTimeout(resolve,delay));
          lastRequest = Date.now();
          const url = new URL('https://photon.komoot.io/api/');
          url.search = new URLSearchParams({q:query,limit:'8',lang:'en'}).toString();
          const response = await fetcher(url,{signal:AbortSignal.timeout(12000)});
          if (!response.ok) throw new Error('Place lookup unavailable');
          return normalizePlaces(await response.json());
        });
        queue = job;
        return {places:await job,source:'GeoNames and OpenStreetMap / Photon'};
      } catch {
        cache.delete(key);
        return {places:cities.cities,error:'Landmark and address lookup is temporarily unavailable. City search is still available.'};
      }
    })();
    cache.set(key,{at:Date.now(),promise});
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return promise;
  };
}

export const searchPlaces = createPlaceSearch();
