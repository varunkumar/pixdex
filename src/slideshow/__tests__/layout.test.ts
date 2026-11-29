import { describe, expect, it } from 'vitest';
import { INTRO_MS } from '../../mosaic/timeline';
import { buildFrame, visiblePhotos } from '../layout';
import { photoAt } from '../layout/hit';
import { LOOKS, type Look, type Sprite } from '../layout/types';
import { SCENE_MS, showMs } from '../timeline';

const aspect = (i: number) => [1.5, 0.667, 1, 1.333, 2.4][i % 5];
const SHAPES = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'upright', width: 1080, height: 2340 },
  { name: 'ultrawide', width: 2560, height: 1080 },
];
const frame = (look: Look, t: number, shape = SHAPES[0], o: { photos?: number; motion?: boolean; seed?: number } = {}) => {
  const photos = o.photos ?? 40;
  return buildFrame({
    look, seed: o.seed ?? 5, t, scenes: Math.ceil(photos / 10), photos, aspect,
    width: shape.width, height: shape.height, motion: o.motion ?? true,
  });
};
/** The photo sprites that show a photo, without the soft pictures behind. */
const cards = (sprites: Sprite[]) => sprites.filter((s) => s.kind === 'photo' && s.blur < 2.5);
const onScreen = (s: Sprite, shape: { width: number; height: number }) =>
  s.x > 0 && s.x < shape.width && s.y > 0 && s.y < shape.height;

describe('visiblePhotos', () => {
  it('lists the photos of the scene before, the scene and the next one', () => {
    expect(visiblePhotos(0, 4, 40)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(visiblePhotos(INTRO_MS + 2.5 * SCENE_MS, 4, 40)).toEqual(Array.from({ length: 30 }, (_, i) => i + 10));
    expect(visiblePhotos(showMs(4), 4, 33)).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]);
  });
});

describe.each(LOOKS.map((l) => l.id))('look %s', (look) => {
  describe.each(SHAPES)('on a $name screen', (shape) => {
    const times = Array.from({ length: Math.ceil(showMs(4) / 50) + 1 }, (_, i) => Math.min(showMs(4), i * 50));
    const frames = times.map((t) => frame(look, t, shape));

    it('repeats for the same input', () => {
      expect(frame(look, 9000, shape)).toEqual(frame(look, 9000, shape));
      expect(frame(look, 9000, shape, { seed: 6 })).not.toEqual(frame(look, 9000, shape));
    });

    it('draws only photos of the loaded scenes', () => {
      frames.forEach((f, i) => {
        const loaded = new Set(visiblePhotos(times[i], 4, 40));
        for (const s of f.sprites) {
          if (s.kind === 'photo') expect(loaded.has(s.photo)).toBe(true);
          for (const value of [s.x, s.y, s.w, s.h, s.alpha, s.angle]) expect(Number.isFinite(value)).toBe(true);
        }
      });
    });

    it('shows each photo clearly at some moment', () => {
      const seen = new Set<number>();
      for (const f of frames)
        for (const s of cards(f.sprites)) if (s.alpha > 0.8 && onScreen(s, shape)) seen.add(s.photo);
      expect(seen.size).toBe(40);
    });

    it('moves each photo without a jump', () => {
      for (let t = 0; t < showMs(4); t += 16) {
        const next = new Map(cards(frame(look, t + 16, shape).sprites).map((s) => [s.photo, s]));
        for (const s of cards(frame(look, t, shape).sprites)) {
          const after = next.get(s.photo);
          if (!after || s.alpha < 0.05 || after.alpha < 0.05) continue;
          expect(Math.hypot(after.x - s.x, after.y - s.y)).toBeLessThan(80);
          expect(Math.abs(after.alpha - s.alpha)).toBeLessThan(0.2);
        }
      }
    });

    it('shows no photo twice', () => {
      for (const f of frames) {
        const shown = cards(f.sprites).map((s) => s.photo);
        expect(new Set(shown).size).toBe(shown.length);
      }
    });

    it('fills the screen in the middle of a scene', () => {
      const shown = cards(frame(look, INTRO_MS + 1.7 * SCENE_MS, shape).sprites).filter((s) => s.alpha > 0.8 && onScreen(s, shape));
      expect(shown.length).toBeGreaterThanOrEqual(3);
    });

    it('has photos on screen soon after the start', () => {
      const shown = cards(frame(look, 2200, shape).sprites).filter((s) => s.alpha > 0.8 && onScreen(s, shape));
      expect(shown.length).toBeGreaterThanOrEqual(2);
    });

    it('keeps the end on screen', () => {
      const shown = cards(frame(look, showMs(4), shape).sprites).filter((s) => s.alpha > 0.8 && onScreen(s, shape));
      expect(shown.length).toBeGreaterThanOrEqual(3);
    });
  });

  it('limits the width of a photo on a wide screen', () => {
    for (let t = 0; t <= showMs(4); t += 100)
      for (const s of cards(frame(look, t).sprites)) expect(s.w).toBeLessThanOrEqual(700);
  });

  it('shows 6 sharp photos or fewer on an upright screen', () => {
    for (let t = 0; t <= showMs(4); t += 100) {
      const sharp = cards(frame(look, t, SHAPES[1]).sprites).filter(
        (s) => s.alpha > 0.8 && s.blur < 0.5 && onScreen(s, SHAPES[1])
      );
      expect(sharp.length).toBeLessThanOrEqual(6);
    }
  });

  it('is still without motion', () => {
    const t = INTRO_MS + 1.25 * SCENE_MS;
    const still = frame(look, t, SHAPES[0], { motion: false });
    expect(still.seconds).toBe(0);
    expect(cards(still.sprites).filter((s) => s.alpha > 0.8).length).toBeGreaterThanOrEqual(3);
  });

  it('works with a short last scene', () => {
    const f = frame(look, showMs(2), SHAPES[0], { photos: 12 });
    expect(cards(f.sprites).length).toBeGreaterThan(0);
  });
});

describe('photoAt', () => {
  const sprite = (photo: number, o: Partial<Sprite> = {}): Sprite => ({
    kind: 'photo', photo, x: 100, y: 100, w: 100, h: 40, angle: 0, radius: 0, border: 0, alpha: 1, blur: 0,
    glow: 0, shadow: 0, colour: [1, 1, 1], ...o,
  });
  const at = (sprites: Sprite[], x: number, y: number) => photoAt({ width: 200, height: 200, seconds: 0, scroll: [0, 0], sprites }, x, y);

  it('takes the top photo, and follows its angle', () => {
    expect(at([sprite(1), sprite(2)], 100, 100)).toBe(2);
    expect(at([sprite(1, { angle: Math.PI / 2 })], 100, 140)).toBe(1);
    expect(at([sprite(1, { angle: Math.PI / 2 })], 140, 100)).toBeNull();
  });

  it('skips faint, soft and other shapes', () => {
    expect(at([sprite(1), sprite(2, { alpha: 0.2 }), sprite(3, { blur: 4 }), sprite(-1, { kind: 'panel' })], 100, 100)).toBe(1);
  });
});
