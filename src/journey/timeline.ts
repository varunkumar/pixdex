import { clamp } from './geo';
import type { JourneyCards, JourneyData, JourneyLeg, JourneyStop } from './types';

/** A Reel is at most 90 s. A longer journey gets a warning, not a block. */
export const REEL_MAX = 90;
export const INTRO = 1.6;
export const OUTRO = 2.8;
export const STOP_OVERRIDES = [1.5, 2.5, 4] as const;
export const LEG_OVERRIDES = [2, 3, 4, 6, 8] as const;

export interface Segment {
  kind: 'open' | 'intro' | 'stop' | 'leg' | 'outro' | 'close';
  /** The stop or leg index; 0 for the cards, the intro and the outro. */
  index: number;
  start: number;
  end: number;
}

export interface Timeline {
  segments: Segment[];
  total: number;
}

export const DEFAULT_CARDS: JourneyCards = {
  open: { on: true, text: null, stats: true, seconds: 2, photoId: null },
  close: { on: true, text: null, stats: true, seconds: 2, photoId: null },
};

/** The cards of a journey. A journey saved before the cards had cards in its video: it gets both, on. */
export const cardsOf = (data: JourneyData): JourneyCards => data.cards ?? DEFAULT_CARDS;

/** Seconds at pace 1: 2.6 with picks, 1.0 without, or the owner's time. */
export const stopSeconds = (s: JourneyStop): number => s.seconds ?? (s.picks.length ? 2.6 : 1);

/** Seconds at pace 1: a flight 5.2, else clamp(2.6 + log10(1 + km) x 0.9, 2.6, 5), or the owner's time. */
export const legSeconds = (l: JourneyLeg): number =>
  l.seconds ?? (l.mode === 'flight' ? 5.2 : clamp(2.6 + Math.log10(1 + l.km) * 0.9, 2.6, 5));

/**
 * The times of the video: the opening card, the intro, each stop with the leg after it, the outro and the closing card.
 * Pace scales all times but the cards.
 */
export function buildTimeline(data: JourneyData): Timeline {
  const segments: Segment[] = [];
  const cards = cardsOf(data);
  let t = 0;
  const add = (kind: Segment['kind'], index: number, seconds: number, scale = data.pace) => {
    segments.push({ kind, index, start: t, end: t + seconds * scale });
    t += seconds * scale;
  };
  if (cards.open.on) add('open', 0, cards.open.seconds, 1);
  add('intro', 0, INTRO);
  data.stops.forEach((s, i) => {
    add('stop', i, stopSeconds(s));
    const leg = data.legs[i];
    if (leg && i < data.stops.length - 1) add('leg', i, legSeconds(leg));
  });
  add('outro', 0, OUTRO);
  if (cards.close.on) add('close', 0, cards.close.seconds, 1);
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
 * The parts of the music, in ms of the video: the intro (with the opening card), each stop with the leg after it, and
 * the outro (with the closing card).
 */
export function musicSpans(timeline: Timeline, cardMs = 0): { start: number; ms: number }[] {
  const ms = (s: number) => Math.round(s * 1000);
  // The PixdeX cards of a video (`cardMs` each) go with the first and the last part.
  const starts = timeline.segments
    .filter((s) => s.kind === 'intro' || s.kind === 'stop' || s.kind === 'outro')
    .map((s) => (s.kind === 'intro' ? 0 : ms(s.start) + cardMs));
  const end = ms(timeline.total) + 2 * cardMs;
  return starts.map((start, i) => ({ start, ms: (i + 1 < starts.length ? starts[i + 1] : end) - start }));
}

/** The blocks of the player's timeline in ms: the cards, and one block for each stop with the leg after it. The intro goes with the first stop and the outro with the last. */
export function barBlocks(timeline: Timeline): { start: number; ms: number; card: boolean }[] {
  const ms = (s: number) => Math.round(s * 1000);
  const open = timeline.segments.find((s) => s.kind === 'open');
  const close = timeline.segments.find((s) => s.kind === 'close');
  const first = open ? ms(open.end) : 0;
  const last = close ? ms(close.start) : ms(timeline.total);
  const starts = [first, ...timeline.segments.filter((s) => s.kind === 'stop' && s.index > 0).map((s) => ms(s.start))];
  const blocks = starts.map((start, i) => ({ start, ms: (starts[i + 1] ?? last) - start, card: false }));
  return [
    ...(open ? [{ start: 0, ms: first, card: true }] : []),
    ...blocks,
    ...(close ? [{ start: last, ms: ms(timeline.total) - last, card: true }] : []),
  ];
}
