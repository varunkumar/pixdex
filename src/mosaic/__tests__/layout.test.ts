import { describe, expect, it } from 'vitest';
import { arrange, averageColor, colorsFromPixels, gridFor, portraitCut, tileColor, type Rgb, type TileColor } from '../layout';

const target = (side: number) =>
  Array.from({ length: side * side }, (_, i): Rgb => {
    const v = Math.round((i / (side * side - 1)) * 255);
    return [v, v, v];
  });
const solid = (rgb: Rgb): TileColor => ({ mean: rgb, main: [{ rgb, share: 1 }] });
const greys = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const v = (i * 97) % 256;
    return solid([v, v, v]);
  });
const RED: Rgb = [190, 60, 50];
const BLUE: Rgb = [40, 110, 200];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('mosaic layout', () => {
  it('picks the grid from the width', () => {
    expect(gridFor(699)).toBe(64);
    expect(gridFor(700)).toBe(100);
  });

  it('reads one colour for each pixel, and the average colour', () => {
    const rgba = new Uint8ClampedArray([10, 20, 30, 255, 30, 40, 50, 255]);
    expect(colorsFromPixels(rgba)).toEqual([[10, 20, 30], [30, 40, 50]]);
    expect(averageColor(rgba)).toEqual([20, 30, 40]);
  });

  it('fills each cell once, with the cell colour as tint', () => {
    const tiles = arrange(range(400), greys(400), target(56), 56);
    expect(new Set(tiles.map((t) => t.cell)).size).toBe(3136);
    for (const t of tiles) expect(t.tint).toEqual(target(56)[t.cell]);
  });

  it('shares the cells between photos that fit equally well', () => {
    const tiles = arrange(range(100), range(100).map(() => solid([128, 128, 128])), target(56), 56);
    const counts = range(100).map((p) => tiles.filter((t) => t.photo === p).length);
    expect(Math.min(...counts)).toBeGreaterThan(20);
    expect(Math.max(...counts)).toBeLessThan(45);
  });

  it('keeps a photo out of cells of another colour with the same brightness', () => {
    const half = range(40 * 40).map((i): Rgb => (i % 40 < 20 ? RED : BLUE));
    const colors = range(40).map((p) => solid(p % 2 ? RED : BLUE));
    for (const t of arrange(range(40), colors, half, 40)) expect(colors[t.photo].mean).toEqual(t.tint);
  });

  it('uses a photo that fits no cell much less than the others', () => {
    const colors = range(50).map((p) => solid(p === 0 ? BLUE : RED));
    const tiles = arrange(range(50), colors, range(1600).map(() => RED), 40);
    expect(tiles.filter((t) => t.photo === 0)).toHaveLength(0);
  });

  it('prefers a photo of one colour to a mix that has the same average', () => {
    const plain = solid([128, 128, 128]);
    const mixed: TileColor = { mean: [128, 128, 128], main: [{ rgb: RED, share: 0.5 }, { rgb: BLUE, share: 0.5 }] };
    const colors = range(20).map((p) => (p < 10 ? plain : mixed));
    const tiles = arrange(range(20), colors, range(1600).map((): Rgb => [128, 128, 128]), 40);
    expect(tiles.filter((t) => t.photo < 10).length).toBeGreaterThan(1000);
  });

  it('reads the mean and the dominant colours of a tile', () => {
    const rgba = new Uint8ClampedArray(64 * 64 * 4).map((_, i) => [190, 60, 50, 255][i % 4]);
    const color = tileColor(rgba, 64);
    expect(color.mean).toEqual(RED);
    expect(color.main).toEqual([{ rgb: RED, share: 1 }]);
  });

  it('puts dark photos in dark cells', () => {
    const colors = greys(400);
    const byCell = arrange(range(400), colors, target(56), 56).sort((a, b) => a.cell - b.cell);
    const quarter = byCell.length / 4;
    expect(mean(byCell.slice(0, quarter).map((t) => colors[t.photo].mean[0]))).toBeLessThan(100);
    expect(mean(byCell.slice(-quarter).map((t) => colors[t.photo].mean[0]))).toBeGreaterThan(155);
  });

  it.each([400, 12])('rarely puts one of %i photos next to itself', (n) => {
    const side = 56;
    const photos: number[] = [];
    for (const t of arrange(range(n), greys(n), target(side), side)) photos[t.cell] = t.photo;
    let pairs = 0;
    let same = 0;
    for (let i = 0; i < side * side; i++) {
      for (const next of [i % side < side - 1 ? i + 1 : -1, i + side < side * side ? i + side : -1]) {
        if (next < 0) continue;
        pairs += 1;
        same += Number(photos[i] === photos[next]);
      }
    }
    expect(same / pairs).toBeLessThan(0.02);
  });

  it('gives the same layout for the same input', () => {
    expect(arrange(range(50), greys(50), target(40), 40)).toEqual(arrange(range(50), greys(50), target(40), 40));
  });

  it('uses grey for a photo that still loads', () => {
    expect(arrange([0, 1], [null, null], target(40), 40)).toHaveLength(1600);
  });

  it('works with one photo', () => {
    const tiles = arrange([7], greys(8), target(40), 40);
    expect(tiles).toHaveLength(1600);
    expect(new Set(tiles.map((t) => t.cell)).size).toBe(1600);
    expect(tiles.every((t) => t.photo === 7)).toBe(true);
  });

  it('returns nothing without photos', () => {
    expect(arrange([], [], target(40), 40)).toEqual([]);
  });

  it('cuts a square around the face and keeps it inside', () => {
    expect(portraitCut({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, 400, 300)).toEqual({ x: 136, y: 86, side: 128 });
    expect(portraitCut({ x: 0, y: 0, w: 1, h: 1 }, 400, 300)).toEqual({ x: 50, y: 0, side: 300 });
  });
});
