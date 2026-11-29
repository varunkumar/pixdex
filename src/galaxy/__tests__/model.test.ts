import { describe, expect, it } from 'vitest';
import { closest, visibleData, yearsOf } from '../model';
import { link, person } from './fixtures';

const data = {
  people: [person('a', 9, [[2021, 4], [2019, 5]]), person('b', 6, [[2020, 6]]), person('c'), person('d'), person('e')],
  links: [link('a', 'b', 3), link('a', 'c', 9), link('d', 'a', 5), link('a', 'e', 2), link('b', 'c', 4)],
};

describe('visibleData', () => {
  it('drops an unknown person and each of its links', () => {
    const out = visibleData(data, new Set(['a', 'b', 'd', 'other']));
    expect(out.people.map((p) => p.id)).toEqual(['a', 'b', 'd']);
    expect(out.links.map((l) => [l.a, l.b])).toEqual([['a', 'b'], ['d', 'a']]);
  });
});

describe('yearsOf', () => {
  it('lists each year with a photo, oldest first', () => {
    expect(yearsOf(data)).toEqual([2019, 2020, 2021]);
    expect(yearsOf({ people: [person('a', 5, [])], links: [] })).toEqual([]);
  });
});

describe('closest', () => {
  it('gives the people with the most shared photos', () => {
    expect(closest(data, 'a')).toEqual(['c', 'd', 'b']);
    expect(closest(data, 'e')).toEqual(['a']);
    expect(closest(data, 'nobody')).toEqual([]);
  });
});
