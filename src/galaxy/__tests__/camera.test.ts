import { describe, expect, it } from 'vitest';
import { ease, HOME, orbit, project } from '../camera';

describe('galaxy camera', () => {
  it('puts the target in the middle and makes near things larger', () => {
    const middle = project([0, 0, 0], HOME, 400, 800);
    expect(middle.x).toBe(200);
    expect(middle.y).toBeCloseTo(800 * 0.47);
    const still = { ...HOME, yaw: 0, pitch: 0 };
    expect(project([0, 0, -0.5], still, 400, 800).scale).toBeGreaterThan(project([0, 0, 0.5], still, 400, 800).scale);
    expect(project([0.3, -0.2, 0.1], { ...HOME, target: [0.3, -0.2, 0.1] }, 400, 800).x).toBe(200);
  });

  it('keeps the whole galaxy on a phone and on a wide screen', () => {
    for (const [width, height] of [[393, 760], [1280, 800]])
      for (const point of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]] as const) {
        const p = project([...point], { ...HOME, yaw: 0, pitch: 0 }, width, height);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(height);
      }
  });

  it('turns slowly in a video, the same way each time', () => {
    expect(orbit(0, 30000)).toEqual(orbit(0, 30000));
    expect(orbit(15000, 30000).yaw).toBeGreaterThan(orbit(0, 30000).yaw);
    expect(orbit(15000, 30000).target).toEqual([0, 0, 0]);
  });

  it('moves a share of the way', () => {
    const to = { yaw: 1, pitch: 0.5, zoom: 2, target: [1, 0, 0] as [number, number, number] };
    expect(ease(HOME, to, 0)).toEqual(HOME);
    expect(ease(HOME, to, 1)).toEqual(to);
    expect(ease(HOME, to, 0.5).zoom).toBeCloseTo((HOME.zoom + 2) / 2);
  });
});
