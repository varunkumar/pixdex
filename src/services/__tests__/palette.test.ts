import { describe, expect, it } from 'vitest';
import { dominantColors } from '../palette';

/** RGBA pixels from a list of [r, g, b, count] runs. */
const pixels = (...runs: [number, number, number, number][]) =>
  Uint8ClampedArray.from(runs.flatMap(([r, g, b, n]) => Array.from({ length: n }, () => [r, g, b, 255]).flat()));

describe('dominantColors', () => {
  it('gives one swatch for a single color', () => {
    expect(dominantColors(pixels([255, 0, 0, 100]))).toEqual([{ hex: '#FF0000', name: 'Red', share: 1 }]);
  });

  it('sorts swatches by their share of the photo', () => {
    const [first, second] = dominantColors(pixels([255, 0, 0, 25], [0, 0, 255, 75]));
    expect(first).toMatchObject({ hex: '#0000FF', name: 'Blue', share: 0.75 });
    expect(second).toMatchObject({ hex: '#FF0000', share: 0.25 });
  });

  it('merges near-duplicate shades into one swatch', () => {
    expect(dominantColors(pixels([255, 0, 0, 50], [245, 10, 5, 50]))).toHaveLength(1);
  });

  it('names a grey photo Grey', () => {
    expect(dominantColors(pixels([128, 128, 128, 40]))).toEqual([{ hex: '#808080', name: 'Grey', share: 1 }]);
  });

  it('ignores transparent pixels and gives nothing for no pixels', () => {
    expect(dominantColors(new Uint8ClampedArray())).toEqual([]);
    expect(dominantColors(Uint8ClampedArray.from([10, 20, 30, 0]))).toEqual([]);
  });

  it('caps the number of swatches', () => {
    const many = pixels([255, 0, 0, 10], [0, 255, 0, 10], [0, 0, 255, 10], [255, 255, 0, 10]);
    expect(dominantColors(many, 2)).toHaveLength(2);
  });
});
