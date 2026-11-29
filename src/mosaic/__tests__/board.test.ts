import { describe, expect, it } from 'vitest';
import { boardFor, cellAt, focusScale, lensCells, TOUCH_LIFT } from '../board';

describe('mosaic board', () => {
  it('centres the largest square that leaves room for the controls', () => {
    expect(boardFor(1000, 800)).toEqual({ x: 188, y: 88, size: 624 });
    expect(boardFor(390, 844)).toEqual({ x: 0, y: 227, size: 390 });
  });

  it('keeps a size in a tiny window', () => {
    expect(boardFor(300, 100).size).toBe(1);
  });

  it('finds the cell under a point, also with part pixels', () => {
    const board = boardFor(1000, 800);
    expect(cellAt(board, 100, 188, 88)).toBe(0);
    expect(cellAt(board, 100, 188 + 6.3, 88)).toBe(1);
    expect(cellAt(board, 100, 188, 88 + 6.3)).toBe(100);
    expect(cellAt(board, 100, 188 + 623.9, 88 + 623.9)).toBe(100 * 100 - 1);
    for (const [x, y] of [[187.9, 88], [188, 87.9], [812, 88], [188, 712]]) expect(cellAt(board, 100, x, y)).toBeNull();
  });

  it('keeps the lens at the same size on screen for a finer grid', () => {
    expect([lensCells(56), focusScale(56), TOUCH_LIFT]).toEqual([9, 10, 90]);
    expect(lensCells(100) / 100).toBeCloseTo(9 / 56);
    expect(focusScale(100) / 100).toBeCloseTo(10 / 56);
  });

  it('uses the whole height when no room is kept for the controls', () => {
    expect(boardFor(1000, 800, true)).toEqual({ x: 100, y: 0, size: 800 });
    expect(boardFor(800, 1000, true)).toEqual({ x: 0, y: 100, size: 800 });
  });
});
