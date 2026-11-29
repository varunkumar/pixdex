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
    for (const seed of [0, 1, 500, 65535]) {
      const on = Array.from({ length: 600 }, (_, i) => i / 100).filter((s) => shimmerAt(s, Infinity, seed).sweep >= 0);
      // One unbroken pass that ends by 3 s.
      expect(on[on.length - 1] - on[0]).toBeCloseTo((on.length - 1) / 100);
      expect(on[0]).toBeGreaterThanOrEqual(0.4);
      expect(on[on.length - 1]).toBeLessThanOrEqual(3);
    }
    expect(shimmerAt(60)).toMatchObject({ amount: 1, clock: 60, sweep: -1 });
  });

  it('takes the speed, direction and tiles of each pass from its seed', () => {
    const passes = Array.from({ length: 40 }, (_, seed) => {
      const on = Array.from({ length: 400 }, (_, i) => i / 100).filter((s) => shimmerAt(s, Infinity, seed).sweep >= 0);
      return { length: on[on.length - 1] - on[0], heading: shimmerAt(0, Infinity, seed).heading };
    });
    const lengths = passes.map((p) => p.length);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeGreaterThan(0.9);
    // All four quarters of the circle.
    expect(new Set(passes.map((p) => Math.floor(p.heading / (Math.PI / 2))))).toEqual(new Set([0, 1, 2, 3]));
    expect(shimmerAt(2, 1, 7)).toEqual(shimmerAt(2, 1, 7));
    expect(shimmerAt(2, 1, 7).seed).toBe(7);
  });

  it('follows the show time in a video: only a held face, with the time of that face', () => {
    expect(shimmerOfShow(1000, 2, 5000)).toEqual(NO_SHIMMER);
    expect(shimmerOfShow(holdStart(0) + 6000, 2, 5000)).toEqual(NO_SHIMMER);
    const lit = shimmerOfShow(holdStart(1, [3000, 8000]) + 1900, 2, [3000, 8000], 40);
    expect(lit).toEqual(shimmerAt(1.9, 6.1, lit.seed));
    // Each face of a video has its own pattern, and each video another.
    expect(shimmerOfShow(holdStart(0) + 1900, 2, 5000, 40).seed).not.toBe(shimmerOfShow(holdStart(1) + 1900, 2, 5000, 40).seed);
    expect(shimmerOfShow(holdStart(0) + 1900, 2, 5000, 41).seed).not.toBe(shimmerOfShow(holdStart(0) + 1900, 2, 5000, 40).seed);
    // One face never moves, so its shimmer stays.
    expect(shimmerOfShow(holdStart(0) + 4900, 1, 5000).amount).toBe(1);
  });
});
