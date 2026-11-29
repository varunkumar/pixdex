import { afterEach, describe, expect, it } from 'vitest';
import { readShow, writeShow } from '../settings';

const VIEWER = 'me@example.com';
afterEach(() => window.localStorage.clear());

describe('mosaic show settings', () => {
  it('keeps the track and the time for each viewer and set of people', () => {
    writeShow(VIEWER, ['b', 'a'], { track: 'forever', holds: { a: 9000, b: 4000 } }, 1);
    expect(readShow(VIEWER, ['a', 'b'])).toEqual({ track: 'forever', holds: { a: 9000, b: 4000 } });
    expect(readShow(VIEWER, ['a'])).toBeNull();
    expect(readShow('other@example.com', ['a', 'b'])).toBeNull();
  });

  it('keeps 20 sets at most', () => {
    for (let i = 0; i <= 20; i++) writeShow(VIEWER, [`p${i}`], { track: null, holds: {} }, i);
    expect(readShow(VIEWER, ['p0'])).toBeNull();
    expect(readShow(VIEWER, ['p20'])).toEqual({ track: null, holds: {} });
  });

  it('repairs bad values', () => {
    window.localStorage.setItem('pixdex.mosaic.show', `{"${VIEWER}|a":{"track":"polka","holds":{"a":99000,"b":"x"},"at":1}}`);
    expect(readShow(VIEWER, ['a'])).toEqual({ track: null, holds: { a: 15000 } });
    window.localStorage.setItem('pixdex.mosaic.show', `{"${VIEWER}|a":{"track":null,"at":1}}`);
    expect(readShow(VIEWER, ['a'])).toEqual({ track: null, holds: {} });
    window.localStorage.setItem('pixdex.mosaic.show', 'broken');
    expect(readShow(VIEWER, ['a'])).toBeNull();
  });
});
