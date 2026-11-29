import { describe, expect, it } from 'vitest';
import { NO_SHIMMER, shimmerAt, shimmerOfShow } from '../shimmer';
import { holdStart } from '../timeline';

describe('mosaic shimmer', () => {
  it('fades in at the start of a still face, and out before it moves', () => {
    expect(shimmerAt(0).amount).toBe(0);
    expect(shimmerAt(0.3).amount).toBeCloseTo(0.5);
    expect(shimmerAt(3).amount).toBe(1);
    expect(shimmerAt(4.7, 0.3).amount).toBeCloseTo(0.5);
    expect(shimmerAt(5, -1).amount).toBe(0);
  });

  it('sweeps once, and twinkles for as long as the face is still', () => {
    expect(shimmerAt(1.9).sweep).toBeCloseTo(0.5);
    expect([shimmerAt(0.5).sweep, shimmerAt(3.5).sweep, shimmerAt(60).sweep]).toEqual([-1, -1, -1]);
    expect(shimmerAt(60)).toMatchObject({ amount: 1, clock: 60 });
  });

  it('follows the show time in a video: only a held face, with the time of that face', () => {
    expect(shimmerOfShow(1000, 2, 5000)).toEqual(NO_SHIMMER);
    expect(shimmerOfShow(holdStart(0) + 6000, 2, 5000)).toEqual(NO_SHIMMER);
    expect(shimmerOfShow(holdStart(1, [3000, 8000]) + 1900, 2, [3000, 8000])).toEqual(shimmerAt(1.9, 6.1));
    // One face never moves, so its shimmer stays.
    expect(shimmerOfShow(holdStart(0) + 4900, 1, 5000).amount).toBe(1);
  });
});
