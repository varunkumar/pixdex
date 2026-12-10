import type { LegMode, LngLat } from './types';

export type { LngLat };

const R_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Great-circle distance in km (haversine). */
export function km(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** Walk below 2 km, car up to 300 km, else flight. */
export function defaultMode(distanceKm: number): LegMode {
  if (distanceKm < 2) return 'walk';
  if (distanceKm <= 300) return 'car';
  return 'flight';
}

/** Changes each longitude by a multiple of 360 so that neighbours differ by less than 180 (no jump at the antimeridian). */
function unwrap(line: LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  for (const [lon, lat] of line) {
    let x = lon;
    if (out.length) {
      const prev = out[out.length - 1][0];
      while (x - prev > 180) x -= 360;
      while (x - prev < -180) x += 360;
    }
    out.push([x, lat]);
  }
  return out;
}

function greatCircle(a: LngLat, b: LngLat, steps: number): LngLat[] {
  const toV = (p: LngLat) => [Math.cos(rad(p[1])) * Math.cos(rad(p[0])), Math.cos(rad(p[1])) * Math.sin(rad(p[0])), Math.sin(rad(p[1]))];
  const A = toV(a);
  const B = toV(b);
  const om = Math.acos(clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1));
  const s = Math.sin(om);
  const out: LngLat[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    if (s < 1e-12) {
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      continue;
    }
    const k1 = Math.sin((1 - f) * om) / s;
    const k2 = Math.sin(f * om) / s;
    const v = [k1 * A[0] + k2 * B[0], k1 * A[1] + k2 * B[1], k1 * A[2] + k2 * B[2]];
    out.push([deg(Math.atan2(v[1], v[0])), deg(Math.atan2(v[2], Math.hypot(v[0], v[1])))]);
  }
  return unwrap(out);
}

/**
 * A flight path: the great circle, then a bow toward the nearer pole, like a flight-tracker arc. The bow is 0.2 of the
 * length below 1,500 km, 0.12 below 5,000 km, else 0.05. Longitudes are unwrapped, so they can pass 180.
 */
export function flightLine(a: LngLat, b: LngLat, steps = 96): LngLat[] {
  const gc = greatCircle(a, b, steps);
  const d = km(a, b);
  const k = d < 1500 ? 0.2 : d < 5000 ? 0.12 : 0.05;
  const end = gc[gc.length - 1];
  const cx = Math.cos(rad((a[1] + b[1]) / 2)) || 1e-6;
  const dx = (end[0] - gc[0][0]) * cx;
  const dy = end[1] - gc[0][1];
  const L = Math.hypot(dx, dy) || 1;
  let nx = -dy / L;
  let ny = dx / L;
  if (ny < 0 === a[1] >= 0) {
    nx = -nx;
    ny = -ny;
  }
  return gc.map((p, i) => {
    const off = Math.sin((Math.PI * i) / steps) * k * L;
    return [p[0] + (nx * off) / cx, p[1] + ny * off];
  });
}

/** The copy of longitude `lon` (plus or minus a multiple of 360) that is nearest to `ref`. */
export const nearLon = (lon: number, ref: number): number => lon + 360 * Math.round((ref - lon) / 360);

/** The fallback line when the road server fails: a soft curve, so it does not look like a flight. Takes the short way across 180. */
export function approxLine(a: LngLat, start: LngLat): LngLat[] {
  const b: LngLat = [nearLon(start[0], a[0]), start[1]];
  const n = 40;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const out: LngLat[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const bow = Math.sin(Math.PI * f) * 0.08;
    out.push([a[0] + dx * f - dy * bow, a[1] + dy * f + dx * bow]);
  }
  return out;
}

/** Douglas-Peucker on a local flat projection. `tol` is in metres. Keeps both ends. */
function simplify(pts: LngLat[], tol: number): LngLat[] {
  if (pts.length < 3) return pts;
  const k = Math.cos(rad(pts[0][1])) * 111320;
  const P = pts.map((p) => [p[0] * k, p[1] * 110540]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1;
    let bd = tol;
    const [ax, ay] = P[a];
    const [bx, by] = P[b];
    const dx = bx - ax;
    const dy = by - ay;
    const L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * P[i][0] - dx * P[i][1] + bx * ay - by * ax) / L;
      if (d > bd) {
        bd = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Chaikin corner cutting. Keeps both ends. */
function chaikin(pts: LngLat[], passes = 3): LngLat[] {
  let cur = pts;
  for (let n = 0; n < passes; n++) {
    const out: LngLat[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const [a, b] = [cur[i], cur[i + 1]];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

/**
 * A smoother road line: drop small kinks (Douglas-Peucker, tolerance clamp(km x 6 m, 4 m, 3 km)), round the corners
 * (3 Chaikin passes) and round to 5 decimals (about 1 m), which keeps the saved journey small.
 */
export function smoothRoute(line: LngLat[], distanceKm: number): LngLat[] {
  if (line.length < 3) return line;
  const tol = clamp(distanceKm * 1000 * 0.006, 4, 3000);
  return chaikin(simplify(line, tol)).map(([x, y]) => [round5(x), round5(y)] as LngLat);
}
