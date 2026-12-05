/** Depth drift: cards float in two layers. One after another comes forward, then drifts back. */
import { random } from '../random';
import { BRAND, cardSize, mix, near, photosOf, smooth, sprite, turn, type Layer, type Moment } from './common';

interface Slot {
  /** The place as shares of the screen, and the width in units. */
  x: number;
  y: number;
  w: number;
  /** 1 is the middle, 2 is near. */
  depth: 1 | 2;
}

const WIDE: Slot[] = [
  { x: 0.2, y: 0.28, w: 520, depth: 2 },
  { x: 0.8, y: 0.3, w: 520, depth: 2 },
  { x: 0.28, y: 0.74, w: 500, depth: 1 },
  { x: 0.73, y: 0.73, w: 500, depth: 1 },
];
const TALL: Slot[] = [
  { x: 0.38, y: 0.15, w: 560, depth: 2 },
  { x: 0.64, y: 0.37, w: 540, depth: 1 },
  { x: 0.36, y: 0.61, w: 560, depth: 2 },
  { x: 0.62, y: 0.83, w: 540, depth: 1 },
];
/** The time of a fade, in scenes. */
const FADE = 0.1;

/** How much of a scene shows. */
function presence(m: Moment, scene: number): { alpha: number; leave: number } {
  if (!m.motion) return { alpha: scene === m.current ? 1 : 0, leave: 0 };
  const u = m.s - scene;
  // The first photos come in during the intro. The last ones stay.
  const enter = scene === 0 ? smooth((u + 0.4) / 0.4) : smooth((u + FADE / 2) / FADE);
  const leave = scene === m.scenes - 1 ? 0 : smooth((u - (1 - FADE / 2)) / FADE);
  return { alpha: enter * (1 - leave), leave };
}

export function drift(m: Moment): Layer[] {
  const layers: Layer[] = [];
  const slots = m.upright ? TALL : WIDE;
  for (const scene of near(m)) {
    const u = m.s - scene;
    const { alpha, leave } = presence(m, scene);
    if (alpha <= 0.001) continue;
    const own = photosOf(scene, m.photos);
    own.forEach((photo, j) => {
      const slot = slots[j];
      const r = (key: number) => random(m.seed, photo, key);
      // The cards come to the middle in turn.
      const hero = m.motion ? turn(u, j, scene === m.scenes - 1 && j === own.length - 1) : 0;
      const float = m.motion ? 1 : 0;
      const parallax = float * (u - 0.5) * (slot.depth + 1) * 26;
      const homeX = slot.x * m.width + (r(1) - 0.5) * 50 + Math.sin(m.seconds * 0.45 + r(2) * 6) * 12 * float - parallax;
      const homeY = slot.y * m.height + (r(3) - 0.5) * 40 + Math.cos(m.seconds * 0.37 + r(4) * 6) * 10 * float;
      // A card comes from far away, and leaves past the viewer.
      const enter = Math.min(1, alpha + leave);
      const scale = mix(0.62, 1, enter) * (1 + leave * 0.22 * (1 - hero));
      const away = leave * 90;
      const [homeW, homeH] = cardSize(m.aspect(photo), slot.w, m.height * 0.36);
      const [heroW, heroH] = cardSize(m.aspect(photo), 700, m.height * 0.62);
      const x = mix(homeX, m.width * 0.5, hero) + Math.sign(slot.x - 0.5) * away;
      const y = mix(homeY, m.height * 0.46, hero) + Math.sign(slot.y - 0.5) * away;
      layers.push([
        slot.depth * 10 + hero * 40 + j * 0.1,
        sprite({
          kind: 'photo', photo, x, y,
          w: mix(homeW, heroW, hero) * scale,
          h: mix(homeH, heroH, hero) * scale,
          angle: (r(5) - 0.5) * 0.2 * (1 - hero),
          radius: 24,
          border: 2 + hero * 4,
          alpha,
          glow: (slot.depth === 2 ? 10 : 0) + hero * 80 + (m.upright && slot.depth === 2 ? 60 : 0),
          shadow: 34,
          colour: hero > 0.01 || (m.upright && slot.depth === 2) ? BRAND[1] : [0.62, 0.68, 0.82],
        }),
      ]);
    });
  }
  // Particles of light, behind and in front of the front cards. Each one fades before it starts again.
  for (let i = 0; i < 130; i++) {
    const r = (key: number) => random(m.seed, -2, i, key);
    const rise = (r(1) + (m.seconds * (6 + r(2) * 26)) / m.height) % 1;
    const size = 5 + Math.pow(r(3), 3) * 40;
    layers.push([
      r(4) < 0.7 ? 5 : 60,
      sprite({
        kind: 'dot',
        x: r(5) * m.width + Math.sin(m.seconds * 0.3 + r(6) * 6) * 30,
        y: (1 - rise) * m.height,
        w: size, h: size,
        alpha: (0.15 + r(7) * 0.5) * Math.sin(rise * Math.PI),
        colour: r(8) < 0.5 ? [0.55, 0.9, 1] : [0.8, 0.68, 1],
      }),
    ]);
  }
  return layers;
}
