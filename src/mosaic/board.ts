/** The square that holds the grid, in CSS pixels. */
export interface Board {
  x: number;
  y: number;
  size: number;
}

/** The card picture and the main picture of the photo page share this view transition name. */
export const MOSAIC_PHOTO_TRANSITION = 'pdx-mosaic-photo';

/** Tiles around the pointer that the lens changes. */
export const LENS_CELLS = 5;
/** How far above the finger the lens shows. */
export const TOUCH_LIFT = 90;

/** Height kept free for the controls and the caption. */
const CONTROLS_PX = 160;

export function boardFor(width: number, height: number, side: number): Board {
  const size = Math.max(1, Math.floor(Math.min(width, height - CONTROLS_PX) / side)) * side;
  return { x: Math.floor((width - size) / 2), y: Math.floor((height - size) / 2), size };
}

export function cellAt(board: Board, side: number, px: number, py: number): number | null {
  const cell = board.size / side;
  const column = Math.floor((px - board.x) / cell);
  const row = Math.floor((py - board.y) / cell);
  return column < 0 || row < 0 || column >= side || row >= side ? null : row * side + column;
}
