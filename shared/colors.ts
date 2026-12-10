// Dominant colors of a photo, by name. One home for the method: the agent, the Worker (names only) and the browser
// import this file, and the iPhone app has a Swift copy (Palette.swift). shared/colors.golden.json keeps them in step.
// The method and its reasons: docs/agents/colors.md.

export const COLOR_NAMES = [
  'Red',
  'Orange',
  'Yellow',
  'Green',
  'Teal',
  'Blue',
  'Purple',
  'Pink',
  'Brown',
  'Beige',
  'White',
  'Grey',
  'Black',
] as const;

export type ColorName = (typeof COLOR_NAMES)[number];

/** Change it when the method changes: photos with another version are pending for `backfill-colors`. */
export const PALETTE_VERSION = 1;
/** The thumbnail is resized to this many pixels on each side (aspect ratio not kept) before the count. */
export const PALETTE_SAMPLE = 64;
export const MAX_PALETTE_COLORS = 3;
/** A name needs at least this share (whole percent) to count as dominant. */
export const MIN_SHARE = 10;

/** One dominant color: `share` is its weighted part of the photo, a whole percent (10 to 100). */
export interface PaletteColor {
  name: ColorName;
  hex: string;
  share: number;
}

export const colorSlug = (name: ColorName): string => name.toLowerCase();

const BY_SLUG = new Map<string, ColorName>(COLOR_NAMES.map((n) => [colorSlug(n), n]));

/** The color name for a URL or stored value (case ignored), or null for an unknown one. */
export function colorFromSlug(slug: string): ColorName | null {
  return BY_SLUG.get(slug.trim().toLowerCase()) ?? null;
}

const linear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** sRGB (0 to 255) to OKLCH: L 0 to 1, C about 0 to 0.37, h in degrees 0 to 360. */
export function oklch(r: number, g: number, b: number): [number, number, number] {
  const R = linear(r);
  const G = linear(g);
  const B = linear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  let h = (Math.atan2(Bb, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return [L, Math.hypot(A, Bb), h];
}

/** The name of one OKLCH color. The first rule that applies wins. */
export function nameOf(L: number, C: number, h: number): ColorName {
  if (L < 0.25) return 'Black';
  if (C < 0.035) return L > 0.9 ? 'White' : L < 0.35 ? 'Black' : 'Grey';
  if (h >= 30 && h < 100 && C < 0.13) return L > 0.72 ? 'Beige' : 'Brown';
  if (h < 12 || h >= 345) return L > 0.68 ? 'Pink' : 'Red';
  if (h < 45) return 'Red';
  if (h < 75) return 'Orange';
  if (h < 115) return 'Yellow';
  if (h < 170) return 'Green';
  if (h < 215) return 'Teal';
  if (h < 280) return 'Blue';
  if (h < 320) return 'Purple';
  return 'Pink';
}

const hex2 = (v: number) => Math.round(v).toString(16).padStart(2, '0').toUpperCase();

/**
 * The dominant colors of an image, biggest first: at most 3 names with a share of at least 10%.
 * Each pixel gets a name (OKLCH rules) and a weight: vivid pixels count more than neutral ones
 * (`0.15 + min(1, C / 0.15)^2 * 2`), and the center counts up to twice as much as the corners. The hex of a
 * name is the weighted mean of its pixels. `channels` is 3 (RGB) or 4 (RGBA; alpha is ignored).
 * Cost: one pass, 4,096 pixels for the usual 64 x 64 sample.
 */
export function paletteFromRgb(rgb: ArrayLike<number>, width: number, height: number, channels = 3): PaletteColor[] {
  const weight = new Array<number>(COLOR_NAMES.length).fill(0);
  const sums = COLOR_NAMES.map(() => [0, 0, 0]);
  let total = 0;
  for (let y = 0; y < height; y++) {
    const fy = height > 1 ? y / (height - 1) : 0.5;
    for (let x = 0; x < width; x++) {
      const fx = width > 1 ? x / (width - 1) : 0.5;
      const i = (y * width + x) * channels;
      const r = rgb[i];
      const g = rgb[i + 1];
      const b = rgb[i + 2];
      const [L, C, h] = oklch(r, g, b);
      const center = 1 - 0.5 * Math.min(1, Math.hypot(fx - 0.5, fy - 0.5) / 0.7071);
      const w = (0.15 + Math.min(1, C / 0.15) ** 2 * 2) * center;
      const n = COLOR_NAMES.indexOf(nameOf(L, C, h));
      weight[n] += w;
      sums[n][0] += r * w;
      sums[n][1] += g * w;
      sums[n][2] += b * w;
      total += w;
    }
  }
  if (total === 0) return [];
  return COLOR_NAMES.map((name, n) => ({ name, n, share: Math.round((weight[n] / total) * 100) }))
    .filter((c) => c.share >= MIN_SHARE)
    .sort((a, b) => b.share - a.share || a.n - b.n)
    .slice(0, MAX_PALETTE_COLORS)
    .map(({ name, n, share }) => ({
      name,
      share,
      hex: `#${sums[n].map((s) => hex2(s / weight[n])).join('')}`,
    }));
}
