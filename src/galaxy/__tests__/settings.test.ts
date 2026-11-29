import { beforeEach, describe, expect, it } from 'vitest';
import { readGalaxyShow, writeGalaxyShow } from '../settings';

describe('galaxy settings', () => {
  beforeEach(() => window.localStorage.clear());

  it('saves the choices of each viewer', () => {
    expect(readGalaxyShow('a@x')).toBeNull();
    writeGalaxyShow('a@x', { track: 'forever', yearMs: 3000 });
    writeGalaxyShow('b@x', { track: null, yearMs: 1000 });
    expect(readGalaxyShow('a@x')).toEqual({ track: 'forever', yearMs: 3000 });
  });

  it('limits the time and drops an unknown track', () => {
    window.localStorage.setItem('pixdex.galaxy.show', JSON.stringify({ 'a@x': { track: 'old', yearMs: 90000 }, 'b@x': { yearMs: 'x' } }));
    expect(readGalaxyShow('a@x')).toEqual({ track: null, yearMs: 5000 });
    expect(readGalaxyShow('b@x')).toEqual({ track: null, yearMs: 2000 });
  });

  it('survives broken storage', () => {
    window.localStorage.setItem('pixdex.galaxy.show', '{');
    expect(readGalaxyShow('a@x')).toBeNull();
  });
});
