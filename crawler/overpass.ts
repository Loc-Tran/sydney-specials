import { readFile } from 'node:fs/promises';
import type { Venue } from '../shared/types';
import { BBOX, DAY_MS, SKIP_HOSTS, USER_AGENT } from './config';
import { writeJson } from './util';

const CACHE = 'data/venues.json';
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

export function normaliseWebsite(raw: string | undefined): string | undefined {
  if (!raw) return;
  let s = raw.split(/[;\s]+/)[0].trim();
  if (!s) return;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!['http:', 'https:'].includes(u.protocol)) return;
    const host = u.hostname.replace(/^www\./, '');
    if (SKIP_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return;
    return u.toString();
  } catch {
    return;
  }
}

async function fetchFromOverpass(): Promise<Venue[]> {
  const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
  const sel = `["amenity"~"^(restaurant|cafe|fast_food|pub|bar)$"]`;
  const query = `[out:json][timeout:180];(nwr${sel}["website"](${b});nwr${sel}["contact:website"](${b}););out center tags;`;
  let lastErr: unknown;
  for (const ep of ENDPOINTS) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'user-agent': USER_AGENT, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(240_000),
      });
      if (!res.ok) throw new Error(`Overpass ${ep} -> ${res.status}`);
      const json = (await res.json()) as { elements: any[] };
      const venues: Venue[] = [];
      for (const el of json.elements) {
        const t = el.tags ?? {};
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        const website = normaliseWebsite(t.website ?? t['contact:website']);
        if (!t.name || lat == null || lon == null || !website) continue;
        const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
        venues.push({
          id: `${el.type}/${el.id}`,
          name: t.name,
          lat,
          lon,
          website,
          type: t.amenity,
          cuisine: t.cuisine?.replace(/_/g, ' ').replace(/;/g, ', '),
          suburb: t['addr:suburb'] ?? t['addr:city'],
          address: street || undefined,
        });
      }
      return venues;
    } catch (e) {
      lastErr = e;
      console.warn(String(e));
    }
  }
  throw lastErr;
}

export async function loadVenues(): Promise<Venue[]> {
  let cached: { fetchedAt: string; venues: Venue[] } | null = null;
  try {
    cached = JSON.parse(await readFile(CACHE, 'utf8'));
  } catch {}
  const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < 7 * DAY_MS;
  if (cached && fresh && !process.env.REFRESH_VENUES) return cached.venues;
  try {
    const venues = await fetchFromOverpass();
    await writeJson(CACHE, { fetchedAt: new Date().toISOString(), venues });
    console.log(`Fetched ${venues.length} venues from OpenStreetMap`);
    return venues;
  } catch (e) {
    if (cached) {
      console.warn('Overpass failed, using cached venue list');
      return cached.venues;
    }
    throw e;
  }
}
