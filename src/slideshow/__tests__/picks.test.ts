import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PICKS, readPicks, togglePick, writePicks } from '../picks';

const pick = (n: number) => ({ id: `p${n}`, hash: `h${n}` });
const many = (count: number) => Array.from({ length: count }, (_, i) => pick(i));
const KEY = 'pixdex.slideshow.picks';

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('slideshow picks', () => {
  it('keeps the picks in order for each viewer and album', () => {
    writePicks('a@x', 'Trip', [pick(2), pick(1)]);
    writePicks('b@x', 'Trip', [pick(3)]);
    writePicks('a@x', 'Home', [pick(4)]);
    expect(readPicks('a@x', 'Trip')).toEqual([pick(2), pick(1)]);
    expect(readPicks('b@x', 'Trip')).toEqual([pick(3)]);
    expect(readPicks('a@x', 'Home')).toEqual([pick(4)]);
    expect(readPicks('b@x', 'Home')).toEqual([]);
  });

  it('takes no album or viewer name for a built-in property', () => {
    expect(readPicks('constructor', '__proto__')).toEqual([]);
    writePicks('constructor', '__proto__', [pick(1)]);
    expect(readPicks('constructor', '__proto__')).toEqual([pick(1)]);
  });

  it.each(['no json', '"text"', '{"a@x":{"Trip":"no list"}}', '{"a@x":null}', 'null'])('reads nothing from %s', (stored) => {
    window.localStorage.setItem(KEY, stored);
    expect(readPicks('a@x', 'Trip')).toEqual([]);
  });

  it('drops bad and double entries and keeps 20 at most', () => {
    const stored = [pick(0), pick(0), { id: 1, hash: 'h' }, { id: 'x' }, null, ...many(30)];
    window.localStorage.setItem(KEY, JSON.stringify({ 'a@x': { Trip: stored } }));
    expect(readPicks('a@x', 'Trip')).toEqual(many(MAX_PICKS));
  });

  it('removes an album with no picks', () => {
    writePicks('a@x', 'Trip', [pick(1)]);
    writePicks('a@x', 'Trip', []);
    expect(JSON.parse(window.localStorage.getItem(KEY)!)['a@x']).toEqual({});
  });

  it('keeps the picks in memory when the storage fails', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => writePicks('a@x', 'Full', [pick(1)])).not.toThrow();
    expect(readPicks('a@x', 'Full')).toEqual([pick(1)]);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readPicks('a@x', 'Full')).toEqual([pick(1)]);
  });

  it('adds and removes a pick, and adds none after 20', () => {
    expect(togglePick([pick(1)], pick(2))).toEqual([pick(1), pick(2)]);
    expect(togglePick([pick(1), pick(2)], pick(1))).toEqual([pick(2)]);
    expect(togglePick(many(MAX_PICKS), pick(50))).toEqual(many(MAX_PICKS));
    expect(togglePick(many(MAX_PICKS), pick(0))).toHaveLength(MAX_PICKS - 1);
  });
});
