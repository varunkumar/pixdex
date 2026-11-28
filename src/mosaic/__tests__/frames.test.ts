import { describe, expect, it } from 'vitest';
import { buildMove, shotOf } from '../frames';
import type { TileInstance } from '../layout';
import { SPREAD, TILE_FLOATS } from '../shader';

const SIDE = 4;
const layout = (cellOf: (i: number) => number, photoOf: (i: number) => number, tint: number): TileInstance[] =>
  Array.from({ length: SIDE * SIDE }, (_, i) => ({ cell: cellOf(i), photo: photoOf(i), tint: [tint, tint, tint] }));
const a = layout((i) => i, (i) => i, 0);
const b = layout((i) => SIDE * SIDE - 1 - i, (i) => i + 100, 255);
const tile = (data: Float32Array, i: number) => [...data.slice(i * TILE_FLOATS, (i + 1) * TILE_FLOATS)];

describe('mosaic frames', () => {
  it('turns each moment into one shot', () => {
    expect(shotOf({ kind: 'intro', progress: 0.25 })).toEqual({ from: null, to: 0, kind: 'intro', progress: 0.25 });
    expect(shotOf({ kind: 'hold', face: 2 })).toEqual({ from: 2, to: 2, kind: 'morph', progress: 1 });
    expect(shotOf({ kind: 'move', from: 2, to: 0, progress: 0.5 })).toEqual({ from: 2, to: 0, kind: 'morph', progress: 0.5 });
  });

  it('moves each tile from its cell to its next cell, with both tints', () => {
    const data = buildMove(a, b, 'morph', SIDE);
    expect(data).toHaveLength(SIDE * SIDE * TILE_FLOATS);
    // Instance 1: cell 1 is (1, 0). Cell 14 is (2, 3).
    // An instance keeps its photo from face to face.
    expect(tile(data, 1).slice(0, 12)).toEqual([1, 0, 2, 3, 0, 0, 0, 1, 1, 1, 101, 101]);
    expect(tile(data, 1)[12]).toBeGreaterThanOrEqual(0);
    expect(tile(data, 1)[12]).toBeLessThanOrEqual(0.7);
    expect(Math.abs(tile(data, 1)[13])).toBeLessThanOrEqual(0.175);
  });

  it('flies in from a ring outside the board, whatever the window', () => {
    const data = buildMove(null, a, 'intro', SIDE);
    for (let i = 0; i < SIDE * SIDE; i++) {
      const [x, y, toX, toY] = tile(data, i);
      const distance = Math.hypot(x - SIDE / 2, y - SIDE / 2);
      expect(distance).toBeGreaterThanOrEqual(1.2 * SIDE - 1e-4);
      expect(distance).toBeLessThanOrEqual(1.7 * SIDE + 1e-4);
      expect([toX, toY]).toEqual([i % SIDE, Math.floor(i / SIDE)]);
      expect(tile(data, i)[12]).toBeLessThanOrEqual(1);
    }
  });

  it('fades each cell from what it showed to what it shows', () => {
    const data = buildMove(a, b, 'fade', SIDE);
    // Instance 1 goes to cell 14, where instance 14 of `a` was.
    expect(tile(data, 1)).toEqual([2, 3, 2, 3, 0, 0, 0, 1, 1, 1, 14, 101, 0, 0]);
  });

  it('gives the same data for the same input, and short delays', () => {
    expect(buildMove(a, b, 'morph', SIDE)).toEqual(buildMove(a, b, 'morph', SIDE));
    expect(SPREAD).toBe(0.35);
  });
});
