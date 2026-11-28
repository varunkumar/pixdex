import { describe, expect, it } from 'vitest';
import { boardFor, cellAt, LENS_CELLS, TOUCH_LIFT } from '../board';

describe('mosaic board', () => {
  it('centres a square that is a multiple of the grid and leaves room for the controls', () => {
    expect(boardFor(1000, 800, 56)).toEqual({ x: 192, y: 92, size: 616 });
    expect(boardFor(390, 844, 40)).toEqual({ x: 15, y: 242, size: 360 });
  });

  it('keeps at least one pixel for each tile in a tiny window', () => {
    expect(boardFor(300, 100, 40).size).toBe(40);
  });

  it('finds the cell under a point', () => {
    const board = boardFor(1000, 800, 56);
    expect(cellAt(board, 56, 192, 92)).toBe(0);
    expect(cellAt(board, 56, 192 + 11, 92)).toBe(1);
    expect(cellAt(board, 56, 192, 92 + 11)).toBe(56);
    expect(cellAt(board, 56, 192 + 615.9, 92 + 615.9)).toBe(56 * 56 - 1);
    for (const [x, y] of [[191.9, 92], [192, 91.9], [808, 92], [192, 708]]) expect(cellAt(board, 56, x, y)).toBeNull();
  });

  it('uses the lens limits of the design', () => {
    expect([LENS_CELLS, TOUCH_LIFT]).toEqual([5, 90]);
  });
});
