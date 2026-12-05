import { mkdir, readFile, writeFile, rename, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const cacheDir = resolve('data/areas');
const DAY = 86400000;
const memory = new Map();
let active = false;
let lastRequest = 0;
export function mergeLocations(groups) {
  const records = new Map();
  for (const group of groups) for (const row of group || []) {
    if (!row?.id || !Number.isFinite(row.lat) || !Number.isFinite(row.lng)) continue;
    const previous = records.get(row.id);
    if (!previous || String(row.retrievedAt || '') >= String(previous.retrievedAt || '')) records.set(row.id, row);
  }
  return [...records.values()];
}
export async function catalog() {
  await mkdir(cacheDir, {recursive:true});
  const areas = [];
  for (const name of await readdir(cacheDir)) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    try {const area=JSON.parse(await readFile(resolve(cacheDir,name),'utf8'));if(Array.isArray(area.locations))areas.push(area);} catch {}
  }
  const rows=mergeLocations(areas.map(area=>area.locations));
  return {locations:rows.slice(0,50000),areas:areas.map(({bounds,retrievedAt,truncated})=>({bounds,retrievedAt,truncated})),total:rows.length,truncated:rows.length>50000,source:'Locally imported OpenStreetMap locations'};
}
export function parseBounds(value) {
  const b = (value || '').split(',').map(Number);
  if (b.length !== 4 || b.some(n => !Number.isFinite(n)) || b[0] < -85 || b[2] > 85 || b[1] < -180 || b[3] > 180 || b[0] >= b[2] || b[1] >= b[3]) throw new Error('Choose a valid map area.');
  if (b[2] - b[0] > 0.15 || b[3] - b[1] > 0.22) throw new Error('Zoom in to a neighborhood or small city area before searching.');
  return b.map(n => Number(n.toFixed(4)));
}
export function normalize(element, retrievedAt) {
  const t = element.tags || {};
  const lat = element.lat ?? element.center?.lat;
  const lng = element.lon ?? element.center?.lon;
  if (!t.name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let website = t.website || t['contact:website'] || '';
  if (website && !/^[a-z]+:/i.test(website)) website = 'https://' + website;
  try { if (!['https:', 'http:'].includes(new URL(website).protocol)) website = ''; } catch { website = ''; }
  const kind = t.office ? 'Office' : 'Business';
  return {
    id: `osm-${element.type}-${element.id}`, company: t.name,
    lat, lng, city: t['addr:city'] || '', country: t['addr:country'] || '',
    address: [t['addr:housenumber'], t['addr:street'], t['addr:city'], t['addr:postcode']].filter(Boolean).join(' '),
    industry: (t.office || t.shop || 'business').replaceAll('_', ' '), kind,
    url: website, sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    coordinatePrecision: element.center ? 'Mapped feature center' : 'Mapped point',
    retrievedAt, jobs: null
  };
}
export async function locations(bounds, includeShops = false) {
  const key = createHash('sha256').update(JSON.stringify([bounds, includeShops])).digest('hex');
  await mkdir(cacheDir, {recursive: true});
  const path = resolve(cacheDir, key + '.json');
  let previous = memory.get(key);
  if (!previous) { try { previous = JSON.parse(await readFile(path, 'utf8')); } catch {} }
  if (previous && Date.now() - Date.parse(previous.retrievedAt) < 7 * DAY) return {...previous, cached: true};
  if (active || Date.now() - lastRequest < 5000) {
    if (previous) return {...previous, cached: true, stale: true};
    const error = new Error('Please wait a few seconds before searching another area.'); error.status = 429; throw error;
  }
  active = true; lastRequest = Date.now();
  try {
    const box = bounds.join(',');
    const query = `[out:json][timeout:25];(nwr["office"]["name"](${box});${includeShops ? `nwr["shop"]["name"](${box});` : ''});out center tags 2001;`;
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST', headers: {'Content-Type':'application/x-www-form-urlencoded', 'User-Agent':'AtlasLocalExplorer/0.1 (local company discovery prototype)'},
      body: new URLSearchParams({data: query}), signal: AbortSignal.timeout(40000)
    });
    if (!response.ok) throw new Error(`The public location service is busy (${response.status}). Please retry later.`);
    const json = await response.json();
    if (json.remark) throw new Error('The location service could not complete this area. Zoom in and retry.');
    const retrievedAt = new Date().toISOString();
    const rows = (json.elements || []).map(e => normalize(e, retrievedAt)).filter(Boolean);
    const result = {locations: rows.slice(0,2000), bounds, retrievedAt, truncated: rows.length > 2000, source:'OpenStreetMap via Overpass', cached: false};
    await writeFile(path + '.tmp', JSON.stringify(result)); await rename(path + '.tmp', path);
    memory.set(key,result);
    return result;
  } catch (error) {
    if (previous) return {...previous, cached:true, stale:true};
    throw error;
  } finally { active = false; }
}
