/** One dominant color of a photo: `share` is its part of the visible pixels (0 to 1). */
export interface Swatch {
  hex: string;
  name: string;
  share: number;
}

type Rgb = readonly [number, number, number];

// A small fixed list: a swatch gets the name of the nearest entry.
const NAMES: readonly (readonly [string, Rgb])[] = [
  ['Red', [220, 40, 40]],
  ['Maroon', [120, 25, 40]],
  ['Orange', [240, 140, 30]],
  ['Yellow', [240, 215, 50]],
  ['Olive', [110, 120, 40]],
  ['Green', [60, 170, 70]],
  ['Teal', [20, 150, 150]],
  ['Light blue', [140, 200, 235]],
  ['Blue', [50, 100, 220]],
  ['Navy', [25, 40, 100]],
  ['Purple', [130, 60, 170]],
  ['Lavender', [190, 170, 225]],
  ['Pink', [235, 130, 175]],
  ['Brown', [120, 75, 40]],
  ['Beige', [220, 200, 160]],
  ['Black', [15, 15, 15]],
  ['White', [245, 245, 245]],
  ['Grey', [128, 128, 128]],
];

/** Two colors closer than this (RGB distance) count as one swatch. */
const MERGE_DISTANCE = 56;
const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const colorName = (rgb: Rgb) =>
  NAMES.reduce((best, entry) => (distance(rgb, entry[1]) < distance(rgb, best[1]) ? entry : best))[0];
const toHex = (rgb: Rgb) =>
  `#${rgb
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;

/** The most common colors in RGBA pixel data, biggest first. Transparent pixels do not count. */
export function dominantColors(rgba: Uint8ClampedArray, max = 5): Swatch[] {
  // Count the pixels in coarse buckets (4 bits for each channel), keeping the exact sums for the average.
  const buckets = new Map<number, { sum: [number, number, number]; count: number }>();
  let visible = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    visible++;
    const key = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4);
    const bucket = buckets.get(key) ?? { sum: [0, 0, 0], count: 0 };
    bucket.sum[0] += rgba[i];
    bucket.sum[1] += rgba[i + 1];
    bucket.sum[2] += rgba[i + 2];
    bucket.count++;
    buckets.set(key, bucket);
  }
  if (visible === 0) return [];

  // Merge near buckets, biggest first, so a big bucket decides the color of its cluster.
  const clusters: { sum: [number, number, number]; count: number; center: Rgb }[] = [];
  for (const b of [...buckets.values()].sort((x, y) => y.count - x.count)) {
    const center: Rgb = [b.sum[0] / b.count, b.sum[1] / b.count, b.sum[2] / b.count];
    const near = clusters.find((c) => distance(c.center, center) < MERGE_DISTANCE);
    if (near) {
      for (let c = 0; c < 3; c++) near.sum[c] += b.sum[c];
      near.count += b.count;
    } else {
      clusters.push({ sum: [...b.sum], count: b.count, center });
    }
  }

  return clusters
    .sort((a, b) => b.count - a.count)
    .slice(0, max)
    .map((c) => {
      const rgb = c.sum.map((s) => Math.round(s / c.count)) as unknown as Rgb;
      return { hex: toHex(rgb), name: colorName(rgb), share: c.count / visible };
    });
}

const SAMPLE = 32;

/** Reads the dominant colors of an image from the browser. Gives an empty list when the image cannot be read. */
export function loadPalette(src: string): Promise<Swatch[]> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE;
        canvas.height = SAMPLE;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return resolve([]);
        context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
        resolve(dominantColors(context.getImageData(0, 0, SAMPLE, SAMPLE).data));
      } catch {
        resolve([]);
      }
    };
    image.onerror = () => resolve([]);
    image.src = src;
  });
}
