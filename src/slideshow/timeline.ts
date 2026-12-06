/** The slideshow as a function of one time in milliseconds: the intro, then a scene of 12 s after another. */
import { CARD_MS } from '../mosaic/cards';
import type { Span } from '../mosaic/music/synth';
import { INTRO_MS } from '../mosaic/timeline';

/** An album with fewer photos has no slideshow. */
export const MIN_SLIDESHOW_PHOTOS = 4;
export const SCENE_MS = 12_000;
/** The photos that one scene brings. */
export const PER_SCENE = 4;
/** The length that the music parts are near to. */
const PART_MS = 8000;

export const scenesFor = (photos: number): number => Math.max(1, Math.ceil(photos / PER_SCENE));

export const showMs = (scenes: number) => INTRO_MS + scenes * SCENE_MS;

/** The show is one long "face" for the Mosaic player: its intro, then one hold. */
export const playerHolds = (scenes: number): number[] => [scenes * SCENE_MS];

/** The same for a video, with the time of its two cards. */
export const videoHolds = (scenes: number): number[] => [scenes * SCENE_MS + 2 * CARD_MS];

/** The scene of a time. `progress` is below 0 in the intro, and 1 at the end of the show. */
export function sceneAt(t: number, scenes: number): { index: number; progress: number } {
  const place = (t - INTRO_MS) / SCENE_MS;
  const index = Math.min(scenes - 1, Math.max(0, Math.floor(place)));
  return { index, progress: Math.min(1, place - index) };
}

/** The start of the scene before or after the scene of `t`. */
export function stepScene(t: number, by: 1 | -1, scenes: number): number {
  const next = Math.min(scenes - 1, Math.max(0, sceneAt(t, scenes).index + by));
  return INTRO_MS + next * SCENE_MS;
}

/** The still moments of a show without motion: one for each scene. */
export const stillCount = (photos: number): number => scenesFor(photos);
export const stillTime = (at: number): number => INTRO_MS + (at + 0.25) * SCENE_MS;

/** The music after the intro, in equal parts of about 8 s with no gap. */
export function slideSpans(totalMs: number): Span[] {
  const count = Math.max(1, Math.round((totalMs - INTRO_MS) / PART_MS));
  const ms = (totalMs - INTRO_MS) / count;
  return Array.from({ length: count }, (_, i) => ({ start: INTRO_MS + i * ms, ms }));
}
