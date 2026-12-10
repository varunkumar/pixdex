import { describe, expect, it } from 'vitest';
import golden from './colors.golden.json';
import { COLOR_NAMES, colorFromSlug, colorSlug, nameOf, oklch, paletteFromRgb } from './colors';

describe('paletteFromRgb', () => {
  for (const c of golden.cases) {
    it(`golden: ${c.name}`, () => {
      expect(paletteFromRgb(c.rgb, c.width, c.height)).toEqual(c.expected);
    });
  }

  it('reads RGBA the same as RGB', () => {
    for (const c of golden.cases) {
      const rgba: number[] = [];
      for (let i = 0; i < c.rgb.length; i += 3) rgba.push(c.rgb[i], c.rgb[i + 1], c.rgb[i + 2], 255);
      expect(paletteFromRgb(rgba, c.width, c.height, 4)).toEqual(c.expected);
    }
  });

  it('gives an empty list for an empty image', () => {
    expect(paletteFromRgb([], 0, 0)).toEqual([]);
  });

  it('keeps at most 3 names, each at least 10%', () => {
    for (const c of golden.cases) {
      const p = paletteFromRgb(c.rgb, c.width, c.height);
      expect(p.length).toBeLessThanOrEqual(3);
      for (const s of p) expect(s.share).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('names', () => {
  it('maps slugs both ways, case ignored', () => {
    expect(colorFromSlug('RED')).toBe('Red');
    expect(colorFromSlug(' grey ')).toBe('Grey');
    expect(colorFromSlug('mauve')).toBeNull();
    expect(COLOR_NAMES.map(colorSlug)).toContain('beige');
  });

  it('names sand Beige, dark sand Brown and a dim red Red', () => {
    expect(nameOf(...oklch(215, 190, 150))).toBe('Beige');
    expect(nameOf(...oklch(120, 80, 45))).toBe('Brown');
    expect(nameOf(...oklch(150, 20, 30))).toBe('Red');
    expect(nameOf(...oklch(240, 150, 190))).toBe('Pink');
  });
});
