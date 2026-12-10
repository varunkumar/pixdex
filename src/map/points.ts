import type { Feature, FeatureCollection, Point } from 'geojson';

/** One GPS photo on the map. Lists of points keep the Worker's order: best combined score first. */
export type MapPoint = { id: string; lat: number; lon: number };
/** The map view bounds in degrees. `west` can be greater than `east` (a view across 180), or outside -180..180. */
export type Bounds = { west: number; south: number; east: number; north: number };
/** The map camera, as kept in the `at=` URL param. */
export type MapView = { lat: number; lon: number; zoom: number };

/** From this zoom the map shows count pins in place of the heatmap. */
export const PIN_ZOOM = 10;
/** Photo ids in one grid page; the Worker's /map/photos takes at most this many. */
export const MAP_PAGE = 60;
/** The Worker's point cap: above it, the answer keeps the best-scored points and sets `truncated`. */
export const MAP_POINT_CAP = 50000;

export const toPoints = (raw: [string, number, number][]): MapPoint[] => raw.map(([id, lat, lon]) => ({ id, lat, lon }));

/** The ids of the points inside the bounds, in input order. Handles views across the 180th meridian. */
export function idsInBounds(points: MapPoint[], b: Bounds): string[] {
  // A wrapped view can come as west 170, east -170: that is a span of 20.
  const raw = b.east - b.west;
  const span = raw < 0 ? raw + 360 : raw;
  const allLon = span >= 360;
  // Move west into -180..180 and test the eastward distance from it, so a wrapped view is one range.
  const west = ((((b.west + 180) % 360) + 360) % 360) - 180;
  const out: string[] = [];
  for (const p of points) {
    if (p.lat < b.south || p.lat > b.north) continue;
    if (!allLon && (((p.lon - west) % 360) + 360) % 360 > span) continue;
    out.push(p.id);
  }
  return out;
}

export function toFeatureCollection(points: MapPoint[]): FeatureCollection<Point, { id: string }> {
  return {
    type: 'FeatureCollection',
    features: points.map(
      (p): Feature<Point, { id: string }> => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { id: p.id } })
    ),
  };
}

/** `lat,lon,zoom` to a view, or null when the value is missing, malformed or out of range. */
export function parseAt(raw: string | null): MapView | null {
  if (!raw) return null;
  const parts = raw.split(',');
  if (parts.length !== 3 || parts.some((x) => x.trim() === '')) return null;
  const [lat, lon, zoom] = parts.map(Number);
  if (![lat, lon, zoom].every(Number.isFinite)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || zoom < 0 || zoom > 22) return null;
  return { lat, lon, zoom };
}

const fixed = (v: number, d: number) => String(Number(v.toFixed(d)));

export const formatAt = (v: MapView): string => `${fixed(v.lat, 5)},${fixed(v.lon, 5)},${v.zoom.toFixed(2)}`;
