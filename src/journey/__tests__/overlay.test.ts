import { describe, expect, it } from 'vitest';
import { buildOverlay, dateSpan, depthOf, fmtKm, NEAR, overlayText } from '../overlay';
import { cameraAt } from '../camera';
import { buildTimeline, DEFAULT_CARDS } from '../timeline';
import { DEFAULT_LOOK } from '../stops';
import type { JourneyData, LngLat } from '../types';

const data: JourneyData = {
  version: 1,
  stops: [
    { id: 'a', kind: 'manual', name: 'Monterey, CA', lat: 0, lon: 0, album: null, picks: [{ photoId: 'p1', album: 'x' }], seconds: null },
    { id: 'b', kind: 'manual', name: 'Carmel', lat: 0, lon: 0.1, album: null, picks: [], seconds: null },
  ],
  legs: [{ mode: 'car', seconds: null, km: 11.1, approx: true, line: [[0, 0], [0.1, 0]] }],
  look: DEFAULT_LOOK,
  pace: 1,
  cards: { open: { ...DEFAULT_CARDS.open, on: false }, close: { ...DEFAULT_CARDS.close, on: false } },
};
const tl = buildTimeline(data);
const project = ([x, y]: [number, number]): [number, number] => [180 + x * 1000, 320 - y * 1000];
const text = { title: 'Coast', sub: '2026', stats: '2 stops', closeStats: '2 stops · 3 days', credit: '© OSM' };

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

describe('overlayText', () => {
  it('gives the stats, the days on the closing card, and the credit', () => {
    const t = overlayText(data, 'Coast', 'Jun 2012', { days: 5, credit: '© OSM' });
    expect(t).toMatchObject({ title: 'Coast', sub: 'Jun 2012', stats: '2 stops · 11 km', closeStats: '2 stops · 11 km · 5 days', credit: '© OSM' });
    expect(overlayText(data, 'Coast', '', { days: 1 }).closeStats).toBe('2 stops · 11 km · 1 day');
    expect(overlayText(data, 'Coast', '').closeStats).toBe('2 stops · 11 km');
  });
});

describe('the near plane (red lines)', () => {
  // A long leg seen from its end, zoomed in and tilted: its start is far behind the camera.
  const long: JourneyData = {
    ...data,
    stops: [data.stops[0], { ...data.stops[1], lat: 1, lon: 0 }],
    legs: [{ ...data.legs[0], line: [[0, 0], [0, 0.5], [0, 1]] }],
  };
  const frame = { ...cameraAt(long, buildTimeline(long), 0), kind: 'stop' as const, center: [0, 1] as LngLat, zoom: 12, bearing: 0, pitch: 50, drawn: { full: 1, partKm: 0 }, reached: 1, card: -1 };

  it('the centre of the map is at the camera distance, and a point far behind is negative', () => {
    expect(depthOf(frame, [0, 1])).toBeCloseTo(960, 3);
    expect(depthOf(frame, [0, 1.01])).toBeGreaterThan(960);
    expect(depthOf(frame, [0, 0])).toBeLessThan(0);
  });

  it('never projects a point behind the camera, and keeps the part of the line in front', () => {
    const seen: LngLat[] = [];
    const spy = (p: LngLat): [number, number] => {
      seen.push(p);
      return project(p);
    };
    const o = buildOverlay(frame, long, spy, text, 0);
    expect(seen.length).toBeGreaterThan(0);
    for (const p of seen) expect(depthOf(frame, p)).toBeGreaterThanOrEqual(NEAR - 1e-6);
    expect(o.lines).toHaveLength(1);
    const pts = o.lines[0].pts;
    expect(pts[pts.length - 1]).toEqual(project([0, 1]));
    // The first stop is behind the camera: it has no pin.
    expect(o.pins.map((p) => p.n)).toEqual([2]);
  });
});

describe('pins', () => {
  const three: JourneyData = {
    ...data,
    stops: [...data.stops, { ...data.stops[1], id: 'c', name: 'Big Sur', lon: 0.2 }],
    legs: [...data.legs, { ...data.legs[0], line: [[0.1, 0], [0.2, 0]] }],
  };
  const tl3 = buildTimeline(three);

  it('numbers each stop, greys the stops not reached, and marks the current stop', () => {
    const seg = tl3.segments.find((s) => s.kind === 'stop' && s.index === 1)!;
    const o = buildOverlay(cameraAt(three, tl3, (seg.start + seg.end) / 2), three, project, text, 0);
    expect(o.pins.map((p) => [p.n, p.future, p.current])).toEqual([
      [1, false, false],
      [2, false, true],
      [3, true, false],
    ]);
  });

  it('a stop with no place has no pin', () => {
    const noPlace: JourneyData = { ...three, stops: three.stops.map((s) => (s.id === 'b' ? { ...s, lat: null, lon: null } : s)) };
    const tlN = buildTimeline(noPlace);
    const seg = tlN.segments.find((s) => s.kind === 'stop' && s.index === 2)!;
    const o = buildOverlay(cameraAt(noPlace, tlN, (seg.start + seg.end) / 2), noPlace, project, text, 0);
    expect(o.pins.map((p) => p.n)).toEqual([1, 3]);
  });

  it('the current pin hops when the stop starts, then rests', () => {
    const seg = tl3.segments.find((s) => s.kind === 'stop' && s.index === 1)!;
    const pinAt = (f: number) => buildOverlay(cameraAt(three, tl3, seg.start + f * (seg.end - seg.start)), three, project, text, 0).pins[1];
    expect(pinAt(0.02).hop).toBeLessThan(-5);
    expect(pinAt(0.9).hop).toBe(0);
  });

  it('the current pin does not hop with reduced motion', () => {
    const seg = tl3.segments.find((s) => s.kind === 'stop' && s.index === 1)!;
    const o = buildOverlay(cameraAt(three, tl3, seg.start + 0.02 * (seg.end - seg.start)), three, project, text, 0, { still: true });
    expect(o.pins[1]).toMatchObject({ current: true, hop: 0 });
  });

  it('the photo card carries the stop number', () => {
    const seg = tl3.segments.find((s) => s.kind === 'stop' && s.index === 0)!;
    expect(buildOverlay(cameraAt(three, tl3, (seg.start + seg.end) / 2), three, project, text, 0).card?.n).toBe(1);
  });
});

describe('the cards', () => {
  const withCards: JourneyData = { ...data, cards: DEFAULT_CARDS };
  const tlc = buildTimeline(withCards);

  it('the opening card shows the first pick, the title and the stats, and the intro has no title box', () => {
    const o = buildOverlay(cameraAt(withCards, tlc, 0.5), withCards, project, text, 0.5);
    expect(o.open).toMatchObject({ photo: 'p1', title: 'Coast', sub: '2026', stats: '2 stops' });
    const intro = tlc.segments.find((s) => s.kind === 'intro')!;
    expect(buildOverlay(cameraAt(withCards, tlc, intro.start + 0.1), withCards, project, text, 0).title).toBeNull();
  });

  it('the opening card uses its own text and photo, and no stats when they are off', () => {
    const own = { ...withCards, cards: { ...DEFAULT_CARDS, open: { ...DEFAULT_CARDS.open, text: 'Road trip', stats: false, photoId: 'p1' } } };
    expect(buildOverlay(cameraAt(own, tlc, 0.5), own, project, text, 0).open).toMatchObject({ photo: 'p1', title: 'Road trip', stats: null });
  });

  it('the opening card uses its own subtitle, or the date range when it has none', () => {
    const own = { ...withCards, cards: { ...DEFAULT_CARDS, open: { ...DEFAULT_CARDS.open, sub: 'Summer 2012' } } };
    expect(buildOverlay(cameraAt(own, tlc, 0.5), own, project, text, 0).open?.sub).toBe('Summer 2012');
    expect(buildOverlay(cameraAt(withCards, tlc, 0.5), withCards, project, text, 0).open?.sub).toBe(text.sub);
  });

  it('the closing card has "Until next time", the stats with days, and the credit; the outro has no title box', () => {
    const o = buildOverlay(cameraAt(withCards, tlc, tlc.total), withCards, project, text, tlc.total);
    expect(o.close).toMatchObject({ text: 'Until next time', stats: '2 stops · 3 days', credit: '© OSM' });
    expect(o.credit).toBeNull();
    const outro = tlc.segments.find((s) => s.kind === 'outro')!;
    expect(buildOverlay(cameraAt(withCards, tlc, outro.end - 0.01), withCards, project, text, 0).title).toBeNull();
  });

  it('with the closing card off, the credit is in the corner', () => {
    expect(buildOverlay(cameraAt(data, tl, 1), data, project, text, 1).credit).toBe('© OSM');
  });
});

describe('dateSpan', () => {
  it('gives the dates of the journey and its days', () => {
    expect(dateSpan(['2012-06-23T09:12:00'])).toEqual({ sub: '23 Jun 2012', days: 1 });
    expect(dateSpan(['2012-06-28T10:00:00', '2012-06-23T09:12:00'])).toEqual({ sub: '23–28 Jun 2012', days: 6 });
    expect(dateSpan(['2012-06-23T09:00:00', '2012-07-02T09:00:00'])).toEqual({ sub: '23 Jun – 2 Jul 2012', days: 10 });
    expect(dateSpan(['2012-12-30T09:00:00', '2013-01-02T09:00:00'])).toEqual({ sub: '30 Dec 2012 – 2 Jan 2013', days: 4 });
  });

  it('gives nothing without dates', () => {
    expect(dateSpan([])).toEqual({ sub: '', days: null });
    expect(dateSpan(['bad'])).toEqual({ sub: '', days: null });
  });
});
