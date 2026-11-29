import { INTRO_MS } from '../../mosaic/timeline';
import { SCENE_MS, sceneAt } from '../timeline';
import { near, photosOf, type Moment } from './common';
import { drift } from './drift';
import { river } from './river';
import { table } from './table';
import { SHORT_SIDE, type Frame, type Look } from './types';

/** The photos that a moment can show: those of its scene and of the scenes beside it. At most 30. */
export function visiblePhotos(t: number, scenes: number, photos: number): number[] {
  const current = sceneAt(t, scenes).index;
  return near({ current, scenes } as Moment).flatMap((scene) => photosOf(scene, photos));
}

/** The size of a frame in scene units for a screen of any size: its shorter side is 1080. */
export function frameSize(width: number, height: number): { width: number; height: number } {
  const unit = SHORT_SIDE / Math.max(1, Math.min(width, height));
  return { width: width * unit, height: height * unit };
}

/** One moment of the show as a flat list of shapes. The same input gives the same frame: no clock and no state. */
export function buildFrame(o: {
  look: Look;
  seed: number;
  /** The show time in milliseconds. */
  t: number;
  scenes: number;
  photos: number;
  /** The width of photo `index` divided by its height. */
  aspect: (index: number) => number;
  /** The size in scene units. */
  width: number;
  height: number;
  /** False for reduced motion: no movement, and only the photos of one scene. */
  motion: boolean;
}): Frame {
  const moment: Moment = {
    ...o,
    s: (o.t - INTRO_MS) / SCENE_MS,
    current: sceneAt(o.t, o.scenes).index,
    upright: o.height > o.width,
    seconds: o.motion ? o.t / 1000 : 0,
  };
  const made = o.look === 'drift' ? { layers: drift(moment), scroll: [0, 0] as [number, number] } : (o.look === 'table' ? table : river)(moment);
  return {
    width: o.width,
    height: o.height,
    seconds: moment.seconds,
    scroll: made.scroll,
    sprites: made.layers.sort((a, b) => a[0] - b[0]).map(([, shape]) => shape),
  };
}
