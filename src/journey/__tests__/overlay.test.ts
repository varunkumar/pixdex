import { describe, expect, it } from 'vitest';
import { buildOverlay, fmtKm } from '../overlay';
import { cameraAt } from '../camera';
import { buildTimeline } from '../timeline';
import { DEFAULT_LOOK } from '../stops';
import type { JourneyData } from '../types';

const data: JourneyData = {
  version: 1,
  stops: [
    { id: 'a', kind: 'manual', name: 'Monterey, CA', lat: 0, lon: 0, album: null, picks: [{ photoId: 'p1', album: 'x' }], seconds: null },
    { id: 'b', kind: 'manual', name: 'Carmel', lat: 0, lon: 0.1, album: null, picks: [], seconds: null },
  ],
  legs: [{ mode: 'car', seconds: null, km: 11.1, approx: true, line: [[0, 0], [0.1, 0]] }],
  look: DEFAULT_LOOK,
  pace: 1,
};
const tl = buildTimeline(data);
const project = ([x, y]: [number, number]): [number, number] => [180 + x * 1000, 320 - y * 1000];
const text = { title: 'Coast', sub: '2026', outro: '2 stops' };

describe('fmtKm', () => {
  it('gives metres, one decimal, or whole km', () => {
    expect(fmtKm(0.234)).toBe('230 m');
    expect(fmtKm(4.26)).toBe('4.3 km');
    expect(fmtKm(1234.4)).toBe('1,234 km');
  });
});

describe('buildOverlay', () => {
  it('marks an approximate distance with ~ and turns the car to the screen heading', () => {
    const seg = tl.segments.find((s) => s.kind === 'leg')!;
    const t = (seg.start + seg.end) / 2;
    const o = buildOverlay(cameraAt(data, tl, t), data, project, text, t);
    expect(o.pill?.text).toMatch(/^~\d/);
    expect(o.vehicle?.image).toBe('sedan');
    expect(o.vehicle?.rotate).toBeCloseTo(90, 0);
  });

  it('shows the card of the first stop with its caption before the comma', () => {
    const seg = tl.segments.find((s) => s.kind === 'stop' && s.index === 0)!;
    const o = buildOverlay(cameraAt(data, tl, (seg.start + seg.end) / 2), data, project, text, 0);
    expect(o.card).toMatchObject({ photos: ['p1'], caption: 'Monterey' });
  });

  it('shows the title in the intro and the outro text at the end', () => {
    expect(buildOverlay(cameraAt(data, tl, 0), data, project, text, 0).title).toMatchObject({ text: 'Coast', sub: '2026' });
    expect(buildOverlay(cameraAt(data, tl, tl.total), data, project, text, tl.total).title).toMatchObject({ text: '2 stops', sub: 'Coast' });
  });
});

describe('the distance pill', () => {
  it('stays above the head of a walker', () => {
    const walk = { ...data, legs: [{ ...data.legs[0], mode: 'walk' as const }] };
    const tlw = buildTimeline(walk);
    const seg = tlw.segments.find((s) => s.kind === 'leg')!;
    const o = buildOverlay(cameraAt(walk, tlw, (seg.start + seg.end) / 2), walk, project, text, 0);
    expect(o.vehicle!.y - o.pill!.y).toBeGreaterThanOrEqual(60);
  });
});
