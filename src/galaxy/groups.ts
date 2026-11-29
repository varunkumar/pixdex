import type { GalaxyData } from '../types/api';

const MAX_PASSES = 20;

/**
 * Groups of people who share many photos: greedy moves of one person at a time while the modularity grows. People are
 * visited in id order, so the same data gives the same groups. 0 is the largest group; -1 is a person with no link.
 */
export function findGroups(data: GalaxyData): Map<string, number> {
  const ids = data.people.map((p) => p.id).sort();
  const near = new Map<string, Map<string, number>>(ids.map((id) => [id, new Map()]));
  let total = 0;
  for (const { a, b, photos } of data.links) {
    if (!near.has(a) || !near.has(b)) continue;
    near.get(a)!.set(b, photos);
    near.get(b)!.set(a, photos);
    total += 2 * photos;
  }
  const degree = new Map(ids.map((id) => [id, [...near.get(id)!.values()].reduce((sum, w) => sum + w, 0)]));
  const group = new Map(ids.map((id) => [id, id]));
  /** The sum of the degrees in each group. */
  const weight = new Map(degree);

  for (let pass = 0, moved = true; moved && pass < MAX_PASSES; pass++) {
    moved = false;
    for (const id of ids) {
      const own = group.get(id)!;
      const k = degree.get(id)!;
      if (k === 0) continue;
      weight.set(own, weight.get(own)! - k);
      const shared = new Map<string, number>();
      for (const [other, w] of near.get(id)!) shared.set(group.get(other)!, (shared.get(group.get(other)!) ?? 0) + w);
      const gain = (g: string) => (shared.get(g) ?? 0) - (weight.get(g)! * k) / total;
      let best = own;
      for (const g of [...shared.keys()].sort()) if (gain(g) > gain(best) + 1e-9) best = g;
      weight.set(best, weight.get(best)! + k);
      group.set(id, best);
      if (best !== own) moved = true;
    }
  }

  const members = new Map<string, string[]>();
  for (const id of ids) {
    if (degree.get(id) === 0) continue;
    const g = group.get(id)!;
    members.set(g, [...(members.get(g) ?? []), id]);
  }
  const ordered = [...members.values()].sort((x, y) => y.length - x.length || x[0].localeCompare(y[0]));
  const out = new Map(ids.map((id) => [id, -1]));
  ordered.forEach((list, index) => list.forEach((id) => out.set(id, index)));
  return out;
}
