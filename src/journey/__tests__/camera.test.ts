import { describe, expect, it } from 'vitest';
import { cameraAt, fitZoom } from '../camera';
import { flightLine, km } from '../geo';
import { buildTimeline } from '../timeline';
import { DEFAULT_LOOK } from '../stops';
import type { JourneyData, JourneyStop, LngLat } from '../types';

const stop = (id: string, at: LngLat): JourneyStop => ({ id, kind: 'manual', name: id, lat: at[1], lon: at[0], album: null, picks: [], seconds: null });
const A: LngLat = [0, 0];
const B: LngLat = [0.01, 0];
const C: LngLat = [10, 0];
const data: JourneyData = {
  version: 1,
  stops: [stop('a', A), stop('b', B), stop('c', C)],
  legs: [
    { mode: 'walk', seconds: null, km: km(A, B), approx: false, line: [A, [0.005, 0], B] },
    { mode: 'flight', seconds: null, km: km(B, C), approx: false, line: flightLine(B, C) },
  ],
  look: DEFAULT_LOOK,
  pace: 1,
};
const timeline = buildTimeline(data);
const legSeg = (i: number) => timeline.segments.find((s) => s.kind === 'leg' && s.index === i)!;
const near = (p: LngLat, q: LngLat, tol = 1e-6) => Math.abs(p[0] - q[0]) < tol && Math.abs(p[1] - q[1]) < tol;

describe('cameraAt', () => {
  it('puts the vehicle at the first stop at the leg start, heading east', () => {
    const f = cameraAt(data, timeline, legSeg(0).start + 1e-9);
    expect(f.vehicle?.mode).toBe('walk');
    expect(near(f.vehicle!.at, A, 1e-5)).toBe(true);
    expect(f.vehicle!.heading).toBeCloseTo(90, 0);
  });

  it('keeps the vehicle on the line in the middle and follows it with the camera', () => {
    const s = legSeg(0);
    const f = cameraAt(data, timeline, (s.start + s.end) / 2);
    expect(f.vehicle!.at[1]).toBeCloseTo(0, 9);
    expect(f.vehicle!.at[0]).toBeGreaterThan(0.004);
    expect(f.vehicle!.at[0]).toBeLessThan(0.006);
    expect(f.vehicle!.heading).toBeCloseTo(90, 0);
    expect(f.vehicle!.moving).toBe(true);
    expect(near(f.center, f.vehicle!.at)).toBe(true);
    expect(f.travelled).toBeGreaterThan(0);
  });

  it('puts the vehicle at the next stop at the leg end', () => {
    const f = cameraAt(data, timeline, legSeg(0).end - 1e-9);
    expect(near(f.vehicle!.at, B, 1e-5)).toBe(true);
  });

  it('zooms out in the middle of a long leg', () => {
    const s = legSeg(1);
    const start = cameraAt(data, timeline, s.start + 1e-6);
    const mid = cameraAt(data, timeline, (s.start + s.end) / 2);
    expect(mid.zoom).toBeLessThan(start.zoom - 2);
  });

  it('shows the card of a stop with picks, and no vehicle in the outro', () => {
    const withPick = { ...data, stops: data.stops.map((s, i) => (i === 1 ? { ...s, picks: [{ photoId: 'p1', album: 'x' }] } : s)) };
    const tl = buildTimeline(withPick);
    const s = tl.segments.find((x) => x.kind === 'stop' && x.index === 1)!;
    expect(cameraAt(withPick, tl, (s.start + s.end) / 2).card).toBe(1);
    expect(cameraAt(withPick, tl, tl.total).vehicle).toBeNull();
  });

  it('skips a stop that has no place', () => {
    const blank = { ...data.stops[1], lat: null, lon: null };
    const d = { ...data, stops: [data.stops[0], blank, data.stops[2]], legs: [{ ...data.legs[0], line: [] }, { ...data.legs[1], line: [] }] };
    const f = cameraAt(d, buildTimeline(d), 3);
    expect(Number.isFinite(f.zoom)).toBe(true);
    expect(f.center.every(Number.isFinite)).toBe(true);
  });
});

describe('fitZoom', () => {
  it('gives a lower zoom for a wider area', () => {
    expect(fitZoom([A, B])).toBeGreaterThan(fitZoom([A, C]));
  });
});

describe('a journey across 180', () => {
  const NADI: LngLat = [177.4, -17.8];
  const APIA: LngLat = [-171.8, -13.8];
  const across = (line: LngLat[]): JourneyData => ({
    version: 1,
    stops: [stop('nadi', NADI), stop('apia', APIA)],
    legs: [{ mode: 'flight', seconds: null, km: km(NADI, APIA), approx: false, line }],
    look: DEFAULT_LOOK,
    pace: 1,
  });
  const lonOf = (d: JourneyData, kind: 'stop' | 'outro', index: number, f: number) => {
    const tl = buildTimeline(d);
    const s = tl.segments.find((x) => x.kind === kind && (kind === 'outro' || x.index === index))!;
    return cameraAt(d, tl, s.start + (s.end - s.start) * f).center[0];
  };

  it('keeps the camera at the end of the flight line at the second stop', () => {
    const d = across(flightLine(NADI, APIA));
    const end = d.legs[0].line[d.legs[0].line.length - 1][0];
    expect(Math.abs(lonOf(d, 'stop', 1, 0.5) - end)).toBeLessThan(0.01);
  });

  it('keeps the outro between the two stops, not on the far side of the world', () => {
    for (const line of [flightLine(NADI, APIA), []]) {
      const lon = lonOf(across(line), 'outro', 0, 0.5);
      expect(lon).toBeGreaterThan(177);
      expect(lon).toBeLessThan(189);
    }
  });
});
