/** Memory table: prints drop onto a wooden table. The camera glides from one pile to the next. */
import { random } from '../random';
import { cardSize, mix, near, photosOf, smooth, sprite, type Layer, type Moment } from './common';

/** Places as shares of one screen, and the width in units. Later places lie on top. */
const WIDE = [
  [0.13, 0.24, 420], [0.38, 0.22, 400], [0.63, 0.24, 400], [0.87, 0.23, 420],
  [0.14, 0.72, 420], [0.38, 0.74, 400], [0.63, 0.73, 400], [0.86, 0.72, 420],
  [0.32, 0.47, 560], [0.69, 0.49, 560],
];
/** Upright: 5 places that two groups of photos use in turn. */
const TALL = [
  [0.34, 0.15, 560], [0.69, 0.29, 560], [0.32, 0.61, 580], [0.67, 0.75, 560], [0.5, 0.45, 700],
];
const PAPER: [number, number, number] = [0.968, 0.949, 0.91];
/** Half of the time of the glide, in scenes. */
const GLIDE = 0.2;

/** The place of the camera, in screens. */
function camera(m: Moment): number {
  if (!m.motion) return m.current;
  const edge = Math.round(m.s);
  if (edge <= 0) return 0;
  if (edge >= m.scenes) return m.scenes - 1;
  return edge - 1 + smooth((m.s - edge + GLIDE) / (2 * GLIDE));
}

export function table(m: Moment): { layers: Layer[]; scroll: [number, number] } {
  const layers: Layer[] = [];
  const at = camera(m);
  const pitch = m.upright ? m.height : m.width;
  const scroll: [number, number] = m.upright ? [0, at * pitch] : [at * pitch, 0];
  const slots = m.upright ? TALL : WIDE;
  for (const scene of near(m)) {
    const u = m.s - scene;
    photosOf(scene, m.photos).forEach((photo, j) => {
      const [fx, fy, wide] = slots[j % slots.length];
      const r = (key: number) => random(m.seed, photo, key);
      const group = m.upright ? Math.floor(j / slots.length) : 0;
      // A print drops in. Upright, the second group lands on the first, which then goes.
      const lands = m.upright ? group * 0.62 + (j % 5) * 0.035 - 0.12 : j * 0.065 - 0.12;
      const first = scene === 0 && group === 0;
      let drop = smooth((u - (first ? lands - 0.25 : lands)) / 0.13);
      let gone = m.upright && group === 0 && photosOf(scene, m.photos).length > 5 ? smooth((u - 0.4 - (j % 5) * 0.035) / 0.13) : 0;
      if (!m.motion) {
        const shown = m.upright ? (m.s - scene >= 0.5 ? 1 : 0) === group : true;
        drop = scene === m.current && shown ? 1 : 0;
        gone = 0;
      }
      // A print is solid early in its fall.
      const alpha = Math.min(1, drop * 5) * (1 - gone);
      if (alpha <= 0.001) return;
      const x = fx * m.width + (r(1) - 0.5) * 60 + (m.upright ? 0 : (scene - at) * pitch);
      const y = fy * m.height + (r(2) - 0.5) * 50 + (m.upright ? (scene - at) * pitch : 0);
      const scale = mix(1.22, 1, drop);
      const [w, h] = cardSize(m.aspect(photo), wide * 0.92, m.height * (m.upright ? 0.27 : 0.4));
      const angle = (r(3) - 0.5) * 0.3;
      const pad = w * 0.035;
      const foot = w * 0.1;
      /** A point of the print, `down` units below its photo centre. */
      const below = (down: number) => [x - Math.sin(angle) * down * scale, y + Math.cos(angle) * down * scale] as const;
      const [px, py] = below((foot - pad) / 2);
      const depth = scene * 40 + group * 12 + j;
      layers.push([
        depth,
        sprite({
          x: px, y: py, w: (w + pad * 2) * scale, h: (h + pad + foot) * scale, angle, radius: 4, alpha,
          shadow: mix(90, 28, drop), colour: PAPER,
        }),
      ]);
      layers.push([depth + 0.3, sprite({ kind: 'photo', photo, x, y, w: w * scale, h: h * scale, angle, alpha })]);
      const [tx, ty] = below(-h / 2 - pad);
      layers.push([
        depth + 0.6,
        sprite({
          x: tx, y: ty, w: w * 0.26 * scale, h: 34 * scale, angle: angle + (r(4) - 0.5) * 0.25, alpha: alpha * 0.55,
          colour: [0.93, 0.87, 0.68],
        }),
      ]);
    });
  }
  // Dust in the lamp light.
  for (let i = 0; i < 40; i++) {
    const r = (key: number) => random(m.seed, -3, i, key);
    layers.push([
      100_000,
      sprite({
        kind: 'dot',
        x: r(1) * m.width + Math.sin(m.seconds * 0.2 + r(2) * 6) * 60,
        y: r(3) * m.height + Math.cos(m.seconds * 0.17 + r(4) * 6) * 60,
        w: 6 + r(5) * 16, h: 6 + r(5) * 16,
        alpha: 0.08 + r(6) * 0.2,
        colour: [1, 0.82, 0.55],
      }),
    ]);
  }
  return { layers, scroll };
}
