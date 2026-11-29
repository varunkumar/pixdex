import type { TileInstance } from './layout';
import { TILE_FLOATS } from './shader';
import type { Moment } from './timeline';

/** `intro` flies in from outside the board, `morph` moves between two layouts, and `fade` cross-fades in place. */
export type MoveKind = 'intro' | 'morph' | 'fade';

/** What the renderer draws at a moment: a movement between two faces (`from` is null for the intro). */
export interface Shot {
  from: number | null;
  to: number;
  kind: 'intro' | 'morph';
  progress: number;
}

export function shotOf(m: Moment): Shot {
  if (m.kind === 'intro') return { from: null, to: 0, kind: 'intro', progress: m.progress };
  // A hold is a finished movement that goes nowhere.
  if (m.kind === 'hold') return { from: m.face, to: m.face, kind: 'morph', progress: 1 };
  return { from: m.from, to: m.to, kind: 'morph', progress: m.progress };
}

/** A fixed number from 0 to 1 for each tile. */
const noise = (index: number, salt: number) => {
  const v = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** A background tile starts to change at this share of a morph, and ends the same share before the end. */
export const MORPH_EDGE = 0.44;
/** The half width and half height of the face oval, as shares of the board. The portrait cut puts the face there. */
const FACE_RX = 0.27;
const FACE_RY = 0.34;
/** The soft edge of the oval ends at this multiple of it. */
const FACE_SOFT = 1.4;

/** 0 in the face oval, `MORPH_EDGE` outside it. The shader changes a tile from this share to 1 minus this share. */
function morphStart(x: number, y: number, side: number): number {
  const r = Math.hypot(((x + 0.5) / side - 0.5) / FACE_RX, ((y + 0.5) / side - 0.5) / FACE_RY);
  const out = Math.min(1, Math.max(0, (r - 1) / (FACE_SOFT - 1)));
  return MORPH_EDGE * out * out * (3 - 2 * out);
}

/**
 * The tile buffer of one movement, `TILE_FLOATS` for each instance of `to`: start and end cell, both tints, both
 * photos, delay and curve. The intro flies the tiles in. A morph and a fade change each cell in place: the delay of a
 * morph is the start of its change. It has no random values and no window size, so the screen and a video move the
 * same way.
 */
export function buildMove(
  from: TileInstance[] | null,
  to: TileInstance[],
  kind: MoveKind,
  side: number
): Float32Array<ArrayBuffer> {
  const data = new Float32Array(to.length * TILE_FLOATS);
  const byCell = kind !== 'intro' && from ? new Map(from.map((t) => [t.cell, t])) : null;
  to.forEach((tile, i) => {
    const x = tile.cell % side;
    const y = Math.floor(tile.cell / side);
    const start = byCell?.get(tile.cell) ?? tile;
    let startX = start.cell % side;
    let startY = Math.floor(start.cell / side);
    let delay = 0;
    let curve = 0;
    if (kind === 'intro') {
      const angle = noise(i, 1) * Math.PI * 2;
      const radius = side * (1.2 + noise(i, 2) * 0.5);
      startX = side / 2 + Math.cos(angle) * radius;
      startY = side / 2 + Math.sin(angle) * radius;
      const centre = Math.hypot(x - side / 2, y - side / 2) / side;
      delay = Math.min(1, noise(i, 3) * 0.6 + centre * 0.55);
      curve = (noise(i, 4) - 0.5) * 0.25;
    } else if (kind === 'morph') {
      delay = morphStart(x, y, side);
    }
    data.set(
      [
        startX, startY, x, y,
        start.tint[0] / 255, start.tint[1] / 255, start.tint[2] / 255,
        tile.tint[0] / 255, tile.tint[1] / 255, tile.tint[2] / 255,
        start.photo, tile.photo,
        delay, curve,
      ],
      i * TILE_FLOATS
    );
  });
  return data;
}
