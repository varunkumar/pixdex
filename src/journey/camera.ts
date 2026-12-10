import { clamp, km, nearLon } from './geo';
import { at, type Segment, type Timeline } from './timeline';
import type { JourneyData, LegMode, LngLat } from './types';

/** The stage in CSS pixels. The screen scales it to fit; the video draws it at 3x (1080 x 1920). */
export const STAGE = { w: 360, h: 640 } as const;

export interface Camera {
  center: LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface VehicleState {
  mode: LegMode;
  at: LngLat;
  /** Degrees clockwise from north. */
  heading: number;
  moving: boolean;
  /** Flight height, 0 to 1: the plane grows and its shadow moves away. */
  alt: number;
}

export interface JourneyFrame extends Camera {
  kind: Segment['kind'];
  vehicle: VehicleState | null;
  /** The route drawn so far: legs before `full` are whole, and leg `full` is drawn for `partKm`. */
  drawn: { full: number; partKm: number };
  /** The km in the distance pill, or null when there is no pill. */
  travelled: number | null;
  approx: boolean;
  /** The stops that have a dot: 0 to `reached`. */
  reached: number;
  /** The stop whose photo card shows, or -1. */
  card: number;
  /** Progress in the stop segment or in a card (opening, closing), 0 to 1, for the animation. */
  cardAt: number;
  /** The opacity of the intro or outro title. */
  title: number;
}

export interface Route {
  line: LngLat[];
  /** Cumulative km at each point. */
  cum: number[];
  total: number;
}

interface Prepared {
  pos: LngLat[];
  routes: Route[];
  legZoom: number[];
  endZoom: number[];
  arcZoom: number[];
  bearing: number[];
  allCenter: LngLat;
  allZoom: number;
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const smooth = (f: number) => f * f * (3 - 2 * f);
const ease = (f: number) => 0.5 - 0.5 * Math.cos(Math.PI * f);
const angLerp = (a: number, b: number, f: number) => a + ((((b - a + 540) % 360) - 180) * f);
const norm180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

export function bearingOf(a: LngLat, b: LngLat): number {
  const [l1, p1, l2, p2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])];
  const y = Math.sin(l2 - l1) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l2 - l1);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** The Mercator y of a latitude, 0 (north) to 1 (south). */
export const mercY = (lat: number) => {
  const s = Math.sin(rad(clamp(lat, -85, 85)));
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

/** The MapLibre zoom (512 px tiles) that fits the points in a `w` x `h` box with `pad` on each side. At most 17. */
export function fitZoom(pts: LngLat[], w: number = STAGE.w, h: number = STAGE.h, pad = 60): number {
  if (!pts.length) return 12;
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, lat] of pts) {
    const y = mercY(lat);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const dx = (x1 - x0) / 360;
  const dy = y1 - y0;
  const zx = dx > 0 ? Math.log2((w - 2 * pad) / (512 * dx)) : 17;
  const zy = dy > 0 ? Math.log2((h - 2 * pad) / (512 * dy)) : 17;
  return clamp(Math.min(zx, zy), 0, 17);
}

export function routeOf(line: LngLat[]): Route {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + km(line[i - 1], line[i]));
  return { line, cum, total: cum[cum.length - 1] };
}

/** The point at `d` km along the route, and the index of the point before it. */
export function along(r: Route, d: number): { p: LngLat; i: number } {
  const { line, cum } = r;
  if (d <= 0 || line.length < 2) return { p: line[0], i: 0 };
  if (d >= r.total) return { p: line[line.length - 1], i: line.length - 1 };
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cum[m] <= d) lo = m;
    else hi = m;
  }
  const f = (d - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return { p: [lerp(line[lo][0], line[hi][0], f), lerp(line[lo][1], line[hi][1], f)], i: lo };
}

/** The route up to `d` km, for drawing. */
export function sliceRoute(r: Route, d: number): LngLat[] {
  if (d >= r.total) return r.line;
  const a = along(r, d);
  return [...r.line.slice(0, a.i + 1), a.p];
}

/** The heading a little ahead, so the vehicle does not shake on small kinks. */
function headingAt(r: Route, d: number): number {
  const look = Math.max(0.012, r.total * 0.015);
  const d0 = clamp(d, 0, Math.max(0, r.total - look));
  return bearingOf(along(r, d0).p, along(r, Math.min(d0 + look, r.total)).p);
}

const cache = new WeakMap<JourneyData, Prepared>();

/** Stop positions (a stop with no place takes the nearest known one), leg routes and the zoom of each leg. */
export function prepare(data: JourneyData): Prepared {
  const hit = cache.get(data);
  if (hit) return hit;
  const known = data.stops.map((s) => (s.lat != null && s.lon != null ? ([s.lon, s.lat] as LngLat) : null));
  const pos = known.map((p, i) => {
    if (p) return p;
    for (let k = 1; k < known.length; k++) {
      const q = known[i - k] ?? known[i + k];
      if (q) return q;
    }
    return [0, 0] as LngLat;
  });
  const legs = data.legs.slice(0, Math.max(0, data.stops.length - 1));
  // One continuous longitude space for the whole journey: each line starts at its stop, and the next stop moves to the
  // end of the line. A leg across 180 then does not send the camera around the world.
  const routes = legs.map((l, i) => {
    const raw: LngLat[] = l.line.length >= 2 ? l.line : [pos[i], [nearLon(pos[i + 1][0], pos[i][0]), pos[i + 1][1]]];
    const shift = nearLon(raw[0][0], pos[i][0]) - raw[0][0];
    const line = shift ? raw.map(([x, y]): LngLat => [x + shift, y]) : raw;
    const end = line[line.length - 1];
    pos[i + 1] = [nearLon(pos[i + 1][0], end[0]), pos[i + 1][1]];
    return routeOf(line);
  });
  const flight = legs.map((l) => l.mode === 'flight');
  const legZoom = routes.map((r) => clamp(fitZoom(r.line) + 0.6, 3, 17));
  const endZoom = legZoom.map((z, i) => (flight[i] ? 10.5 : z));
  const arcZoom = routes.map((r, i) => (flight[i] ? clamp(fitZoom(r.line, STAGE.w, STAGE.h, 50), 1.5, 10) : legZoom[i]));
  const bearing = routes.map((r, i) => (flight[i] ? 0 : norm180(bearingOf(r.line[0], r.line[r.line.length - 1]))));
  const all = routes.length ? routes.flatMap((r) => r.line) : pos;
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of all) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const allCenter: LngLat = all.length ? [(x0 + x1) / 2, (y0 + y1) / 2] : [0, 0];
  const out = { pos, routes, legZoom, endZoom, arcZoom, bearing, allCenter, allZoom: all.length > 1 ? fitZoom(all, STAGE.w, STAGE.h, 50) : 12 };
  cache.set(data, out);
  return out;
}

const GROUND_PITCH = 50;
const pitchOf = (data: JourneyData, leg: number) => (data.legs[leg]?.mode === 'flight' ? 40 : GROUND_PITCH);

/** The camera and everything on the map at time `t` (seconds). Pure: the screen and the video both call it. */
export function cameraAt(data: JourneyData, timeline: Timeline, t: number): JourneyFrame {
  const p = prepare(data);
  const { segment, progress: f } = at(timeline, t);
  const n = data.stops.length;
  const last = Math.max(0, n - 1);
  const legs = p.routes.length;
  const base: JourneyFrame = {
    kind: segment.kind, center: p.pos[0] ?? [0, 0], zoom: 12, bearing: 0, pitch: GROUND_PITCH, vehicle: null,
    drawn: { full: 0, partKm: 0 }, travelled: null, approx: false, reached: 0, card: -1, cardAt: 0, title: 0,
  };
  if (!n) return { ...base, kind: segment.kind };
  // The camera at a stop: arrive with the leg before, leave with the leg after.
  const zIn = (i: number) => (i > 0 ? p.endZoom[i - 1] : (p.endZoom[i] ?? 15));
  const zOut = (i: number) => (i < legs ? p.endZoom[i] : zIn(i));
  const bIn = (i: number) => (i > 0 ? p.bearing[i - 1] : (p.bearing[i] ?? 0));
  const bOut = (i: number) => (i < legs ? p.bearing[i] : bIn(i));
  const pIn = (i: number) => (i > 0 ? pitchOf(data, i - 1) : pitchOf(data, i));
  const pOut = (i: number) => (i < legs ? pitchOf(data, i) : pIn(i));
  const parked = (i: number): VehicleState | null => {
    const leg = i < legs ? i : i - 1;
    if (leg < 0) return null;
    const r = p.routes[leg];
    return { mode: data.legs[leg].mode, at: p.pos[i], heading: headingAt(r, leg === i ? 0 : r.total), moving: false, alt: 0 };
  };

  // The opening card is over the first frame of the intro; the closing card is over the last frame of the outro.
  if (segment.kind === 'open') {
    return { ...base, zoom: zOut(0) - 2.2, bearing: bOut(0), pitch: 20, vehicle: parked(0), cardAt: f };
  }
  if (segment.kind === 'close') {
    return { ...base, center: p.allCenter, zoom: p.allZoom, bearing: 0, pitch: 0, drawn: { full: legs, partKm: 0 }, reached: last, cardAt: f };
  }
  if (segment.kind === 'intro') {
    const e = ease(f);
    return {
      ...base, zoom: zOut(0) - 2.2 * (1 - e), bearing: bOut(0), pitch: lerp(20, pOut(0), e), vehicle: parked(0),
      title: f < 0.75 ? 1 : 1 - (f - 0.75) / 0.25,
    };
  }
  if (segment.kind === 'stop') {
    const i = segment.index;
    const e = smooth(f);
    const picks = data.stops[i].picks.length > 0;
    return {
      ...base, center: p.pos[i], zoom: lerp(zIn(i), zOut(i), e), bearing: angLerp(bIn(i), bOut(i), e), pitch: lerp(pIn(i), pOut(i), e),
      vehicle: parked(i), drawn: { full: i, partKm: 0 }, reached: i, card: picks && f < 0.97 ? i : -1, cardAt: f,
    };
  }
  if (segment.kind === 'leg') {
    const i = segment.index;
    const r = p.routes[i];
    const leg = data.legs[i];
    const d = f * r.total;
    const a = along(r, d);
    const flight = leg.mode === 'flight';
    // The progress is eased; the height uses the time so the climb and the descent are even.
    const alt = flight ? Math.sin(Math.PI * clamp(f * 1.15 - 0.075, 0, 1)) : 0;
    const arc = Math.sin(Math.PI * f);
    return {
      ...base, center: a.p,
      zoom: flight ? lerp(p.endZoom[i], p.arcZoom[i], arc ** 0.6) : p.legZoom[i],
      bearing: p.bearing[i], pitch: flight ? lerp(40, 15, arc) : GROUND_PITCH,
      vehicle: { mode: leg.mode, at: a.p, heading: headingAt(r, d), moving: true, alt },
      drawn: { full: i, partKm: d }, travelled: leg.km * f, approx: leg.approx, reached: i,
    };
  }
  const e = ease(f);
  const s = p.pos[last];
  return {
    ...base, center: [lerp(s[0], p.allCenter[0], e), lerp(s[1], p.allCenter[1], e)], zoom: lerp(zIn(last), p.allZoom, e),
    bearing: angLerp(bIn(last), 0, e), pitch: lerp(pIn(last), 0, e), drawn: { full: legs, partKm: 0 }, reached: last,
    title: Math.min(1, f / 0.25),
  };
}
