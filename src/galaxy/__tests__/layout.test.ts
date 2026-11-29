import { describe, expect, it } from 'vitest';
import { findGroups } from '../groups';
import { layoutGalaxy, MIN_GAP, type Point } from '../layout';
import { clique, person, TWO_GROUPS } from './fixtures';

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const radius = (p: Point) => Math.hypot(...p);
const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

describe('layoutGalaxy', () => {
  const places = layoutGalaxy(TWO_GROUPS, findGroups(TWO_GROUPS));
  const ids = TWO_GROUPS.people.map((p) => p.id);
  const linked = new Set(TWO_GROUPS.links.map((l) => [l.a, l.b].sort().join()));

  it('places each person inside radius 1', () => {
    expect([...places.keys()].sort()).toEqual([...ids].sort());
    for (const p of places.values()) expect(radius(p)).toBeLessThanOrEqual(1.000001);
  });

  it('gives the same places for another order of the same data', () => {
    const shuffled = { people: [...TWO_GROUPS.people].reverse(), links: [...TWO_GROUPS.links].reverse() };
    expect([...layoutGalaxy(shuffled, findGroups(shuffled))].sort()).toEqual([...places].sort());
  });

  it('puts linked people nearer than people with no link', () => {
    const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b]));
    const gaps = (isLinked: boolean) =>
      pairs.filter((p) => linked.has([...p].sort().join()) === isLinked).map(([a, b]) => distance(places.get(a)!, places.get(b)!));
    expect(mean(gaps(true))).toBeLessThan(mean(gaps(false)) * 0.6);
  });

  it('spreads the people of a group, so that their faces and links show', () => {
    const group = ['a1', 'a2', 'a3', 'a4', 'a5'];
    const gaps = group.flatMap((a, i) => group.slice(i + 1).map((b) => distance(places.get(a)!, places.get(b)!)));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.2);
    expect(mean(gaps)).toBeGreaterThanOrEqual(0.3);
  });

  it('keeps the groups apart from each other', () => {
    const middle = (prefix: string) =>
      [0, 1, 2].map((k) => mean(ids.filter((id) => id.startsWith(prefix)).map((id) => places.get(id)![k]))) as Point;
    const reach = (prefix: string) =>
      Math.max(...ids.filter((id) => id.startsWith(prefix)).map((id) => distance(places.get(id)!, middle(prefix))));
    expect(distance(middle('a'), middle('b'))).toBeGreaterThan(reach('a') + reach('b'));
  });

  it('puts lone stars outside each linked person', () => {
    const outer = Math.max(...ids.filter((id) => !id.startsWith('lone')).map((id) => radius(places.get(id)!)));
    for (const id of ['lone1', 'lone2']) expect(radius(places.get(id)!)).toBeGreaterThan(outer);
  });

  it('keeps faces apart, also for 100 people in one group', () => {
    const crowd = Array.from({ length: 100 }, (_, i) => `p${i}`);
    const data = { people: crowd.map((id) => person(id)), links: clique(crowd).slice(0, 600) };
    const out = [...layoutGalaxy(data, findGroups(data)).values()];
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) expect(distance(out[i], out[j])).toBeGreaterThanOrEqual(MIN_GAP * 0.99);
  });

  it('works with one person and with nobody', () => {
    expect(layoutGalaxy({ people: [person('a')], links: [] }, new Map([['a', -1]])).size).toBe(1);
    expect(layoutGalaxy({ people: [], links: [] }, new Map()).size).toBe(0);
  });
});
