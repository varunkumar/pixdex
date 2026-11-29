import { describe, expect, it } from 'vitest';
import { createPlayer } from '../../mosaic/player';
import { INTRO_MS, videoDuration } from '../../mosaic/timeline';
import {
  CARD_MS, FINAL_MS, galaxySpans, momentOf, playerHolds, showMs, stepYear, videoHolds, videoMs, YEAR_MS, yearStart,
} from '../timeline';

describe('galaxy timeline', () => {
  it('has an intro, a step for each year and a final hold', () => {
    expect(showMs(15, 2000)).toBe(2500 + 30000 + 6000);
    expect(videoMs(showMs(15, 2000))).toBe(38500 + 3000);
    expect([YEAR_MS, FINAL_MS, CARD_MS]).toEqual([2000, 6000, 1500]);
  });

  it('names the moment at each boundary', () => {
    expect(momentOf(0, 3, 2000)).toEqual({ kind: 'intro', progress: 0 });
    expect(momentOf(1250, 3, 2000)).toEqual({ kind: 'intro', progress: 0.5 });
    expect(momentOf(2500, 3, 2000)).toEqual({ kind: 'year', index: 0, progress: 0 });
    expect(momentOf(7500, 3, 2000)).toEqual({ kind: 'year', index: 2, progress: 0.5 });
    expect(momentOf(8500, 3, 2000)).toEqual({ kind: 'final' });
    expect(momentOf(99999, 3, 2000)).toEqual({ kind: 'final' });
  });

  it('with no dated photo the show is intro and final', () => {
    expect(showMs(0, 2000)).toBe(8500);
    expect(momentOf(2500, 0, 2000)).toEqual({ kind: 'final' });
    expect(stepYear(0, 1, 0, 2000)).toBe(INTRO_MS);
    expect(stepYear(8000, -1, 0, 2000)).toBe(0);
  });

  it('steps from year to year, and into and out of the ends', () => {
    expect(stepYear(0, 1, 3, 2000)).toBe(yearStart(0, 2000));
    expect(stepYear(yearStart(1, 2000) + 700, 1, 3, 2000)).toBe(yearStart(2, 2000));
    expect(stepYear(yearStart(2, 2000), 1, 3, 2000)).toBe(8500);
    expect(stepYear(9000, 1, 3, 2000)).toBe(8500);
    expect(stepYear(9000, -1, 3, 2000)).toBe(yearStart(2, 2000));
    expect(stepYear(yearStart(0, 2000) + 100, -1, 3, 2000)).toBe(0);
  });

  it('runs in a player of one face, which stops at the end and starts again', () => {
    const total = showMs(2, 1000);
    const player = createPlayer({ faces: 1, t: 0, paused: false, reduced: false, holds: playerHolds(2, 1000) });
    player.start(0);
    for (let now = 100; now <= total + 200; now += 100) player.tick(now);
    expect(player.get()).toMatchObject({ t: total, paused: true });
    player.toggle(total + 300);
    expect(player.get()).toMatchObject({ t: 0, paused: false });
  });

  it('gives a video a card at each end', () => {
    expect(videoDuration(1, videoHolds(2, 1000))).toBe(showMs(2, 1000) + 2 * CARD_MS);
  });

  it('splits the music after the intro into parts of about 8 s with no gap', () => {
    for (const total of [showMs(0, 2000), showMs(15, 2000), videoMs(showMs(37, 5000))]) {
      const spans = galaxySpans(total);
      expect(spans[0].start).toBe(INTRO_MS);
      spans.slice(1).forEach((span, i) => expect(span.start).toBeCloseTo(spans[i].start + spans[i].ms));
      const end = spans[spans.length - 1];
      expect(end.start + end.ms).toBeCloseTo(total);
      expect(Math.abs(spans[0].ms - 8000)).toBeLessThanOrEqual(4000);
    }
  });
});
