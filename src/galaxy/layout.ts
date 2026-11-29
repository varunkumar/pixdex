import type { GalaxyData } from '../types/api';

export type Point = [number, number, number];

/** The smallest distance between two faces. */
export const MIN_GAP = 0.15;
/** The largest radius of the ball of one group, and how fast a ball grows with its people. */
const BALL = 0.34;
const SPREAD = 0.13;
/** The radius of the connected people, of the middle of a small island, and of the lone stars. */
const CORE = 0.78;
const ISLAND = 0.84;
const ISLAND_SIZE = 0.1;
const LONE = 1;
/** A separate set of at most this many people floats apart from the main group. */
const SMALL = 8;
/** The length of a link at which it pulls no more, before the whole is scaled to its radius. */
const REST = 0.7;
const STEPS = 300;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** A number from 0 to 1 that depends on the text only. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Place `i` of `n` places that are spread evenly over a sphere. */
function onSphere(i: number, n: number, radius: number): Point {
  const y = n === 1 ? 0 : 1 - (2 * i) / (n - 1);
  const ring = Math.sqrt(Math.max(0, 1 - y * y));
  return [Math.cos(i * GOLDEN) * ring * radius, y * 0.8 * radius, Math.sin(i * GOLDEN) * ring * radius];
}

/** The sets of people that links connect, largest first. */
function components(ids: string[], near: Map<string, Map<string, number>>): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const id of ids) {
    if (seen.has(id) || near.get(id)!.size === 0) continue;
    const list = [id];
    seen.add(id);
    for (const from of list)
      for (const to of near.get(from)!.keys())
        if (!seen.has(to)) {
          seen.add(to);
          list.push(to);
        }
    out.push(list.sort());
  }
  return out.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

/** Forces inside one group: all people push apart, links pull, and gravity holds them. Returns places near the origin. */
function settle(ids: string[], near: Map<string, Map<string, number>>, max: number): Point[] {
  const places: Point[] = ids.map((id) => [hash(`x${id}`) - 0.5, hash(`y${id}`) - 0.5, hash(`z${id}`) - 0.5]);
  const index = new Map(ids.map((id, i) => [id, i]));
  const springs = ids.flatMap((id, i) =>
    [...near.get(id)!].flatMap(([other, photos]) => {
      const j = index.get(other);
      return j === undefined || j <= i ? [] : [[i, j, Math.log1p(photos) / Math.log1p(max)] as const];
    })
  );
  for (let step = 0; step < STEPS; step++) {
    const heat = 0.12 * (1 - step / STEPS) + 0.004;
    const force: Point[] = places.map(([x, y, z]) => [-0.25 * x, -0.25 * y, -0.25 * z]);
    for (let i = 0; i < places.length; i++)
      for (let j = i + 1; j < places.length; j++) {
        const d = [0, 1, 2].map((k) => places[i][k] - places[j][k]);
        const square = Math.max(0.01, d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
        const push = 0.08 / square;
        for (let k = 0; k < 3; k++) {
          force[i][k] += d[k] * push;
          force[j][k] -= d[k] * push;
        }
      }
    for (const [i, j, strength] of springs) {
      const length = Math.hypot(...[0, 1, 2].map((k) => places[j][k] - places[i][k]));
      // A link pulls only while it is longer than its rest, so the faces stay apart.
      const stretch = length > REST ? (length - REST) / length : 0;
      for (let k = 0; k < 3; k++) {
        const pull = (places[j][k] - places[i][k]) * stretch * strength;
        force[i][k] += pull;
        force[j][k] -= pull;
      }
    }
    for (let i = 0; i < places.length; i++) {
      const length = Math.hypot(...force[i]);
      const move = length > 0 ? Math.min(heat, length) / length : 0;
      for (let k = 0; k < 3; k++) places[i][k] += force[i][k] * move;
    }
  }
  return places;
}

/**
 * The places of the linked people: each group is a ball of its own, and the balls stand apart on a sphere. Three
 * groups stand one above the other, which suits a tall screen.
 */
function core(sets: string[][], near: Map<string, Map<string, number>>, max: number): Map<string, Point> {
  const radii = sets.map((list) => Math.min(sets.length > 1 ? BALL : CORE, SPREAD * Math.sqrt(list.length - 1)));
  const centres = sets.map((_, i) => (sets.length > 1 ? onSphere(i, sets.length, CORE - BALL / 2) : ([0, 0, 0] as Point)));
  const out = new Map<string, Point>();
  sets.forEach((list, g) => {
    fit(settle(list, near, max), radii[g]).forEach((p, i) =>
      out.set(list[i], [centres[g][0] + p[0], centres[g][1] + p[1], centres[g][2] + p[2]])
    );
  });
  return out;
}

/** Moves the places so that their middle is the origin and the farthest one is at `radius`. */
function fit(places: Point[], radius: number): Point[] {
  const middle = [0, 1, 2].map((k) => places.reduce((sum, p) => sum + p[k], 0) / places.length);
  const moved = places.map((p) => p.map((v, k) => v - middle[k]) as Point);
  const far = Math.max(1e-9, ...moved.map((p) => Math.hypot(...p)));
  return moved.map((p) => p.map((v) => (v / far) * radius) as Point);
}

/** Pushes faces apart until none are nearer than `MIN_GAP`, and keeps each one inside its own radius. */
function separate(places: Point[], limits: number[]): void {
  for (let pass = 0; pass < 200; pass++) {
    let close = false;
    for (let i = 0; i < places.length; i++)
      for (let j = i + 1; j < places.length; j++) {
        const d = [0, 1, 2].map((k) => places[i][k] - places[j][k]);
        const length = Math.hypot(...d);
        if (length >= MIN_GAP) continue;
        close = true;
        const unit = length > 1e-9 ? d.map((v) => v / length) : [1, 0, 0];
        for (let k = 0; k < 3; k++) {
          const half = (unit[k] * (MIN_GAP - length)) / 2;
          places[i][k] += half * 1.02;
          places[j][k] -= half * 1.02;
        }
      }
    for (let i = 0; i < places.length; i++) {
      const far = Math.hypot(...places[i]);
      if (far > limits[i]) for (let k = 0; k < 3; k++) places[i][k] *= limits[i] / far;
    }
    if (!close) return;
  }
}

/**
 * A fixed place for each person, inside radius 1: linked people near each other, small separate sets apart, and lone
 * stars far out. No random numbers and no clock, so the same data gives the same galaxy.
 */
export function layoutGalaxy(data: GalaxyData, groups: Map<string, number>): Map<string, Point> {
  const ids = data.people.map((p) => p.id).sort();
  const near = new Map<string, Map<string, number>>(ids.map((id) => [id, new Map()]));
  let max = 1;
  for (const { a, b, photos } of [...data.links].sort((x, y) => (x.a + x.b).localeCompare(y.a + y.b))) {
    if (!near.has(a) || !near.has(b)) continue;
    near.get(a)!.set(b, photos);
    near.get(b)!.set(a, photos);
    max = Math.max(max, photos);
  }
  const sets = components(ids, near);
  const islands = sets.filter((list, i) => i > 0 && list.length <= SMALL);
  const linked = new Set(sets.filter((list) => !islands.includes(list)).flat());
  /** The linked people of each group, largest group first. */
  const byGroup = new Map<number, string[]>();
  for (const id of ids.filter((id) => linked.has(id))) {
    const group = groups.get(id) ?? 0;
    byGroup.set(group, [...(byGroup.get(group) ?? []), id]);
  }
  const lone = ids.filter((id) => near.get(id)!.size === 0);

  const order: string[] = [];
  const places: Point[] = [];
  const limits: number[] = [];
  const add = (id: string, place: Point, limit: number) => {
    order.push(id);
    places.push(place);
    limits.push(limit);
  };
  const balls = [...byGroup].sort(([a], [b]) => a - b).map(([, list]) => list);
  for (const [id, point] of core(balls, near, max)) add(id, point, CORE + BALL / 2);
  islands.forEach((list, island) => {
    // Turned away from the places of the lone stars, which use the same spread.
    const [x, y, z] = onSphere(island, Math.max(3, islands.length), ISLAND);
    const own = fit(settle(list, near, max), Math.min(ISLAND_SIZE, 0.07 * Math.sqrt(list.length - 1)));
    own.forEach(([px, py, pz], i) => add(list[i], [x + px, y + py, z + pz], ISLAND + ISLAND_SIZE));
  });
  lone.forEach((id, i) => {
    const [x, y, z] = onSphere(i, Math.max(2, lone.length), 1);
    const turn = Math.PI / 3;
    const place: Point = [x * Math.cos(turn) - z * Math.sin(turn), y, x * Math.sin(turn) + z * Math.cos(turn)];
    const far = Math.hypot(...place) || 1;
    add(id, place.map((v) => (v / far) * LONE) as Point, LONE);
  });
  separate(places, limits);
  return new Map(order.map((id, i) => [id, places[i]]));
}
