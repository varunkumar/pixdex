import { describe, expect, it } from 'vitest';
import { fmtWhen, legLine } from '../format';
import type { JourneyLeg } from '../types';

const leg = (over: Partial<JourneyLeg> = {}): JourneyLeg => ({ mode: 'car', seconds: 4, km: 14.2, approx: false, line: [[0, 0], [1, 1]], ...over });

describe('fmtWhen', () => {
  it('gives the day and the camera time, with no zone change', () => {
    expect(fmtWhen('2012-06-23T09:12:00')).toBe('23 Jun 2012, 09:12');
    expect(fmtWhen('2012-06-03')).toBe('3 Jun 2012');
    expect(fmtWhen(null)).toBeNull();
    expect(fmtWhen('soon')).toBeNull();
  });
});

describe('legLine', () => {
  it('gives the mode, the distance and the seconds at the pace', () => {
    expect(legLine(leg(), 2, true)).toEqual({ text: '🚗 14 km · 8 s to the next stop', retry: false });
    expect(legLine(leg({ mode: 'flight', seconds: null, km: 812 }), 1, true).text).toBe('✈️ 812 km · 5.2 s to the next stop');
    expect(legLine(leg({ mode: 'walk', km: 0.4 }), 1, true).text).toBe('🚶 400 m · 4 s to the next stop');
  });

  it('says when the route is approximate, still to find, or needs both places', () => {
    expect(legLine(leg({ approx: true }), 1, true)).toEqual({ text: '🚗 ~14 km · 4 s to the next stop · approximate route, trying again…', retry: true });
    expect(legLine(leg({ line: [] }), 1, true).text).toBe('🚗 finding the route…');
    expect(legLine(leg(), 1, false).text).toBe('🚗 needs both places');
  });
});
