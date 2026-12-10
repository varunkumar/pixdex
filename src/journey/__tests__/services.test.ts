import { describe, expect, it, vi } from 'vitest';
import { fetchRoute, parseLatLon, pickStyle, retryApproxRoutes, ROUTE_RETRY_AFTER, routeAll, searchPlace } from '../services';
import { nightStyle, plainStyle } from '../style';
import type { JourneyData, LngLat } from '../types';

type Fetch = typeof fetch;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
/** A fake fetch: each handler gets the URL and returns a Response or throws. */
const fake = (handler: (url: string) => Response) => vi.fn(async (input: RequestInfo | URL) => handler(String(input))) as unknown as Fetch & ReturnType<typeof vi.fn>;
const down = () => {
  throw new TypeError('network down');
};
const noWait = async () => {};
const A: LngLat = [-74, 40.7];
const B: LngLat = [-73.9, 40.8];

describe('pickStyle', () => {
  const style = { version: 8, sources: {}, layers: [{ id: 'water', type: 'fill', source: 's', paint: {} }] };

  it('first provider ok', async () => {
    const f = fake((url) => (url.includes('openfreemap') ? json(style) : down()));
    const got = await pickStyle('light', f);
    expect(got.provider).toBe('openfreemap');
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toBe('https://tiles.openfreemap.org/styles/liberty');
  });

  it('dark openfreemap gets the night colours', async () => {
    const got = await pickStyle('dark', fake(() => json(structuredClone(style))));
    expect(got.style).toMatchObject({ layers: [{ id: 'water', paint: { 'fill-color': '#0d3556' } }] });
  });

  it('falls back to versatiles', async () => {
    const got = await pickStyle('dark', fake((url) => (url.includes('versatiles') ? json(style) : down())));
    expect(got.provider).toBe('versatiles');
  });

  it('all down gives plain', async () => {
    const got = await pickStyle('light', fake(() => new Response('no', { status: 503 })));
    expect(got).toEqual({ provider: 'plain', style: plainStyle('light') });
  });
});

describe('fetchRoute', () => {
  const osrm = { routes: [{ distance: 12_345, geometry: { coordinates: Array.from({ length: 300 }, (_, i) => [-74 + i * 0.0003, 40.7 + i * 0.0003 + (i % 2) * 1e-6]) } }] };

  it('route success is smoothed and not approx', async () => {
    const f = fake(() => json(osrm));
    const got = await fetchRoute(A, B, 'walk', f, noWait);
    expect(String(f.mock.calls[0][0])).toBe('https://routing.openstreetmap.de/routed-foot/route/v1/driving/-74,40.7;-73.9,40.8?overview=full&geometries=geojson');
    expect(got.approx).toBe(false);
    expect(got.km).toBeCloseTo(12.3, 1);
    expect(got.line.length).toBeLessThan(300);
    expect(got.line[0]).toEqual(A);
    expect(got.line[got.line.length - 1]).toEqual(B);
  });

  it('route failure after retries gives approx line and straight km', async () => {
    const wait = vi.fn(async () => {});
    const f = fake(down);
    const got = await fetchRoute(A, B, 'car', f, wait);
    expect(f).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[1000], [3000]]);
    expect(got.approx).toBe(true);
    expect(got.km).toBeCloseTo(14, 0);
    expect(got.line.length).toBeGreaterThan(2);
  });

  it('a retry that works is not approx', async () => {
    let n = 0;
    const got = await fetchRoute(A, B, 'car', fake(() => (++n < 2 ? down() : json(osrm))), noWait);
    expect(got.approx).toBe(false);
  });
});

describe('routeAll', () => {
  const stop = (id: string, c: LngLat) => ({ id, kind: 'manual' as const, name: id, lat: c[1], lon: c[0], album: null, picks: [], seconds: null });
  const data = (): JourneyData => ({
    version: 1,
    stops: [stop('a', A), stop('b', B), stop('c', [2.35, 48.85]), stop('d', [2.36, 48.86])],
    legs: [
      { mode: 'car', seconds: null, km: 14, approx: false, line: [] },
      { mode: 'flight', seconds: null, km: 5800, approx: false, line: [] },
      { mode: 'car', seconds: null, km: 1, approx: false, line: [A, B] },
    ],
    look: { theme: 'light', car: 'sedan', colors: { car: '#d7262e', plane: '#1f5fd6', walk: '#1f9d55' } },
    pace: 1,
  });

  it('flight leg makes no fetch and a leg with a line is kept', async () => {
    const f = fake(() => json({ routes: [{ distance: 15_000, geometry: { coordinates: [A, B] } }] }));
    const onLeg = vi.fn();
    const got = await routeAll(data(), onLeg, f, noWait);
    expect(f).toHaveBeenCalledTimes(1);
    expect(onLeg.mock.calls.map((c) => c[0])).toEqual([0, 1]);
    expect(got.legs[1].line.length).toBe(97);
    expect(got.legs[1].approx).toBe(false);
    expect(got.legs[2].line).toEqual([A, B]);
  });

  it('train leg makes no fetch and gets the soft curve, not marked approximate', async () => {
    const f = fake(down);
    const d = data();
    d.legs = [{ mode: 'train', seconds: null, km: 0, approx: false, line: [] }, d.legs[2], d.legs[2]];
    const got = await routeAll(d, vi.fn(), f, noWait);
    expect(f).not.toHaveBeenCalled();
    expect(got.legs[0].line.length).toBe(41);
    expect(got.legs[0]).toMatchObject({ approx: false, km: 13.9 });
  });
});

describe('retryApproxRoutes', () => {
  const stop = (id: string, c: LngLat) => ({ id, kind: 'manual' as const, name: id, lat: c[1], lon: c[0], album: null, picks: [], seconds: null });
  const data = (): JourneyData => ({
    version: 1,
    stops: [stop('a', A), stop('b', B), stop('c', [2.35, 48.85])],
    legs: [
      { mode: 'car', seconds: null, km: 14, approx: true, line: [A, B] },
      { mode: 'car', seconds: null, km: 1, approx: false, line: [A, B] },
    ],
    look: { theme: 'light', car: 'sedan', colors: { car: '#d7262e', plane: '#1f5fd6', walk: '#1f9d55' } },
    pace: 1,
  });

  it('asks again only for the approximate legs, with one try each, and keeps a road route', async () => {
    const f = fake(() => json({ routes: [{ distance: 15_000, geometry: { coordinates: [A, B] } }] }));
    const onLeg = vi.fn();
    await retryApproxRoutes(data(), onLeg, f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(onLeg).toHaveBeenCalledTimes(1);
    expect(onLeg.mock.calls[0][0]).toBe(0);
    expect(onLeg.mock.calls[0][1]).toMatchObject({ approx: false, km: 15 });
  });

  it('never asks for a train leg', async () => {
    const f = fake(down);
    const d = data();
    d.legs[0] = { ...d.legs[0], mode: 'train' };
    await retryApproxRoutes(d, vi.fn(), f);
    expect(f).not.toHaveBeenCalled();
  });

  it('keeps the approximate line when the server is still down', async () => {
    const f = fake(down);
    const onLeg = vi.fn();
    await retryApproxRoutes(data(), onLeg, f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(onLeg).not.toHaveBeenCalled();
  });

  it('waits longer after each retry', () => {
    expect(ROUTE_RETRY_AFTER).toEqual([30_000, 120_000, 600_000]);
  });
});

describe('searchPlace', () => {
  it('empty search makes no fetch', async () => {
    const f = fake(down);
    expect(await searchPlace('  ', f)).toEqual({ status: 'ok', results: [] });
    expect(f).not.toHaveBeenCalled();
  });

  it('returns named places', async () => {
    const f = fake(() =>
      json({ features: [{ geometry: { coordinates: [-73.9855, 40.758] }, properties: { name: 'Times Square', city: 'New York', country: 'United States' } }] })
    );
    expect(await searchPlace('times square', f)).toEqual({
      status: 'ok',
      results: [{ name: 'Times Square, New York, United States', lat: 40.758, lon: -73.9855 }],
    });
    expect(String(f.mock.calls[0][0])).toBe('https://photon.komoot.io/api/?q=times%20square&limit=5&lang=en');
  });

  it('search down gives status down', async () => {
    expect(await searchPlace('x', fake(down))).toEqual({ status: 'down', results: [] });
  });
});

describe('parseLatLon', () => {
  it('parseLatLon "40.7, -73.9"', () => {
    expect(parseLatLon('40.7, -73.9')).toEqual({ name: '40.7000, -73.9000', lat: 40.7, lon: -73.9 });
  });
  it('rejects "91, 0"', () => {
    expect(parseLatLon('91, 0')).toBeNull();
    expect(parseLatLon('Paris')).toBeNull();
  });
});

describe('styles', () => {
  it('night recolours place labels and plain needs no network', () => {
    const s = nightStyle({ version: 8, sources: {}, layers: [{ id: 'place_city', type: 'symbol', source: 's' }] } as never);
    expect(s.layers[0]).toMatchObject({ paint: { 'text-color': '#dde1e8' } });
    expect(plainStyle('dark')).toEqual({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#1d2129' } }] });
  });
});
