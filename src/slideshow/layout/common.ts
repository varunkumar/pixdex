import { PER_SCENE } from '../timeline';
import type { Sprite } from './types';

/** What one look needs for one moment. `s` counts scenes from the end of the intro, so it starts below 0. */
export interface Moment {
  seed: number;
  s: number;
  scenes: number;
  /** The scene of the moment. Only its photos and those of its neighbours are loaded. */
  current: number;
  photos: number;
  aspect(index: number): number;
  width: number;
  height: number;
  upright: boolean;
  /** The time of small movements, in seconds. 0 without motion. */
  seconds: number;
  motion: boolean;
}

/** A sprite and its depth: a larger number is in front. */
export type Layer = [number, Sprite];

/** 0 to 1 with a soft start and end. */
export const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, share: number) => a + (b - a) * share;

/**
 * How far card `j` of a scene is to the front, 0 to 1. `u` counts scenes from the start of its scene. Card `j` has
 * the quarter of the scene from `j / 4`. It goes back while the next one comes. With `stays` it does not go back.
 */
export const turn = (u: number, j: number, stays: boolean): number =>
  smooth((u - (0.01 + j * 0.245)) / 0.09) * (stays ? 1 : 1 - smooth((u - (0.245 + j * 0.245)) / 0.09));

/** The scenes to draw: the one of the moment and its neighbours. */
export const near = (m: Moment): number[] => [m.current - 1, m.current, m.current + 1].filter((k) => k >= 0 && k < m.scenes);

/** The photo indexes of a scene. */
export const photosOf = (scene: number, photos: number): number[] =>
  Array.from({ length: Math.max(0, Math.min(PER_SCENE, photos - scene * PER_SCENE)) }, (_, j) => scene * PER_SCENE + j);

/** The size of a card of about `wide` units for a photo. An upright photo is narrower. */
export function cardSize(aspect: number, wide: number, tallest: number): [number, number] {
  const shape = Math.min(1.6, Math.max(0.68, aspect));
  let w = shape < 1 ? wide * 0.74 : wide;
  if (w / shape > tallest) w = tallest * shape;
  return [w, w / shape];
}

export const sprite = (o: Partial<Sprite> & Pick<Sprite, 'x' | 'y' | 'w' | 'h'>): Sprite => ({
  kind: 'panel', photo: -1, angle: 0, radius: 0, border: 0, alpha: 1, blur: 0, glow: 0, shadow: 0, colour: [1, 1, 1], ...o,
});

/** The colours of the header gradient in `theme.ts`. */
export const BRAND: [number, number, number][] = [
  [0.122, 0.698, 0.741],
  [0.145, 0.388, 0.922],
  [0.486, 0.227, 0.929],
];
