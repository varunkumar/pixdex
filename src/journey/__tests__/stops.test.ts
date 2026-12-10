import { describe, expect, it } from 'vitest';
import { addAlbum, addSpot, albumStop, blankJourney, buildStops, candidates, capStops, gpsStops, removeAlbum, spareSpots } from '../stops';
import type { JourneyAlbumPhotos, JourneyData, JourneyPhoto, JourneyStop } from '../types';

let seq = 0;
const photo = (lat: number, lon: number, extra: Partial<JourneyPhoto> = {}): JourneyPhoto => {
  seq += 1;
  return { id: `p${seq}`, contentHash: `h${seq}`, dateTime: `2026-03-05T10:${String(seq % 60).padStart(2, '0')}:00`, lat, lon, place: null, score: 5, ...extra };
};
const album = (name: string, gps: JourneyPhoto[], extra: Partial<JourneyAlbumPhotos> = {}): JourneyAlbumPhotos => ({
  name,
  date: '2026-03-05',
  place: null,
  gps,
  top: [...gps].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 10),
  ...extra,
});
const LOOK = { theme: 'light', car: 'sedan', colors: { car: '#d7262e', plane: '#1f5fd6', walk: '#1f9d55' } } as const;
const data = (stops: JourneyStop[]): JourneyData => ({
  version: 1,
  stops,
  legs: stops.slice(1).map(() => ({ mode: 'car', seconds: 3, km: 1, approx: false, line: [[0, 0], [1, 1]] })),
  look: { ...LOOK, colors: { ...LOOK.colors } },
  pace: 1,
});

describe('stops', () => {
  it('one photo gives one stop', () => {
    const stops = gpsStops(album('A', [photo(40.7, -74, { place: 'Manhattan, US' })]));
    expect(stops).toHaveLength(1);
    expect(stops[0]).toMatchObject({ kind: 'gps', album: 'A', name: 'Manhattan', lat: 40.7, lon: -74 });
  });

  it('same place (5 photos at one point) gives one stop', () => {
    expect(gpsStops(album('A', Array.from({ length: 5 }, () => photo(40.7, -74))))).toHaveLength(1);
  });

  it('city album splits at 25 m scale', () => {
    // Two spots 1 km apart, spread about 1 km: radius is 40 m, so two stops.
    const a = Array.from({ length: 3 }, () => photo(40.7, -74));
    const b = Array.from({ length: 3 }, () => photo(40.709, -74));
    const stops = gpsStops(album('NYC', [...a, ...b]));
    expect(stops).toHaveLength(2);
    expect(stops.map((s) => s.name)).toEqual(['NYC 1', 'NYC 2']);
  });

  it('two cities split', () => {
    const stops = gpsStops(album('Trip', [photo(40.7, -74, { place: 'New York, US' }), photo(42.36, -71.06, { place: 'Boston, US' })]));
    expect(stops.map((s) => s.name)).toEqual(['New York', 'Boston']);
  });

  it('picks default to the best photo of the stop', () => {
    const stops = gpsStops(album('A', [photo(40.7, -74, { score: 3 }), photo(40.7, -74, { id: 'best', score: 9 })]));
    expect(stops[0].picks).toEqual([{ photoId: 'best', album: 'A' }]);
  });

  it('no-gps album gives one album stop', () => {
    const a = album('Liberty', [], { place: { name: 'Statue of Liberty', lat: 40.69, lon: -74.04 }, top: [photo(0, 0, { id: 't1', lat: null, lon: null })] });
    expect(buildStops([a])).toEqual([
      expect.objectContaining({ kind: 'album', album: 'Liberty', name: 'Statue of Liberty', lat: 40.69, lon: -74.04, picks: [{ photoId: 't1', album: 'Liberty' }] }),
    ]);
    expect(albumStop(album('X', []))).toMatchObject({ name: 'X', lat: null, lon: null, picks: [] });
  });

  it('buildStops orders albums by date', () => {
    const later = album('Later', [photo(10, 10)], { date: '2026-05-01' });
    const sooner = album('Sooner', [], { date: '2026-01-01' });
    expect(buildStops([later, sooner]).map((s) => s.album)).toEqual(['Sooner', 'Later']);
  });

  it('cap joins only same-album gps stops', () => {
    const many = Array.from({ length: 12 }, (_, i) => photo(10 + i * 0.5, 10));
    const stops = buildStops([album('Big', many), album('Other', [photo(50, 50)])]);
    expect(stops).toHaveLength(10);
    expect(stops.filter((s) => s.album === 'Other')).toHaveLength(1);
  });

  it('cap never joins album or manual stops', () => {
    const s = (id: string, kind: JourneyStop['kind'], album: string | null): JourneyStop => ({ id, kind, name: id, lat: 1, lon: 1, album, picks: [], seconds: null });
    const stops = [s('a', 'album', 'A'), s('m', 'manual', null), s('b', 'album', 'B')];
    expect(capStops(stops, 2)).toEqual(stops);
  });

  it('cap with only joins the named albums', () => {
    const s = (id: string, album: string, lat: number): JourneyStop => ({ id, kind: 'gps', name: id, lat, lon: 1, album, picks: [], seconds: null });
    const stops = [s('a1', 'A', 1), s('a2', 'A', 1.001), s('b1', 'B', 5), s('b2', 'B', 9)];
    expect(capStops(stops, 3, new Set(['B'])).map((x) => x.id)).toEqual(['a1', 'a2', 'b1']);
  });

  it('addAlbum keeps names, order, picks and manual stops', () => {
    const manual: JourneyStop = { id: 'm', kind: 'manual', name: 'Times Square', lat: 40.758, lon: -73.985, album: 'A', picks: [{ photoId: 'x', album: 'A' }], seconds: 4 };
    const first: JourneyStop = { id: 'a', kind: 'album', name: 'Renamed', lat: 40.7, lon: -74, album: 'A', picks: [{ photoId: 'y', album: 'A' }], seconds: null };
    const before = data([first, manual]);
    const after = addAlbum(before, album('B', [photo(42.36, -71.06, { place: 'Boston, US' })]), new Map());
    expect(after.stops.slice(0, 2)).toEqual([first, manual]);
    expect(after.stops[2]).toMatchObject({ album: 'B', name: 'Boston' });
    expect(after.legs[0]).toEqual(before.legs[0]);
    // Times Square to Boston is about 306 km: a flight.
    expect(after.legs[1]).toMatchObject({ mode: 'flight', line: [], seconds: null, approx: false });
    expect(after.legs[1].km).toBeGreaterThan(300);
  });

  it('addAlbum puts each new stop in time order, and keeps the order of the old stops', () => {
    const old = photo(40.7, -74, { dateTime: '2026-01-10T10:00:00' });
    const later = photo(40.71, -74.01, { dateTime: '2026-06-01T10:00:00' });
    const a: JourneyStop = { id: 'a', kind: 'album', name: 'NYC', lat: 40.7, lon: -74, album: 'A', picks: [{ photoId: old.id, album: 'A' }], seconds: null };
    const b: JourneyStop = { id: 'b', kind: 'manual', name: 'Pier', lat: 40.71, lon: -74.01, album: 'A', picks: [{ photoId: later.id, album: 'A' }], seconds: null };
    const byId = new Map([old, later].map((p) => [p.id, p]));
    const early = photo(42.36, -71.06, { place: 'Boston, US', dateTime: '2019-04-15T10:00:00' });
    const middle = photo(38.9, -77.03, { place: 'Washington, US', dateTime: '2026-03-01T10:00:00' });
    const after = addAlbum(data([a, b]), album('B', [early, middle]), byId);
    expect(after.stops.map((s) => s.name)).toEqual(['Boston', 'NYC', 'Washington', 'Pier']);
    expect(after.legs).toHaveLength(3);
  });

  it('removeAlbum drops its stops and keeps a manual stop without its picks', () => {
    const manual: JourneyStop = { id: 'm', kind: 'manual', name: 'Times Square', lat: 40.758, lon: -73.985, album: 'A', picks: [{ photoId: 'x', album: 'A' }, { photoId: 'z', album: 'B' }], seconds: null };
    const a: JourneyStop = { id: 'a', kind: 'album', name: 'A', lat: 40.7, lon: -74, album: 'A', picks: [], seconds: null };
    const b: JourneyStop = { id: 'b', kind: 'gps', name: 'B', lat: 42, lon: -71, album: 'B', picks: [], seconds: null };
    const before = data([a, manual, b]);
    const after = removeAlbum(before, 'A');
    expect(after.stops.map((s) => s.id)).toEqual(['m', 'b']);
    expect(after.stops[0]).toMatchObject({ album: null, picks: [{ photoId: 'z', album: 'B' }] });
    // The m > b leg did not change, so it is kept.
    expect(after.legs).toEqual([before.legs[1]]);
    const middle = removeAlbum(before, 'B');
    expect(middle.stops.map((s) => s.id)).toEqual(['a', 'm']);
    expect(middle.legs).toEqual([before.legs[0]]);
    const gap = removeAlbum(data([a, b, { ...a, id: 'a2', lat: 40.8 }]), 'B');
    expect(gap.legs).toHaveLength(1);
    expect(gap.legs[0]).toMatchObject({ line: [], mode: 'car' });
  });

  it('candidates are the stop photos by score, else the album top', () => {
    const near = [photo(40.7, -74, { id: 'n1', score: 2 }), photo(40.7, -74, { id: 'n2', score: 8 })];
    const far = photo(42.36, -71.06, { id: 'far', score: 9 });
    const al = album('A', [...near, far]);
    const stops = gpsStops(al);
    expect(candidates(stops[0], [al], stops).map((p) => p.id)).toEqual(['n2', 'n1']);
    const manual: JourneyStop = { id: 'm', kind: 'manual', name: 'M', lat: null, lon: null, album: 'A', picks: [], seconds: null };
    expect(candidates(manual, [al]).map((p) => p.id)).toEqual(al.top.map((p) => p.id));
  });
});

describe('time order', () => {
  const at = (iso: string, lat: number, lon: number) => photo(lat, lon, { dateTime: iso });

  it('buildStops puts the GPS stops of all albums in time order', () => {
    const a = album('A', [at('2012-06-01T09:00:00', 10, 10), at('2012-06-05T09:00:00', 30, 30)], { date: '2012-06-01' });
    const b = album('B', [at('2012-06-03T09:00:00', 20, 20)], { date: '2012-06-03' });
    expect(buildStops([b, a]).map((s) => s.lat)).toEqual([10, 20, 30]);
  });

  // Two phones on one trip: the GPS stops of the two albums alternate in time order.
  const day = (d: number) => `2012-06-${String(d).padStart(2, '0')}T09:00:00`;
  const phone = (name: string, odd: number) => album(name, Array.from({ length: 15 }, (_, i) => at(day(i * 2 + odd), 10 + i, odd * 40)), { date: day(odd).slice(0, 10) });

  it('buildStops caps albums whose times alternate at 10, in time order', () => {
    const stops = buildStops([phone('A', 1), phone('B', 2)]);
    expect(stops).toHaveLength(10);
    const times = stops.map((s) => s.picks[0].photoId);
    expect(new Set(times).size).toBe(10);
  });

  it('addAlbum between old stops joins only its own stops, to 1 more than the limit at most', () => {
    const a = phone('A', 1);
    const old = buildStops([a]);
    expect(old).toHaveLength(10);
    const after = addAlbum(data(old), phone('B', 2), new Map(a.gps.map((p) => [p.id, p])));
    expect(after.stops).toHaveLength(11);
    expect(after.stops.filter((s) => s.album === 'B')).toHaveLength(1);
    expect(after.legs).toHaveLength(10);
  });

  it('an album stop goes at the album date, and a stop with no time goes last', () => {
    const a = album('A', [at('2012-06-05T09:00:00', 30, 30)], { date: '2012-06-05' });
    const dated = album('Dated', [], { date: '2012-06-02' });
    const none = album('None', [], { date: null });
    expect(buildStops([none, a, dated]).map((s) => s.album)).toEqual(['Dated', 'A', 'None']);
  });
});

describe('spare GPS spots', () => {
  const at = (iso: string, lat: number, lon: number, extra: Partial<JourneyPhoto> = {}) => photo(lat, lon, { dateTime: iso, ...extra });
  const a = album('A', [
    at('2012-06-01T09:00:00', 10, 10, { place: 'One, XX' }),
    at('2012-06-02T09:12:00', 20, 20, { place: 'Two, XX' }),
    at('2012-06-02T10:00:00', 20, 20),
    at('2012-06-03T09:00:00', 30, 30, { place: 'Three, XX' }),
  ]);

  it('lists the GPS spots that are not in the journey, in time order, with the photo count and the first time', () => {
    const all = gpsStops(a);
    const spots = spareSpots([all[0]], [a]);
    expect(spots.map((x) => [x.stop.name, x.album, x.time, x.count])).toEqual([
      ['Two', 'A', '2012-06-02T09:12:00', 2],
      ['Three', 'A', '2012-06-03T09:00:00', 1],
    ]);
    expect(spots[0].thumb?.id).toBe(spots[0].stop.picks[0].photoId);
  });

  it('a spot whose photo is a pick of a stop is in the journey, also after a join moved the stop', () => {
    const all = gpsStops(a);
    const joined = { ...all[1], lat: 25, lon: 25, picks: [...all[1].picks, ...all[2].picks] };
    expect(spareSpots([all[0], joined], [a])).toEqual([]);
  });

  it('adds a spot at its time, between the stops before and after it', () => {
    const all = gpsStops(a);
    const d = data([all[0], all[2]]);
    const [two] = spareSpots(d.stops, [a]);
    const byId = new Map(a.gps.map((p) => [p.id, p]));
    const next = addSpot(d, two, byId);
    expect(next.stops.map((s) => s.name)).toEqual(['One', 'Two', 'Three']);
    expect(next.legs).toHaveLength(2);
  });

  it('a spot goes last when no stop has a later time', () => {
    const all = gpsStops(a);
    const d = data([all[0]]);
    const spots = spareSpots(d.stops, [a]);
    const byId = new Map(a.gps.map((p) => [p.id, p]));
    expect(addSpot(d, spots[1], byId).stops.map((s) => s.name)).toEqual(['One', 'Three']);
  });
});

describe('blankJourney', () => {
  it('has the albums, no stops and the default look', () => {
    expect(blankJourney(['A', 'B'])).toEqual({
      title: 'A',
      albums: ['A', 'B'],
      data: {
        version: 1,
        stops: [],
        legs: [],
        look: { theme: 'light', car: 'sedan', colors: { car: '#d7262e', plane: '#1f5fd6', walk: '#1f9d55', train: '#f26b1d' } },
        pace: 1,
      },
    });
  });
});
