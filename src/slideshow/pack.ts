import type { Frame } from './layout/types';
import { SPRITE_FLOATS } from './shader';

const KIND = { photo: 0, panel: 1, dot: 2 };
/** A photo that is not loaded yet is a dark card. */
const WAITING: [number, number, number] = [0.1, 0.11, 0.16];

/**
 * The sprites of a frame as the numbers of the shader. `picture` gives the layer and the shape of a loaded photo, or
 * null. `behind` is the number of soft pictures at the start of the list: the ribbon of the river draws after them.
 */
export function packSprites(
  frame: Frame,
  picture: (photo: number) => { layer: number; aspect: number } | null,
  into: Float32Array,
  most: number
): { count: number; behind: number } {
  let count = 0;
  let behind = 0;
  for (const s of frame.sprites) {
    if (count === most) break;
    if (s.alpha <= 0.001) continue;
    const found = s.kind === 'photo' ? picture(s.photo) : null;
    const missing = s.kind === 'photo' && !found;
    // A soft picture behind the screen shows only when it is there.
    if (missing && s.blur >= 2.5) continue;
    const [r, g, b] = missing ? WAITING : s.colour;
    into.set(
      [
        s.x, s.y, s.w, s.h,
        s.angle, s.radius, s.border, s.alpha,
        s.blur, s.glow, s.shadow, missing ? KIND.panel : KIND[s.kind],
        r, g, b, found?.layer ?? 0,
        found?.aspect ?? 1,
      ],
      count * SPRITE_FLOATS
    );
    if (s.kind === 'photo' && s.blur >= 2.5 && behind === count) behind++;
    count++;
  }
  return { count, behind };
}
