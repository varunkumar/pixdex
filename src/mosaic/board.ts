/** The square that holds the grid, in CSS pixels. */
export interface Board {
  x: number;
  y: number;
  size: number;
}

/** The card picture and the main picture of the photo page share this view transition name. */
export const MOSAIC_PHOTO_TRANSITION = 'pdx-mosaic-photo';

/** Tiles around the pointer that the lens changes. A finer grid has more, so the lens keeps its size on screen. */
export const lensCells = (side: number) => (side * 9) / 56;
/** How much the tile under the pointer grows. */
export const focusScale = (side: number) => (side * 10) / 56;
/** How far above the finger the lens shows. */
export const TOUCH_LIFT = 90;

/** Height kept free for the toolbar and the player bar. */
const CONTROLS_PX = 176;

/** With `full`, the controls lie over the mosaic, so no height is kept for them. */
export function boardFor(width: number, height: number, full = false): Board {
  const size = Math.max(1, Math.min(width, height - (full ? 0 : CONTROLS_PX)));
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}

export function cellAt(board: Board, side: number, px: number, py: number): number | null {
  const cell = board.size / side;
  const column = Math.floor((px - board.x) / cell);
  const row = Math.floor((py - board.y) / cell);
  return column < 0 || row < 0 || column >= side || row >= side ? null : row * side + column;
}
