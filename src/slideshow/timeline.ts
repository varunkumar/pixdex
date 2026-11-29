/** The slideshow as a function of one time in milliseconds: the intro, then a scene of 6 s after another. */
import { CARD_MS } from '../mosaic/cards';
import type { Span } from '../mosaic/music/synth';
import { INTRO_MS } from '../mosaic/timeline';

/** An album with fewer photos has no slideshow. */
export const MIN_SLIDESHOW_PHOTOS = 12;
export const SCENE_MS = 6000;
/** The photos that one scene brings. */
export const PER_SCENE = 10;
export const MINUTES = [1, 2, 3] as const;
export type Minutes = (typeof MINUTES)[number];
const SCENES_PER_MINUTE = 60_000 / SCENE_MS;
/** The length that the music parts are near to. */
const PART_MS = 8000;

export const scenesFor = (minutes: Minutes, photos: number): number =>
  Math.max(1, Math.min(minutes * SCENES_PER_MINUTE, Math.ceil(photos / PER_SCENE)));

/** A length shows only if the album has more photos than the length below it uses. */
export const lengthsFor = (photos: number): Minutes[] =>
  MINUTES.filter((minutes) => minutes === 1 || photos > (minutes - 1) * SCENES_PER_MINUTE * PER_SCENE);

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

/** The still moments of a show without motion: each screen of photos, 10 on a wide screen and 5 on an upright one. */
export const stillCount = (photos: number, upright: boolean): number => Math.ceil(photos / stillSize(upright));
export const stillTime = (at: number, upright: boolean): number =>
  INTRO_MS + ((at * stillSize(upright)) / PER_SCENE + 0.25) * SCENE_MS;
const stillSize = (upright: boolean) => (upright ? PER_SCENE / 2 : PER_SCENE);

/** The music after the intro, in equal parts of about 8 s with no gap. */
export function slideSpans(totalMs: number): Span[] {
  const count = Math.max(1, Math.round((totalMs - INTRO_MS) / PART_MS));
  const ms = (totalMs - INTRO_MS) / count;
  return Array.from({ length: count }, (_, i) => ({ start: INTRO_MS + i * ms, ms }));
}
