/**
 * The life of a still face: tiles that twinkle or grow, and one soft sweep. Pure: a seed gives the random parts, and
 * the caller picks a new seed for each still face.
 */
import { holdOf, holdStart, momentAt, type Holds } from './timeline';

export interface Shimmer {
  /** 0 is off, 1 is full. */
  amount: number;
  /** Seconds that drive the tiles. */
  clock: number;
  /** The place of the sweep from 0 to 1, or -1 for none. */
  sweep: number;
  /** The direction of the sweep, in radians. */
  heading: number;
  /** A whole number below `SEEDS` that picks the tiles. */
  seed: number;
}

export const SEEDS = 65536;
export const NO_SHIMMER: Shimmer = { amount: 0, clock: 0, sweep: -1, heading: 0, seed: 0 };

const FADE_S = 0.6;
/** A sweep starts and lasts a random time between these. Together they end by 3 s, the shortest time of a face. */
const SWEEP_FROM_S = [0.4, 0.7];
const SWEEP_S = [0.8, 2.3];

/** A fixed number from 0 to 1 for a seed. */
const chance = (seed: number, salt: number) => {
  const v = Math.sin((seed + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const between = ([low, high]: number[], share: number) => low + (high - low) * share;

export const randomSeed = () => Math.floor(Math.random() * SEEDS);

/** `seconds` since the face became still, and the seconds `left` before it moves. */
export function shimmerAt(seconds: number, left = Infinity, seed = 0): Shimmer {
  const sweep = (seconds - between(SWEEP_FROM_S, chance(seed, 1))) / between(SWEEP_S, chance(seed, 2));
  return {
    amount: Math.max(0, Math.min(1, seconds / FADE_S, left / FADE_S)),
    clock: seconds,
    sweep: sweep >= 0 && sweep <= 1 ? sweep : -1,
    heading: chance(seed, 3) * 2 * Math.PI,
    seed,
  };
}

/** The shimmer at a show time, for a video. `base` is the seed of the video: each face gets its own from it. */
export function shimmerOfShow(t: number, faces: number, holds: Holds, base = 0): Shimmer {
  const moment = momentAt(t, faces, holds);
  if (moment.kind !== 'hold') return NO_SHIMMER;
  const elapsed = t - holdStart(moment.face, holds);
  const left = faces > 1 ? (holdOf(holds, moment.face) - elapsed) / 1000 : Infinity;
  return shimmerAt(elapsed / 1000, left, (base + moment.face * 977) % SEEDS);
}
