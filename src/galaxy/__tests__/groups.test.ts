import { describe, expect, it } from 'vitest';
import { findGroups } from '../groups';
import { clique, link, person, TWO_GROUPS } from './fixtures';

describe('findGroups', () => {
  const groups = findGroups(TWO_GROUPS);
  const of = (ids: string[]) => new Set(ids.map((id) => groups.get(id)));

  it('splits two close groups that one weak link joins', () => {
    const a = of(['a1', 'a2', 'a3', 'a4', 'a5']);
    const b = of(['b1', 'b2', 'b3', 'b4', 'b5']);
    expect(a.size).toBe(1);
    expect(b.size).toBe(1);
    expect([...a][0]).not.toBe([...b][0]);
  });

  it('gives a separate pair its own group, after the larger groups', () => {
    expect(of(['c1', 'c2'])).toEqual(new Set([2]));
  });

  it('marks a person with no link as a lone star', () => {
    expect(groups.get('lone1')).toBe(-1);
    expect(groups.get('lone2')).toBe(-1);
  });

  it('numbers the largest group 0', () => {
    const data = {
      people: ['x', 'y', 'p', 'q', 'r', 's'].map((id) => person(id)),
      links: [link('x', 'y'), ...clique(['p', 'q', 'r', 's'])],
    };
    expect(findGroups(data).get('p')).toBe(0);
    expect(findGroups(data).get('x')).toBe(1);
  });

  it('gives the same answer for another order of the same data', () => {
    const shuffled = { people: [...TWO_GROUPS.people].reverse(), links: [...TWO_GROUPS.links].reverse() };
    expect([...findGroups(shuffled)].sort()).toEqual([...groups].sort());
  });
});
