import { afterEach, describe, expect, it } from 'vitest';
import { readShow, writeShow } from '../settings';

const VIEWER = 'me@example.com';
afterEach(() => window.localStorage.clear());

describe('mosaic show settings', () => {
  it('keeps the track and the time for each viewer and set of people', () => {
    writeShow(VIEWER, ['b', 'a'], { track: 'forever', hold: 9000 }, 1);
    expect(readShow(VIEWER, ['a', 'b'])).toEqual({ track: 'forever', hold: 9000 });
    expect(readShow(VIEWER, ['a'])).toBeNull();
    expect(readShow('other@example.com', ['a', 'b'])).toBeNull();
  });

  it('keeps 20 sets at most', () => {
    for (let i = 0; i <= 20; i++) writeShow(VIEWER, [`p${i}`], { track: null, hold: 5000 }, i);
    expect(readShow(VIEWER, ['p0'])).toBeNull();
    expect(readShow(VIEWER, ['p20'])).toEqual({ track: null, hold: 5000 });
  });

  it('repairs bad values', () => {
    window.localStorage.setItem('pixdex.mosaic.show', `{"${VIEWER}|a":{"track":"polka","hold":99000,"at":1}}`);
    expect(readShow(VIEWER, ['a'])).toEqual({ track: null, hold: 15000 });
    window.localStorage.setItem('pixdex.mosaic.show', 'broken');
    expect(readShow(VIEWER, ['a'])).toBeNull();
  });
});
