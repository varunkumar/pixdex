/** Story river: a ribbon of light in date order. Photos hang from it, and the camera follows. */
import { random } from '../random';
import { PER_SCENE } from '../timeline';
import { BRAND, cardSize, mix, near, photosOf, smooth, sprite, type Layer, type Moment } from './common';

/**
 * The place of the ribbon across the screen at a place along it, both in units. `across` is the size of the screen
 * across the ribbon. The background shader has the same formula.
 */
export const ribbon = (along: number, across: number) =>
  across * (0.5 + Math.sin(along / 610) * 0.075 + Math.sin(along / 263 + 1.7) * 0.03);

export function river(m: Moment): { layers: Layer[]; scroll: [number, number] } {
  const layers: Layer[] = [];
  const along = m.upright ? m.height : m.width;
  const across = m.upright ? m.width : m.height;
  // One screen of the ribbon for each scene. The camera rests where the last photos are still near the middle.
  // Without motion it shows one screen of a scene, or one half of it on an upright screen.
  const rest = m.upright ? (m.s % 1 >= 0.5 ? 0.75 : 0.25) : 0.5;
  // At the start the camera goes slower, so the screen is not empty during the intro.
  const moving = m.s < 0.5 ? 0.5 - (0.5 - m.s) * 0.55 : Math.min(m.s, m.scenes - 0.26);
  const s = m.motion ? moving : Math.floor(m.s) + rest;
  const camera = (s - 0.5) * along;
  const point = (a: number, c: number) => (m.upright ? { x: c, y: a } : { x: a, y: c });

  for (const scene of near(m)) {
    const own = photosOf(scene, m.photos);
    // The first photo of the scene, large and soft, colours the screen behind.
    const behind = Math.max(0, 1 - Math.abs(s - scene - 0.5));
    if (own.length > 0 && behind > 0)
      layers.push([
        -10 + scene * 0.001,
        sprite({
          kind: 'photo', photo: own[0], x: m.width / 2, y: m.height / 2, w: m.width * 1.2, h: m.height * 1.2,
          alpha: 0.34 * behind, blur: 5,
        }),
      ]);
    own.forEach((photo, j) => {
      const r = (key: number) => random(m.seed, photo, key);
      const world = scene * along + ((j + 0.5) / PER_SCENE) * along;
      const at = world - camera;
      const half = along / 2;
      const away = Math.abs(at - half) / half;
      // Only the card in the middle grows. Upright, the far cards are faint and soft.
      const focus = smooth(1 - away / 0.2);
      const soft = m.upright ? smooth((away - 0.42) / 0.2) : 0;
      if (at < -400 || at > along + 400) return;
      const side = j % 2 === 0 ? -1 : 1;
      const rest = ribbon(world, across) + side * (m.upright ? 280 : 270) + (r(1) - 0.5) * 60;
      const [w, h] = cardSize(
        m.aspect(photo),
        mix(m.upright ? 440 : 340, 690, focus),
        m.upright ? mix(290, 560, focus) : mix(300, 640, focus)
      );
      const place = point(at, mix(rest, across / 2, focus));
      const anchor = point(at, ribbon(world, across));
      const alpha = 1 - soft * 0.65;
      const depth = j * 0.01 + focus * 10;
      const length = Math.hypot(place.x - anchor.x, place.y - anchor.y);
      layers.push([
        depth - 0.5,
        sprite({
          x: (place.x + anchor.x) / 2, y: (place.y + anchor.y) / 2, w: length, h: 3,
          angle: Math.atan2(place.y - anchor.y, place.x - anchor.x), alpha: 0.5 * alpha * (1 - focus),
          colour: [0.75, 0.86, 1],
        }),
      ]);
      layers.push([depth - 0.4, sprite({ kind: 'dot', x: anchor.x, y: anchor.y, w: 44, h: 44, alpha: 0.9 * alpha })]);
      layers.push([
        depth,
        sprite({
          kind: 'photo', photo, ...place, w, h,
          angle: (r(2) - 0.5) * 0.2 * (1 - focus),
          radius: 20, border: 6, alpha, blur: soft * 1.4,
          glow: focus * 90, shadow: 40,
          colour: [mix(1, BRAND[2][0], focus * 0.35), mix(1, BRAND[2][1], focus * 0.35), 1],
        }),
      ]);
    });
  }
  return { layers, scroll: m.upright ? [0, camera] : [camera, 0] };
}
