/** The galaxy show as a function of one time in milliseconds: the intro, a step for each year, and a final hold. */
import { CARD_MS } from '../mosaic/cards';
import type { Span } from '../mosaic/music/synth';
import { INTRO_MS } from '../mosaic/timeline';

/** The default time for each year, and the limits of the viewer's choice. */
export const YEAR_MS = 2000;
export const YEAR_MIN_MS = 1000;
export const YEAR_MAX_MS = 5000;
export const FINAL_MS = 6000;
export { CARD_MS };
/** The length that the music parts are near to. */
const PART_MS = 8000;

export type GalaxyMoment =
  | { kind: 'intro'; progress: number }
  | { kind: 'year'; index: number; progress: number }
  | { kind: 'final' };

export const yearStart = (index: number, yearMs: number) => INTRO_MS + index * yearMs;

export const showMs = (years: number, yearMs: number) => yearStart(years, yearMs) + FINAL_MS;

export const videoMs = (show: number) => show + 2 * CARD_MS;

/** The show is one long "face" for the Mosaic player: its intro, then one hold. */
export const playerHolds = (years: number, yearMs: number): number[] => [years * yearMs + FINAL_MS];

/** The same for a video, with the time of its two cards. */
export const videoHolds = (years: number, yearMs: number): number[] => [videoMs(playerHolds(years, yearMs)[0])];

export function momentOf(t: number, years: number, yearMs: number): GalaxyMoment {
  if (t < INTRO_MS) return { kind: 'intro', progress: Math.max(0, t) / INTRO_MS };
  const index = Math.floor((t - INTRO_MS) / yearMs);
  if (index >= years) return { kind: 'final' };
  return { kind: 'year', index, progress: (t - yearStart(index, yearMs)) / yearMs };
}

/** The time of the same moment after a change of the time for each year. */
export function sameMoment(t: number, years: number, from: number, to: number): number {
  const moment = momentOf(t, years, from);
  if (moment.kind === 'intro') return t;
  if (moment.kind === 'year') return yearStart(moment.index, to) + moment.progress * to;
  return yearStart(years, to) + t - yearStart(years, from);
}

/** The time one year later or earlier: the intro is before the first year and the final hold after the last. */
export function stepYear(t: number, by: 1 | -1, years: number, yearMs: number): number {
  const moment = momentOf(t, years, yearMs);
  const at = moment.kind === 'intro' ? -1 : moment.kind === 'year' ? moment.index : years;
  const next = Math.min(years, Math.max(-1, at + by));
  return next < 0 ? 0 : yearStart(next, yearMs);
}

/** The music after the intro, in equal parts of about 8 s with no gap. */
export function galaxySpans(totalMs: number): Span[] {
  const count = Math.max(1, Math.round((totalMs - INTRO_MS) / PART_MS));
  const ms = (totalMs - INTRO_MS) / count;
  return Array.from({ length: count }, (_, i) => ({ start: INTRO_MS + i * ms, ms }));
}
