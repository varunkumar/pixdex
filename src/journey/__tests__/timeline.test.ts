import { describe, expect, it } from 'vitest';
import { at, buildTimeline, musicSpans, REEL_MAX } from '../timeline';
import type { JourneyData, JourneyLeg, JourneyStop } from '../types';

const stop = (picks = 1, seconds: number | null = null): JourneyStop => ({
  id: crypto.randomUUID(),
  kind: 'manual',
  name: 's',
  lat: 0,
  lon: 0,
  album: 'A',
  picks: Array.from({ length: picks }, (_, i) => ({ photoId: `p${i}`, album: 'A' })),
  seconds,
});
const leg = (km: number, mode: JourneyLeg['mode'] = 'car', seconds: number | null = null): JourneyLeg => ({ mode, seconds, km, approx: false, line: [] });
const journey = (stops: JourneyStop[], legs: JourneyLeg[], pace: JourneyData['pace'] = 1): JourneyData => ({
  version: 1,
  stops,
  legs,
  look: { theme: 'light', car: 'sedan', colors: { car: '#d7262e', plane: '#1f5fd6', walk: '#1f9d55' } },
  pace,
});
const car10 = 2.6 + Math.log10(11) * 0.9;

describe('timeline', () => {
  it('default times', () => {
    const t = buildTimeline(journey([stop(), stop()], [leg(10)]));
    expect(t.segments.map((s) => s.kind)).toEqual(['intro', 'stop', 'leg', 'stop', 'outro']);
    expect(t.total).toBeCloseTo(1.6 + 2.6 + car10 + 2.6 + 2.8, 6);
    expect(t.segments[2]).toMatchObject({ index: 0, start: 4.2 });
    expect(REEL_MAX).toBe(90);
  });

  it('flight is 5.2', () => {
    const t = buildTimeline(journey([stop(), stop()], [leg(3000, 'flight')]));
    expect(t.segments[2].end - t.segments[2].start).toBeCloseTo(5.2, 6);
  });

  it('leg clamps at 5', () => {
    const t = buildTimeline(journey([stop(), stop()], [leg(1e9, 'car')]));
    expect(t.segments[2].end - t.segments[2].start).toBeCloseTo(5, 6);
  });

  it('pace 1.4 scales all', () => {
    const normal = buildTimeline(journey([stop(), stop()], [leg(10)])).total;
    expect(buildTimeline(journey([stop(), stop()], [leg(10)], 1.4)).total).toBeCloseTo(normal * 1.4, 6);
  });

  it('overrides win over auto and are scaled by pace', () => {
    const t = buildTimeline(journey([stop(1, 4), stop()], [leg(10, 'car', 8)], 0.7));
    expect(t.segments[1].end - t.segments[1].start).toBeCloseTo(4 * 0.7, 6);
    expect(t.segments[2].end - t.segments[2].start).toBeCloseTo(8 * 0.7, 6);
  });

  it('stop without picks is 1.0', () => {
    const t = buildTimeline(journey([stop(0)], []));
    expect(t.segments[1].end - t.segments[1].start).toBeCloseTo(1, 6);
  });

  it('at() at the end returns outro progress 1', () => {
    const t = buildTimeline(journey([stop(), stop()], [leg(10)]));
    expect(at(t, t.total)).toMatchObject({ segment: { kind: 'outro' }, progress: 1 });
    expect(at(t, t.total + 5).progress).toBe(1);
    expect(at(t, 0)).toMatchObject({ segment: { kind: 'intro' }, progress: 0 });
  });

  it('leg progress is eased', () => {
    const t = buildTimeline(journey([stop(), stop()], [leg(10)]));
    const s = t.segments[2];
    const quarter = at(t, s.start + (s.end - s.start) / 4);
    expect(quarter.segment.kind).toBe('leg');
    expect(quarter.progress).toBeLessThan(0.25);
    expect(at(t, (s.start + s.end) / 2).progress).toBeCloseTo(0.5, 6);
  });
});

describe('musicSpans', () => {
  it('gives one part for the intro, one for each stop with its leg, and one for the outro, after the card', () => {
    const tl = buildTimeline(journey([stop(), stop(1, 4)], [leg(10, 'car', 3)]));
    const spans = musicSpans(tl, 1500);
    expect(spans.map((s) => s.ms)).toEqual([3100, 5600, 4000, 4300]);
    expect(spans[0].start).toBe(0);
    expect(spans[1].start).toBe(3100);
    expect(spans[3].start + spans[3].ms).toBe(1500 + tl.total * 1000 + 1500);
  });
});
