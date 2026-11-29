import { describe, expect, it } from 'vitest';
import { buildMove, MORPH_EDGE, shotOf } from '../frames';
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

  it('morphs each cell in place, from what it showed to what it shows', () => {
    const data = buildMove(a, b, 'morph', SIDE);
    expect(data).toHaveLength(SIDE * SIDE * TILE_FLOATS);
    // Instance 1 goes to cell 14, which is (2, 3), where instance 14 of `a` was.
    expect(tile(data, 1).slice(0, 12)).toEqual([2, 3, 2, 3, 0, 0, 0, 1, 1, 1, 14, 101]);
    for (let i = 0; i < SIDE * SIDE; i++) {
      const [x, y, toX, toY] = tile(data, i);
      expect([x, y]).toEqual([toX, toY]);
    }
  });

  it('changes the face for the whole movement, and the background fast in the middle', () => {
    const side = 20;
    const board: TileInstance[] = Array.from({ length: side * side }, (_, i) => ({ cell: i, photo: i, tint: [0, 0, 0] }));
    const data = buildMove(board, board, 'morph', side);
    // The shader changes a tile from `start` to `1 - start` of the movement.
    const start = (x: number, y: number) => tile(data, y * side + x)[12];
    expect(start(10, 10)).toBe(0);
    expect(start(7, 6)).toBe(0);
    expect(start(0, 0)).toBeCloseTo(MORPH_EDGE);
    expect(start(19, 10)).toBeCloseTo(MORPH_EDGE);
    // A soft edge: some tiles are between the two.
    const starts = board.map((_, i) => tile(data, i)[12]);
    expect(starts.some((s) => s > 0.1 && s < MORPH_EDGE - 0.1)).toBe(true);
    expect(MORPH_EDGE).toBeLessThan(0.5);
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
