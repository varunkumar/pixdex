import { clamp } from './geo';
import type { JourneyData, JourneyLeg, JourneyStop } from './types';

/** A Reel is at most 90 s. A longer journey gets a warning, not a block. */
export const REEL_MAX = 90;
export const INTRO = 1.6;
export const OUTRO = 2.8;
export const STOP_OVERRIDES = [1.5, 2.5, 4] as const;
export const LEG_OVERRIDES = [2, 3, 4, 6, 8] as const;

export interface Segment {
  kind: 'intro' | 'stop' | 'leg' | 'outro';
  /** The stop or leg index; 0 for the intro and the outro. */
  index: number;
  start: number;
  end: number;
}

export interface Timeline {
  segments: Segment[];
  total: number;
}

/** Seconds at pace 1: 2.6 with picks, 1.0 without, or the owner's time. */
export const stopSeconds = (s: JourneyStop): number => s.seconds ?? (s.picks.length ? 2.6 : 1);

/** Seconds at pace 1: a flight 5.2, else clamp(2.6 + log10(1 + km) x 0.9, 2.6, 5), or the owner's time. */
export const legSeconds = (l: JourneyLeg): number =>
  l.seconds ?? (l.mode === 'flight' ? 5.2 : clamp(2.6 + Math.log10(1 + l.km) * 0.9, 2.6, 5));

/** The times of the video: intro, then each stop with the leg after it, then the outro. Pace scales all times. */
export function buildTimeline(data: JourneyData): Timeline {
  const segments: Segment[] = [];
  let t = 0;
  const add = (kind: Segment['kind'], index: number, seconds: number) => {
    segments.push({ kind, index, start: t, end: t + seconds * data.pace });
    t += seconds * data.pace;
  };
  add('intro', 0, INTRO);
  data.stops.forEach((s, i) => {
    add('stop', i, stopSeconds(s));
    const leg = data.legs[i];
    if (leg && i < data.stops.length - 1) add('leg', i, legSeconds(leg));
  });
  add('outro', 0, OUTRO);
  return { segments, total: t };
}

const ease = (f: number) => 0.5 - 0.5 * Math.cos(Math.PI * f);

/** The segment at time `t` (clamped to the video) and the progress in it, 0 to 1. Leg progress is eased. */
export function at(timeline: Timeline, t: number): { segment: Segment; progress: number } {
  const { segments } = timeline;
  const time = clamp(t, 0, timeline.total);
  let lo = 0;
  let hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segments[mid].start <= time) lo = mid;
    else hi = mid - 1;
  }
  const segment = segments[lo];
  const span = segment.end - segment.start;
  const linear = span > 0 ? clamp((time - segment.start) / span, 0, 1) : 1;
  return { segment, progress: segment.kind === 'leg' ? ease(linear) : linear };
}

/**
 * The parts of the music, in ms of the video, after a card of `leadMs` at each end: the intro with the first card, each
 * stop with the leg after it, and the outro with the end card.
 */
export function musicSpans(timeline: Timeline, leadMs: number): { start: number; ms: number }[] {
  const ms = (s: number) => Math.round(s * 1000);
  const starts = timeline.segments.filter((s) => s.kind !== 'leg').map((s) => (s.kind === 'intro' ? 0 : leadMs + ms(s.start)));
  const end = 2 * leadMs + ms(timeline.total);
  return starts.map((start, i) => ({ start, ms: (i + 1 < starts.length ? starts[i + 1] : end) - start }));
}
