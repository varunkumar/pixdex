/** The light on a still face: tiles that twinkle, and one soft sweep across the face. Pure. */
import { holdOf, holdStart, momentAt, type Holds } from './timeline';

export interface Shimmer {
  /** 0 is off, 1 is full. */
  amount: number;
  /** Seconds that drive the twinkle. */
  clock: number;
  /** The place of the sweep from 0 to 1, or -1 for none. */
  sweep: number;
}

export const NO_SHIMMER: Shimmer = { amount: 0, clock: 0, sweep: -1 };

const FADE_S = 0.6;
const SWEEP_FROM_S = 1;
const SWEEP_S = 1.8;

/** `seconds` since the face became still, and the seconds `left` before it moves. */
export function shimmerAt(seconds: number, left = Infinity): Shimmer {
  const sweep = (seconds - SWEEP_FROM_S) / SWEEP_S;
  return {
    amount: Math.max(0, Math.min(1, seconds / FADE_S, left / FADE_S)),
    clock: seconds,
    sweep: sweep >= 0 && sweep <= 1 ? sweep : -1,
  };
}

/** The shimmer at a show time, for a video. */
export function shimmerOfShow(t: number, faces: number, holds: Holds): Shimmer {
  const moment = momentAt(t, faces, holds);
  if (moment.kind !== 'hold') return NO_SHIMMER;
  const elapsed = t - holdStart(moment.face, holds);
  return shimmerAt(elapsed / 1000, faces > 1 ? (holdOf(holds, moment.face) - elapsed) / 1000 : Infinity);
}
