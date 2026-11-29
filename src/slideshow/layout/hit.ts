import type { Frame } from './types';

/** The top photo under a point, or null. A faint or very soft picture is not one that the viewer can pick. */
export function photoAt(frame: Frame, x: number, y: number): number | null {
  for (let i = frame.sprites.length - 1; i >= 0; i--) {
    const s = frame.sprites[i];
    if (s.kind !== 'photo' || s.alpha <= 0.5 || s.blur >= 2.5) continue;
    const [dx, dy] = [x - s.x, y - s.y];
    const cos = Math.cos(s.angle);
    const sin = Math.sin(s.angle);
    if (Math.abs(dx * cos + dy * sin) <= s.w / 2 && Math.abs(dy * cos - dx * sin) <= s.h / 2) return s.photo;
  }
  return null;
}
