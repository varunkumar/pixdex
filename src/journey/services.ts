import { approxLine, flightLine, km, smoothRoute } from './geo';
import { nightStyle, plainStyle, PROVIDERS, type Theme } from './style';
import type { AlbumPlace, JourneyData, JourneyLeg, LngLat } from './types';
import type { StyleSpecification } from 'maplibre-gl';

type Fetch = typeof fetch;
type Wait = (ms: number) => Promise<void>;
const sleep: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One outside call with a timeout. A status other than 2xx is a failure. */
async function getJson<T>(url: string, ms: number, fetchFn: Fetch): Promise<T> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export type StyleProvider = 'openfreemap' | 'versatiles' | 'plain';

/** Probes each map style (4 s each). The first that answers wins; if none does, the plain style. */
export async function pickStyle(theme: Theme, fetchFn: Fetch = fetch): Promise<{ provider: StyleProvider; style: StyleSpecification }> {
  for (const p of PROVIDERS) {
    try {
      const style = await getJson<StyleSpecification>(p[theme], 4000, fetchFn);
      return { provider: p.id, style: theme === 'dark' && p.id === 'openfreemap' ? nightStyle(style) : style };
    } catch {
      // Try the next one.
    }
  }
  return { provider: 'plain', style: plainStyle(theme) };
}

const ROUTE_TIMEOUT = 10_000;
const RETRY_WAITS = [1000, 3000];

interface Osrm {
  routes: { distance: number; geometry: { coordinates: LngLat[] } }[];
}

/**
 * A road or foot route from the OSRM server of openstreetmap.de: a 10 s timeout and 2 retries (after 1 s and 3 s).
 * The line is smoothed. If all tries fail: the soft fallback curve and the straight distance, with `approx: true`.
 */
export async function fetchRoute(
  a: LngLat,
  b: LngLat,
  mode: 'walk' | 'car',
  fetchFn: Fetch = fetch,
  wait: Wait = sleep,
  retries = RETRY_WAITS.length
): Promise<{ line: LngLat[]; km: number; approx: boolean }> {
  const profile = mode === 'walk' ? 'routed-foot' : 'routed-car';
  const url = `https://routing.openstreetmap.de/${profile}/route/v1/driving/${a[0]},${a[1]};${b[0]},${b[1]}?overview=full&geometries=geojson`;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await wait(RETRY_WAITS[attempt - 1]);
    try {
      const route = (await getJson<Osrm>(url, ROUTE_TIMEOUT, fetchFn)).routes[0];
      const distance = route.distance / 1000;
      return { line: smoothRoute([a, ...route.geometry.coordinates, b], distance), km: Math.round(distance * 10) / 10, approx: false };
    } catch {
      // Retry, then fall back.
    }
  }
  return { line: approxLine(a, b), km: Math.round(km(a, b) * 10) / 10, approx: true };
}

const at = (s: { lat: number | null; lon: number | null }): LngLat | null => (s.lat === null || s.lon === null ? null : [s.lon, s.lat]);

/**
 * Fills each leg that has no line, one at a time (the road server limits bursts). A flight or a train needs no call:
 * no public server routes trains, so a train takes the soft curve, not marked as approximate. A leg with a
 * stop that has no position stays empty. `onLeg` gets each new leg as it comes.
 */
export async function routeAll(
  data: JourneyData,
  onLeg: (index: number, leg: JourneyLeg) => void,
  fetchFn: Fetch = fetch,
  wait: Wait = sleep
): Promise<JourneyData> {
  const legs = [...data.legs];
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const a = at(data.stops[i]);
    const b = at(data.stops[i + 1]);
    if (leg.line.length || !a || !b) continue;
    const next: JourneyLeg =
      leg.mode === 'flight'
        ? { ...leg, line: flightLine(a, b), km: Math.round(km(a, b) * 10) / 10, approx: false }
        : leg.mode === 'train'
          ? { ...leg, line: approxLine(a, b), km: Math.round(km(a, b) * 10) / 10, approx: false }
          : { ...leg, ...(await fetchRoute(a, b, leg.mode, fetchFn, wait)) };
    legs[i] = next;
    onLeg(i, next);
  }
  return { ...data, legs };
}

/** The waits before each background retry of the approximate routes. After the last, the line stays approximate. */
export const ROUTE_RETRY_AFTER = [30_000, 120_000, 600_000];

/**
 * A background retry: one try for each approximate leg, one at a time. `onLeg` gets only a road route, so the
 * approximate line stays on the map while the server is down.
 */
export async function retryApproxRoutes(data: JourneyData, onLeg: (index: number, leg: JourneyLeg) => void, fetchFn: Fetch = fetch): Promise<void> {
  for (let i = 0; i < data.legs.length; i++) {
    const leg = data.legs[i];
    const a = at(data.stops[i]);
    const b = at(data.stops[i + 1]);
    if (!leg.approx || leg.mode === 'flight' || leg.mode === 'train' || !a || !b) continue;
    const got = await fetchRoute(a, b, leg.mode, fetchFn, sleep, 0);
    if (!got.approx) onLeg(i, { ...leg, ...got });
  }
}

interface Photon {
  features: { geometry: { coordinates: LngLat }; properties: { name?: string; city?: string; state?: string; country?: string } }[];
}

/** Place search on Photon (6 s timeout). An empty query makes no call. A failure gives `status: 'down'`. */
export async function searchPlace(q: string, fetchFn: Fetch = fetch): Promise<{ status: 'ok' | 'down'; results: AlbumPlace[] }> {
  const query = q.trim();
  if (!query) return { status: 'ok', results: [] };
  try {
    const body = await getJson<Photon>(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5&lang=en`, 6000, fetchFn);
    const results = body.features.map((f) => {
      const p = f.properties;
      const parts = [p.name, p.city, p.state, p.country].filter((x): x is string => !!x);
      const name = parts.filter((x, i) => parts.indexOf(x) === i).join(', ') || query;
      return { name: name.slice(0, 120), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    });
    return { status: 'ok', results };
  } catch {
    return { status: 'down', results: [] };
  }
}

/** "lat, lon" text as a place (the fallback when search is down), or null. */
export function parseLatLon(text: string): AlbumPlace | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon };
}
