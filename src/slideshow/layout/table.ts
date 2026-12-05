/** Memory table: prints drop onto a wooden table. One after another is lifted. The camera glides to the next pile. */
import { random } from '../random';
import { cardSize, mix, near, photosOf, smooth, sprite, turn, type Layer, type Moment } from './common';

/** Places as shares of one screen. Later places lie on top. */
const WIDE = [[0.27, 0.27], [0.73, 0.28], [0.28, 0.73], [0.72, 0.72]];
const TALL = [[0.38, 0.15], [0.63, 0.38], [0.37, 0.61], [0.62, 0.83]];
const PAPER: [number, number, number] = [0.968, 0.949, 0.91];
/** Half of the time of the glide, in scenes. */
const GLIDE = 0.1;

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
    const own = photosOf(scene, m.photos);
    own.forEach((photo, j) => {
      const [fx, fy] = slots[j];
      const r = (key: number) => random(m.seed, photo, key);
      // The prints drop early in their scene. The first ones come during the intro.
      const lands = j * 0.06 - 0.12;
      const drop = m.motion ? smooth((u - (scene === 0 ? lands - 0.25 : lands)) / 0.13) : scene === m.current ? 1 : 0;
      // A print is solid early in its fall.
      const alpha = Math.min(1, drop * 5);
      if (alpha <= 0.001) return;
      // Then each print is lifted to the middle of the screen in turn.
      const hero = m.motion ? turn(u, j, scene === m.scenes - 1 && j === own.length - 1) : 0;
      const shift = (scene - at) * pitch;
      const homeX = fx * m.width + (r(1) - 0.5) * 60;
      const homeY = fy * m.height + (r(2) - 0.5) * 50;
      const x = mix(homeX, m.width * 0.5, hero) + (m.upright ? 0 : shift);
      const y = mix(homeY, m.height * 0.5, hero) + (m.upright ? shift : 0);
      const scale = mix(1.22, 1, drop);
      const [homeW, homeH] = cardSize(m.aspect(photo), 552, m.height * (m.upright ? 0.27 : 0.4));
      const [heroW, heroH] = cardSize(m.aspect(photo), 650, m.height * 0.62);
      const w = mix(homeW, heroW, hero);
      const h = mix(homeH, heroH, hero);
      const angle = (r(3) - 0.5) * 0.3 * (1 - hero);
      const pad = w * 0.035;
      const foot = w * 0.1;
      /** A point of the print, `down` units below its photo centre. */
      const below = (down: number) => [x - Math.sin(angle) * down * scale, y + Math.cos(angle) * down * scale] as const;
      const [px, py] = below((foot - pad) / 2);
      const depth = scene * 40 + j + hero * 30;
      layers.push([
        depth,
        sprite({
          x: px, y: py, w: (w + pad * 2) * scale, h: (h + pad + foot) * scale, angle, radius: 4, alpha,
          shadow: mix(90, 28, drop) + hero * 50, colour: PAPER,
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
