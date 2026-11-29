/** Keeps the faces of one moment apart on the screen, so that no face hides another one. Pure. */

export interface Spreadable {
  x: number;
  y: number;
  r: number;
  alpha: number;
  /** The height in the galaxy. A turn does not change it. */
  up: number;
  /** The selected face and a face that the viewer moved: the others give way to it. */
  pinned: boolean;
}

/** The share of the two radii that stays between the centres of two faces. */
const GAP = 0.94;
const PASSES = 32;
/** How strongly the order of height sets the side to which two faces part. */
const LEAN = 0.6;
/** A face fainter than the first value pushes nobody. It pushes fully from the second value. */
const FAINT = 0.2;
const SOLID = 0.6;

/**
 * Moves `x` and `y` of the faces apart. The result changes smoothly with the input: two faces that pass each other in a
 * turn go round each other, one above the other, and do not jump. Give the faces in a fixed order.
 */
export function spreadFaces(faces: Spreadable[]): void {
  const weight = faces.map((f) => Math.min(1, Math.max(0, (f.alpha - FAINT) / (SOLID - FAINT))));
  for (let pass = 0; pass < PASSES; pass++) {
    let close = false;
    for (let i = 0; i < faces.length; i++) {
      for (let j = i + 1; j < faces.length; j++) {
        const a = faces[i];
        const b = faces[j];
        const strength = Math.min(weight[i], weight[j]);
        if (strength === 0) continue;
        const wanted = (a.r + b.r) * GAP;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        // Most pairs are far apart: this test needs no square root.
        const near = wanted - 0.5;
        const square = dx * dx + dy * dy;
        if (square >= near * near) continue;
        const overlap = wanted - Math.sqrt(square);
        close = true;
        const side = a.up < b.up ? -1 : 1;
        const ly = dy + side * LEAN * wanted;
        const length = Math.sqrt(dx * dx + ly * ly);
        const ux = length > 1e-6 ? dx / length : 0;
        const uy = length > 1e-6 ? ly / length : side;
        const share = a.pinned === b.pinned ? 0.5 : a.pinned ? 0 : 1;
        const push = overlap * strength;
        a.x += ux * push * share;
        a.y += uy * push * share;
        b.x -= ux * push * (1 - share);
        b.y -= uy * push * (1 - share);
      }
    }
    if (!close) return;
  }
}
