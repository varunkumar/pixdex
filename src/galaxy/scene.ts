/** One moment of the galaxy as flat lists in screen pixels, for the renderer and for taps. Pure. */
import type { GalaxyData } from '../types/api';
import { project, type Camera } from './camera';
import { hash, type Point } from './layout';
import { spreadFaces, type Spreadable } from './spread';
import type { GalaxyMoment } from './timeline';
import { endpoints } from './unfold';

export type Selection = { kind: 'none' } | { kind: 'person'; id: string } | { kind: 'link'; a: string; b: string };

/** x, y, radius, alpha, group, picture slot, ring, unused. */
export const FACE_FLOATS = 8;
/** Start x, y, control x, y, end x, y, width, alpha, start group, end group, light phase, light cycles each second. */
export const LINK_FLOATS = 12;
/** x, y, radius, alpha, group. */
export const CLOUD_FLOATS = 5;
/** x, y, alpha. */
export const STAR_FLOATS = 3;

export interface Scene {
  width: number;
  height: number;
  seconds: number;
  /** Far faces first. */
  faces: Float32Array<ArrayBuffer>;
  links: Float32Array<ArrayBuffer>;
  clouds: Float32Array<ArrayBuffer>;
  stars: Float32Array<ArrayBuffer>;
  /** The year of the moment, or null in the intro and the finished galaxy. */
  year: number | null;
  faceIds: string[];
  linkIds: [string, string][];
}

/** A link with no shared photo for this many years is dimmer. */
const QUIET_YEARS = 3;
const QUIET_ALPHA = 0.4;
/** The share of a year in which a new face or link fades in. */
const APPEAR = 2.5;
const MIN_LINK_PHOTOS = 2;
const STARS = 420;
/** The radius of a face in galaxy radii: with no photos, for each root of a photo, and the largest one. */
const FACE = 0.042;
const GROW = 0.0033;
const MAX_FACE = 0.13;
const CHOSEN = 1.25;

const STAR_PLACES: [Point, number][] = Array.from({ length: STARS }, (_, i) => {
  const up = hash(`u${i}`) * 2 - 1;
  const turn = hash(`t${i}`) * Math.PI * 2;
  const far = 1.8 + hash(`r${i}`) * 1.4;
  const ring = Math.sqrt(1 - up * up);
  return [[far * ring * Math.cos(turn), far * up, far * ring * Math.sin(turn)], 0.2 + hash(`a${i}`) * 0.55];
});

type Counted = { photos: number; years: [number, number][] };

/** The photos that a person or link has at a moment, how far it has faded in, and its last year with a photo. */
function atMoment(item: Counted, moment: GalaxyMoment, years: number[], least: number) {
  const latest = (until: number) => item.years.reduce((last, [year]) => (year <= until ? Math.max(last, year) : last), 0);
  if (moment.kind === 'intro') return null;
  if (moment.kind === 'final') return { count: item.photos, shown: 1, last: latest(Infinity), now: years[years.length - 1] ?? 0 };
  const now = years[moment.index];
  let before = 0;
  let after = 0;
  for (const [year, n] of item.years) {
    if (year < now) before += n;
    if (year <= now) after += n;
  }
  if (after < least) return null;
  const shown = before >= least ? 1 : Math.min(1, moment.progress * APPEAR);
  return { count: before + (after - before) * Math.min(1, moment.progress), shown, last: latest(now), now };
}

export function buildScene(o: {
  data: GalaxyData;
  layout: Map<string, Point>;
  groups: Map<string, number>;
  /** The picture of each person in the renderer. */
  slots: Map<string, number>;
  moment: GalaxyMoment;
  years: number[];
  camera: Camera;
  width: number;
  height: number;
  seconds: number;
  selection: Selection;
  /** How far a selected link is open, 0 to 1. */
  unfold: number;
  motion: boolean;
  /** The places that the viewer gave to faces. They replace the places of the layout. */
  moved?: Record<string, Point>;
}): Scene {
  const { data, selection, width, height } = o;
  const open = selection.kind === 'link' ? selection : null;
  const u = open ? o.unfold : 0;
  const chosen = selection.kind === 'person' ? selection.id : null;
  const related = chosen
    ? new Set([chosen, ...data.links.flatMap((l) => (l.a === chosen ? [l.b] : l.b === chosen ? [l.a] : []))])
    : null;
  /** Pixels of a phone-sized view: face sizes and line widths grow with the screen. */
  const unit = project([0, 0, 0], { yaw: 0, pitch: 0, zoom: 1, target: [0, 0, 0] }, width, height).scale;

  const moved = o.moved ?? {};
  // A library with many photos grows each face less, so that the person with the most photos stays at the limit.
  const most = data.people.reduce((max, p) => Math.max(max, p.photos), 1);
  const grow = Math.min(GROW, (MAX_FACE - FACE) / Math.sqrt(most));
  type Face = Spreadable & { depth: number; near: number };
  const faces = new Map<string, Face>();
  for (const person of data.people) {
    const end = open && (person.id === open.a ? 0 : person.id === open.b ? 1 : null);
    // The two people of an open link show with all their photos, also before their first year.
    const state =
      atMoment(person, o.moment, o.years, 1) ??
      (typeof end === 'number' ? { count: person.photos, shown: u, last: 0, now: 0 } : null);
    const own = moved[person.id] ?? null;
    const place = own ?? o.layout.get(person.id);
    if (!state || !place) continue;
    const p = project(place, o.camera, width, height);
    const near = p.scale / unit;
    const r = Math.max(5, (FACE + grow * Math.sqrt(state.count)) * p.scale * (person.id === chosen ? CHOSEN : 1));
    const lone = o.groups.get(person.id) === -1;
    let alpha = state.shown * (lone ? 0.6 : 1);
    if (related) alpha = state.shown * (related.has(person.id) ? 1 : 0.16);
    // The selected faces are drawn last, over the others.
    const top = person.id === chosen || typeof end === 'number';
    faces.set(person.id, {
      x: p.x, y: p.y, r, alpha, near, up: place[1],
      pinned: own !== null || person.id === chosen,
      depth: top ? -Number.MAX_VALUE : p.depth,
    });
  }
  spreadFaces([...faces.values()]);
  if (open) {
    for (const [id, f] of faces) {
      const end = id === open.a ? 0 : id === open.b ? 1 : null;
      if (end === null) f.alpha *= 1 - 0.88 * u;
      else {
        const to = endpoints(width, height)[end];
        f.x += (to.x - f.x) * u;
        f.y += (to.y - f.y) * u;
        f.r += (Math.min(56, Math.min(width, height) * 0.1) - f.r) * u;
        f.alpha = Math.max(f.alpha, u);
      }
    }
  }

  const linkIds: [string, string][] = [];
  const links: number[] = [];
  for (const link of data.links) {
    const a = faces.get(link.a);
    const b = faces.get(link.b);
    if (!a || !b) continue;
    const isOpen = open !== null && ((open.a === link.a && open.b === link.b) || (open.a === link.b && open.b === link.a));
    const state =
      atMoment(link, o.moment, o.years, MIN_LINK_PHOTOS) ??
      (isOpen ? { count: link.photos, shown: u, last: 0, now: 0 } : null);
    if (!state) continue;
    const quiet = state.last > 0 && state.now - state.last >= QUIET_YEARS;
    const own = chosen !== null && (link.a === chosen || link.b === chosen);
    let alpha = (quiet ? QUIET_ALPHA : 1) * 0.5;
    if (chosen) alpha = own ? (quiet ? 0.55 : 0.95) : 0.06;
    if (open) alpha = isOpen ? alpha + (0.7 - alpha) * u : alpha * (1 - 0.9 * u);
    const bend = isOpen ? 0.12 * (1 - u) : 0.12;
    const wide = Math.max(0.6, Math.log2(state.count + 1) * 0.55) * Math.min(1.6, (a.near + b.near) / 2) * Math.max(1, unit / 190);
    const seed = hash(`${link.a}|${link.b}`);
    linkIds.push([link.a, link.b]);
    links.push(
      a.x, a.y,
      (a.x + b.x) / 2 - (b.y - a.y) * bend, (a.y + b.y) / 2 + (b.x - a.x) * bend,
      b.x, b.y,
      wide, alpha * state.shown,
      o.groups.get(link.a) ?? -1, o.groups.get(link.b) ?? -1,
      seed, o.motion ? 1 / (5.2 - Math.min(3.6, state.count * 0.018)) : 0
    );
  }

  const order = [...faces].sort(([, a], [, b]) => b.depth - a.depth);
  const list = new Float32Array(order.length * FACE_FLOATS);
  order.forEach(([id, f], i) =>
    list.set([f.x, f.y, f.r, f.alpha, o.groups.get(id) ?? -1, o.slots.get(id) ?? -1, id === chosen ? 1 : 0, 0], i * FACE_FLOATS)
  );

  const members = new Map<number, { x: number; y: number }[]>();
  for (const [id, f] of faces) {
    const group = o.groups.get(id) ?? -1;
    if (group >= 0) members.set(group, [...(members.get(group) ?? []), f]);
  }
  const fade = open ? 1 - 0.8 * u : chosen ? 0.45 : 1;
  const clouds: number[] = [];
  for (const [group, own] of members) {
    if (own.length < 2) continue;
    const x = own.reduce((sum, f) => sum + f.x, 0) / own.length;
    const y = own.reduce((sum, f) => sum + f.y, 0) / own.length;
    const radius = Math.max(40, ...own.map((f) => Math.hypot(f.x - x, f.y - y))) * 1.35;
    clouds.push(x, y, radius, fade, group);
  }

  const stars: number[] = [];
  const view = { ...o.camera, zoom: 1, target: [0, 0, 0] as Point };
  for (const [place, alpha] of STAR_PLACES) {
    const p = project(place, view, width, height);
    if (p.depth > -2.4) stars.push(p.x, p.y, alpha);
  }

  return {
    width,
    height,
    seconds: o.seconds,
    faces: list,
    links: new Float32Array(links),
    clouds: new Float32Array(clouds),
    stars: new Float32Array(stars),
    year: o.moment.kind === 'year' ? o.years[o.moment.index] : null,
    faceIds: order.map(([id]) => id),
    linkIds,
  };
}
