import type { GalaxyData } from '../../types/api';

/** A person with `photos` photos, all in the given years. */
export const person = (id: string, photos = 10, years: [number, number][] = [[2020, photos]]) => ({ id, photos, years });

export const link = (a: string, b: string, photos = 5, years: [number, number][] = [[2020, photos]]) => ({ a, b, photos, years });

/** Every pair of `ids`. */
export const clique = (ids: string[], photos = 20) => ids.flatMap((a, i) => ids.slice(i + 1).map((b) => link(a, b, photos)));

const A = ['a1', 'a2', 'a3', 'a4', 'a5'];
const B = ['b1', 'b2', 'b3', 'b4', 'b5'];

/** Two groups of 5 with one weak bridge, a separate pair, and two people alone. */
export const TWO_GROUPS: GalaxyData = {
  people: [...A, ...B, 'c1', 'c2', 'lone1', 'lone2'].map((id) => person(id)),
  links: [...clique(A), ...clique(B), link('a1', 'b1', 2), link('c1', 'c2', 8)],
};
