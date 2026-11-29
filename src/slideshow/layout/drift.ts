/** Depth drift: cards float in three layers. One after another comes forward, then drifts back. */
import { random } from '../random';
import { BRAND, cardSize, mix, near, photosOf, smooth, sprite, type Layer, type Moment } from './common';

interface Slot {
  /** The place as shares of the screen, and the width in units. */
  x: number;
  y: number;
  w: number;
  /** 0 is far, 1 is the middle, 2 can come forward. */
  depth: 0 | 1 | 2;
}

const WIDE: Slot[] = [
  { x: 0.17, y: 0.27, w: 440, depth: 2 },
  { x: 0.83, y: 0.3, w: 440, depth: 2 },
  { x: 0.5, y: 0.76, w: 420, depth: 2 },
  { x: 0.15, y: 0.69, w: 400, depth: 1 },
  { x: 0.84, y: 0.7, w: 390, depth: 1 },
  { x: 0.37, y: 0.16, w: 340, depth: 1 },
  { x: 0.65, y: 0.17, w: 340, depth: 1 },
  { x: 0.52, y: 0.07, w: 260, depth: 0 },
  { x: 0.05, y: 0.5, w: 270, depth: 0 },
  { x: 0.95, y: 0.52, w: 270, depth: 0 },
];
/** Upright: 5 places that two groups of photos use in turn. */
const TALL: Slot[] = [
  { x: 0.5, y: 0.43, w: 720, depth: 2 },
  { x: 0.33, y: 0.17, w: 580, depth: 1 },
  { x: 0.68, y: 0.66, w: 580, depth: 1 },
  { x: 0.7, y: 0.26, w: 420, depth: 1 },
  { x: 0.3, y: 0.76, w: 440, depth: 1 },
];
/** The time of a fade, in scenes. */
const FADE = 0.14;

/** How much of a photo shows: its scene on a wide screen, its group on an upright one. */
function presence(m: Moment, scene: number, group: number): { alpha: number; leave: number } {
  if (!m.motion) {
    const shown = m.upright ? (m.s - scene >= 0.5 ? 1 : 0) === group : true;
    return { alpha: scene === m.current && shown ? 1 : 0, leave: 0 };
  }
  const u = m.s - scene;
  const [from, to] = m.upright ? [group * 0.5, group * 0.5 + 0.5] : [0, 1];
  const first = scene === 0 && from === 0;
  // The first photos come in during the intro. The last ones stay.
  const enter = smooth((u - (first ? -0.4 : from - FADE / 2)) / (first ? 0.4 : FADE));
  const last = scene === m.scenes - 1 && (to === 1 || (m.upright && photosOf(scene, m.photos).length <= 5));
  const leave = last ? 0 : smooth((u - (to - FADE / 2)) / FADE);
  return { alpha: enter * (1 - leave), leave };
}

export function drift(m: Moment): Layer[] {
  const layers: Layer[] = [];
  const slots = m.upright ? TALL : WIDE;
  for (const scene of near(m)) {
    const u = m.s - scene;
    photosOf(scene, m.photos).forEach((photo, j) => {
      const slot = slots[j % slots.length];
      const group = m.upright ? Math.floor(j / slots.length) : 0;
      const { alpha, leave } = presence(m, scene, group);
      if (alpha <= 0.001) return;
      const r = (key: number) => random(m.seed, photo, key);
      // The 3 front cards of a wide screen come to the middle in turn.
      const turn = !m.upright && slot.depth === 2 ? j : -1;
      const hero =
        turn < 0 || !m.motion
          ? 0
          : smooth((u - (0.01 + turn * 0.32)) / 0.12) *
            // One card goes back while the next one comes, so the middle does not stay empty.
            (scene === m.scenes - 1 && turn === 2 ? 1 : 1 - smooth((u - (0.32 + turn * 0.32)) / 0.12));
      const float = m.motion ? 1 : 0;
      const parallax = float * (u - 0.5) * (slot.depth + 1) * 26;
      const homeX = slot.x * m.width + (r(1) - 0.5) * 50 + Math.sin(m.seconds * 0.45 + r(2) * 6) * 12 * float - parallax;
      const homeY = slot.y * m.height + (r(3) - 0.5) * 40 + Math.cos(m.seconds * 0.37 + r(4) * 6) * 10 * float;
      // A card comes from far away, and leaves past the viewer.
      const enter = Math.min(1, alpha + leave);
      const scale = mix(0.62, 1, enter) * (1 + leave * 0.22);
      const away = leave * 90;
      const [homeW, homeH] = cardSize(m.aspect(photo), slot.w, m.height * 0.36);
      const [heroW, heroH] = cardSize(m.aspect(photo), 700, m.height * 0.62);
      const x = mix(homeX, m.width * 0.5, hero) + Math.sign(slot.x - 0.5) * away;
      const y = mix(homeY, m.height * 0.46, hero) + Math.sign(slot.y - 0.5) * away;
      const far = slot.depth === 0 ? 1 : 0;
      layers.push([
        slot.depth * 10 + hero * 40 + j * 0.1,
        sprite({
          kind: 'photo', photo, x, y,
          w: mix(homeW, heroW, hero) * scale,
          h: mix(homeH, heroH, hero) * scale,
          angle: (r(5) - 0.5) * 0.2 * (1 - hero),
          radius: 24,
          border: 2 + hero * 4,
          alpha: alpha * (far ? 0.86 : 1),
          blur: far * 1.5 * (1 - hero),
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
