import { random } from './random';

/** A candidate photo of the server: its date group, and its place by score in that group (1 is the best). */
export interface PoolPhoto {
  id: string;
  hash: string;
  bucket: number;
  rank: number;
}

/**
 * `count` photos of the pool for one seed, in the pool order (date order). The date groups take turns, so the show
 * covers the whole range; with fewer places than groups, evenly spaced groups take one. A better rank comes first
 * more often.
 */
export function pickPhotos(pool: readonly PoolPhoto[], count: number, seed: number): PoolPhoto[] {
  const groups = new Map<number, { photo: PoolPhoto; key: number }[]>();
  pool.forEach((photo, i) => {
    const group = groups.get(photo.bucket) ?? [];
    groups.set(photo.bucket, group);
    // A weighted draw: the larger key wins, and a poor rank makes the key small.
    group.push({ photo, key: Math.pow(random(seed, i), Math.sqrt(photo.rank)) });
  });
  const lists = [...groups.values()].map((group) => group.sort((a, b) => b.key - a.key));
  const taken = new Set<PoolPhoto>();
  const wanted = Math.min(count, pool.length);
  if (wanted < lists.length) {
    const step = lists.length / wanted;
    const start = random(seed, -1) * step;
    for (let i = 0; i < wanted; i++) taken.add(lists[Math.floor(start + i * step)][0].photo);
  } else {
    for (let turn = 0; taken.size < wanted; turn++)
      for (const list of lists) if (taken.size < wanted && turn < list.length) taken.add(list[turn].photo);
  }
  return pool.filter((photo) => taken.has(photo));
}
