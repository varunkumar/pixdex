import { describe, expect, it } from 'vitest';
import { HOME, moveOnScreen, project, type Camera } from '../camera';
import { findGroups } from '../groups';
import { layoutGalaxy } from '../layout';
import { pickAt } from '../pick';
import { buildScene, FACE_FLOATS, LINK_FLOATS, type Scene, type Selection } from '../scene';
import type { GalaxyMoment } from '../timeline';
import { endpoints, tileSlots } from '../unfold';
import { clique, link, person } from './fixtures';

const data = {
  people: [
    person('a', 100, [[2018, 40], [2019, 30], [2024, 20]]), // 10 undated
    person('b', 25, [[2018, 5], [2019, 20]]),
    person('c', 9, [[2022, 4], [2024, 5]]),
    person('d', 9, []),
  ],
  links: [
    link('a', 'b', 20, [[2018, 1], [2019, 19]]),
    link('a', 'c', 6, [[2024, 6]]),
    link('b', 'd', 3, []),
  ],
};
const groups = findGroups(data);
const layout = layoutGalaxy(data, groups);
const slots = new Map(data.people.map((p, i) => [p.id, i]));
const years = [2018, 2019, 2022, 2024];
const final: GalaxyMoment = { kind: 'final' };
const year = (index: number, progress = 1): GalaxyMoment => ({ kind: 'year', index, progress });

const build = (o: Partial<Parameters<typeof buildScene>[0]> = {}) =>
  buildScene({
    data, groups, layout, slots, years, moment: final, camera: HOME, width: 393, height: 760, seconds: 1,
    selection: { kind: 'none' }, unfold: 0, motion: true, ...o,
  });
const face = (scene: Scene, id: string) => {
  const i = scene.faceIds.indexOf(id);
  if (i < 0) return null;
  const [x, y, r, alpha, group, slot, ring] = scene.faces.slice(i * FACE_FLOATS, (i + 1) * FACE_FLOATS);
  return { x, y, r, alpha, group, slot, ring };
};
const line = (scene: Scene, a: string, b: string) => {
  const i = scene.linkIds.findIndex(([x, y]) => x === a && y === b);
  if (i < 0) return null;
  const v = scene.links.slice(i * LINK_FLOATS, (i + 1) * LINK_FLOATS);
  return { ax: v[0], ay: v[1], cx: v[2], cy: v[3], bx: v[4], by: v[5], width: v[6], alpha: v[7], speed: v[11] };
};

describe('buildScene', () => {
  it('shows a person from the first year, and a link from its second shared photo', () => {
    const first = build({ moment: year(0) });
    expect(first.faceIds.sort()).toEqual(['a', 'b']);
    expect(first.linkIds).toEqual([]);
    expect(first.year).toBe(2018);
    const second = build({ moment: year(1) });
    expect(second.linkIds).toEqual([['a', 'b']]);
    expect(build({ moment: { kind: 'intro', progress: 0.5 } }).faceIds).toEqual([]);
  });

  it('adds the counts year by year, with the undated photos only at the end', () => {
    const early = face(build({ moment: year(1) }), 'a')!;
    const late = face(build({ moment: year(3) }), 'a')!;
    const end = face(build(), 'a')!;
    expect(late.r).toBeGreaterThan(early.r);
    expect(end.r).toBeGreaterThan(late.r);
    expect(face(build({ moment: year(3) }), 'd')).toBeNull();
    expect(face(build(), 'd')).not.toBeNull();
    expect(build().year).toBeNull();
    expect(line(build(), 'b', 'd')).not.toBeNull();
  });

  it('draws more photos as a larger face and a wider line', () => {
    const scene = build();
    expect(face(scene, 'a')!.r).toBeGreaterThan(face(scene, 'b')!.r);
    expect(line(scene, 'a', 'b')!.width).toBeGreaterThan(line(scene, 'a', 'c')!.width);
  });

  it('dims a link that is quiet for 3 years', () => {
    // 2019 seen from 2022 is quiet, and from the last year of the data too.
    const fresh = line(build({ moment: year(1) }), 'a', 'b')!.alpha;
    expect(line(build({ moment: year(2) }), 'a', 'b')!.alpha).toBeLessThan(fresh);
    expect(line(build(), 'a', 'b')!.alpha).toBeLessThan(line(build(), 'a', 'c')!.alpha);
  });

  it('dims the people who are not linked to a selected person', () => {
    const scene = build({ selection: { kind: 'person', id: 'c' } });
    expect(face(scene, 'c')!.ring).toBe(1);
    expect(face(scene, 'a')!.alpha).toBeGreaterThan(face(scene, 'd')!.alpha * 3);
    expect(line(scene, 'a', 'c')!.alpha).toBeGreaterThan(line(scene, 'a', 'b')!.alpha * 3);
  });

  it('draws the selected person over each other face', () => {
    for (const id of ['a', 'b', 'c']) {
      const ids = build({ selection: { kind: 'person', id } }).faceIds;
      expect(ids[ids.length - 1]).toBe(id);
    }
  });

  it('moves the faces of a selected link apart and dims the rest', () => {
    const selection: Selection = { kind: 'link', a: 'a', b: 'c' };
    const scene = build({ selection, unfold: 1 });
    const [top, bottom] = endpoints(393, 760);
    expect(face(scene, 'a')).toMatchObject({ x: top.x, y: Math.fround(top.y) });
    expect(face(scene, 'c')!.y).toBeCloseTo(bottom.y, 3);
    expect(face(scene, 'b')!.alpha).toBeLessThan(0.2);
    expect(scene.faceIds.slice(-2).sort()).toEqual(['a', 'c']);
    // A link of an earlier year can open a person who is not on screen yet.
    expect(face(build({ selection, unfold: 1, moment: year(0) }), 'c')).not.toBeNull();
  });

  it('stops the moving light with reduced motion, and stays inside its arrays', () => {
    expect(line(build({ motion: false }), 'a', 'b')!.speed).toBe(0);
    expect(line(build(), 'a', 'b')!.speed).toBeGreaterThan(0);
    const scene = build();
    expect(scene.faces).toHaveLength(scene.faceIds.length * FACE_FLOATS);
    expect(scene.links).toHaveLength(scene.linkIds.length * LINK_FLOATS);
    expect([...scene.faces, ...scene.links, ...scene.clouds, ...scene.stars].every(Number.isFinite)).toBe(true);
  });

  it('works with no people', () => {
    const scene = build({ data: { people: [], links: [] }, groups: new Map(), layout: new Map(), years: [] });
    expect(scene.faceIds).toEqual([]);
  });
});

describe('faces of a large library', () => {
  const ids = ['hub', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];
  const crowd = {
    people: ids.map((id, i) => person(id, i === 0 ? 6000 : 2400 - i * 250)),
    links: clique(ids),
  };
  const its = findGroups(crowd);
  const places = layoutGalaxy(crowd, its);
  const view = (camera: Camera, selection: Selection = { kind: 'none' }, width = 393, height = 760) =>
    build({
      data: crowd, groups: its, layout: places, years: [2020], camera, selection, width, height,
      slots: new Map(ids.map((id, i) => [id, i])),
    });
  /** The nearest two faces, as a share of the sum of their radii. */
  const nearest = (scene: Scene) => {
    const all = scene.faceIds.map((id) => face(scene, id)!);
    return Math.min(
      ...all.flatMap((a, i) => all.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y) / (a.r + b.r)))
    );
  };
  const turns = Array.from({ length: 32 }, (_, i) => (i / 32) * Math.PI * 2);

  it.each([[393, 760], [1280, 800]])('hides nobody behind another face at %i x %i', (width, height) => {
    for (const yaw of turns) {
      expect(nearest(view({ ...HOME, yaw }, undefined, width, height))).toBeGreaterThan(0.75);
      const hub = places.get('hub')!;
      const close = view({ ...HOME, yaw, zoom: 1.8, target: hub }, { kind: 'person', id: 'hub' }, width, height);
      expect(nearest(close)).toBeGreaterThan(0.75);
    }
  });

  it('moves each face smoothly while the galaxy turns', () => {
    let before = view(HOME);
    for (let yaw = HOME.yaw + 0.004; yaw < HOME.yaw + Math.PI * 2; yaw += 0.004) {
      const next = view({ ...HOME, yaw });
      for (const id of ids) {
        const [a, b] = [face(before, id)!, face(next, id)!];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(8);
      }
      before = next;
    }
  });

  it('limits the size of a face, and keeps more photos larger', () => {
    const sizes = [100, 2000, 20_000].map((photos) => {
      const own = { people: [person('x', photos), person('top', 20_000)], links: [] };
      const at = new Map<string, [number, number, number]>([['x', [0, 0, 0]], ['top', [0.8, 0, 0]]]);
      return face(build({ data: own, layout: at, groups: new Map(), years: [2020] }), 'x')!.r;
    });
    expect(sizes[2]).toBeLessThan(27);
    expect(sizes[1]).toBeGreaterThan(sizes[0] * 1.2);
    expect(sizes[2]).toBeGreaterThan(sizes[1] * 1.2);
  });

  it('puts a moved face at its new place, and the other faces give way', () => {
    // On top of the place of the hub.
    const target = places.get('hub')!;
    const scene = build({
      data: crowd, groups: its, layout: places, years: [2020], slots: new Map(), moved: { f8: target },
    });
    const at = project(target, HOME, 393, 760);
    expect(face(scene, 'f8')!.x).toBeCloseTo(at.x, 3);
    expect(face(scene, 'f8')!.y).toBeCloseTo(at.y, 3);
    expect(nearest(scene)).toBeGreaterThan(0.75);
  });
});

describe('moveOnScreen', () => {
  it('moves a point by screen pixels at the same depth', () => {
    const camera = { yaw: 1.1, pitch: -0.5, zoom: 1.6, target: [0.2, -0.1, 0.3] as [number, number, number] };
    const from: [number, number, number] = [0.4, 0.2, -0.3];
    const before = project(from, camera, 393, 760);
    const after = project(moveOnScreen(from, camera, 393, 760, 40, -25), camera, 393, 760);
    expect(after.x - before.x).toBeCloseTo(40, 6);
    expect(after.y - before.y).toBeCloseTo(-25, 6);
    expect(after.depth).toBeCloseTo(before.depth, 9);
  });
});

describe('pickAt', () => {
  const scene = build();
  const a = face(scene, 'a')!;
  const onLine = (from: string, to: string, t: number) => {
    const l = line(scene, from, to)!;
    const mix = (p: number, c: number, q: number) => (1 - t) ** 2 * p + 2 * (1 - t) * t * c + t * t * q;
    return [mix(l.ax, l.cx, l.bx), mix(l.ay, l.cy, l.by)] as const;
  };

  it('takes a face first, with a target of 22 px at least', () => {
    expect(pickAt(scene, a.x, a.y, { kind: 'none' })).toEqual({ kind: 'person', id: 'a' });
    expect(pickAt(scene, a.x + Math.max(21, a.r - 1), a.y, { kind: 'none' })).toMatchObject({ kind: 'person' });
  });

  it('takes a line near its curve, and nothing far away', () => {
    expect(pickAt(scene, ...onLine('a', 'b', 0.5), { kind: 'none' })).toEqual({ kind: 'link', a: 'a', b: 'b' });
    expect(pickAt(scene, -200, -200, { kind: 'none' })).toBeNull();
  });

  it('takes only the lines of a selected person', () => {
    const picked = pickAt(scene, ...onLine('a', 'b', 0.5), { kind: 'person', id: 'c' });
    expect(picked).not.toEqual({ kind: 'link', a: 'a', b: 'b' });
  });
});

describe('link view places', () => {
  it.each([[393, 760], [1280, 800]])('keeps 12 tiles apart and between the faces at %i x %i', (width, height) => {
    const [from, to] = endpoints(width, height);
    const tiles = tileSlots(width, height, 12);
    expect(tiles).toHaveLength(12);
    const tall = height > width;
    for (const [i, tile] of tiles.entries()) {
      expect(tall ? tile.y : tile.x).toBeGreaterThan(tall ? from.y : from.x);
      expect(tall ? tile.y : tile.x).toBeLessThan(tall ? to.y : to.x);
      for (const other of tiles.slice(i + 1))
        expect(Math.max(Math.abs(tile.x - other.x), Math.abs(tile.y - other.y))).toBeGreaterThanOrEqual(tile.size);
    }
    expect(tileSlots(width, height, 1)).toHaveLength(1);
  });
});
