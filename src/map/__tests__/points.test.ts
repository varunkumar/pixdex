import { describe, expect, it } from 'vitest';
import { formatAt, idsInBounds, parseAt, toFeatureCollection, toPoints } from '../points';

const pts = toPoints([
  ['a', 10, 175],
  ['b', 0, 0.5],
  ['c', -5, -175],
  ['d', 50, 10],
]);

describe('map points', () => {
  it('toPoints keeps the order and names the fields', () => {
    expect(pts[0]).toEqual({ id: 'a', lat: 10, lon: 175 });
    expect(pts.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('idsInBounds keeps score order', () => {
    expect(idsInBounds(pts, { west: -180, east: 180, south: -90, north: 90 })).toEqual(['a', 'b', 'c', 'd']);
    expect(idsInBounds(pts, { west: 0, east: 20, south: -10, north: 60 })).toEqual(['b', 'd']);
  });

  it('idsInBounds handles a view across 180', () => {
    expect(idsInBounds(pts, { west: 170, east: -170, south: -10, north: 10 })).toEqual(['a', 'c']);
    expect(idsInBounds(pts, { west: 170, east: 190, south: -10, north: 10 })).toEqual(['a', 'c']);
    expect(idsInBounds(pts, { west: -190, east: -170, south: -10, north: 10 })).toEqual(['a', 'c']);
  });

  it('idsInBounds takes all longitudes when the view is wider than the world', () => {
    expect(idsInBounds(pts, { west: -300, east: 300, south: -10, north: 10 })).toEqual(['a', 'b', 'c']);
  });

  it('toFeatureCollection gives one point feature for each point', () => {
    const fc = toFeatureCollection(pts.slice(0, 1));
    expect(fc).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [175, 10] }, properties: { id: 'a' } }],
    });
  });

  it('parseAt reads lat,lon,zoom', () => {
    expect(parseAt('12.5,77.6,9')).toEqual({ lat: 12.5, lon: 77.6, zoom: 9 });
  });

  it.each([null, '', '12.5,77.6', 'a,b,c', '95,0,3', '0,200,3', '0,0,30', '0,0,-1', '1,2,3,4'])('parseAt gives null for %s', (raw) => {
    expect(parseAt(raw)).toBeNull();
  });

  it('formatAt round-trips', () => {
    const v = { lat: 12.3456789, lon: 77.1234567, zoom: 9.876 };
    expect(formatAt(v)).toBe('12.34568,77.12346,9.88');
    expect(parseAt(formatAt(v))).toEqual({ lat: 12.34568, lon: 77.12346, zoom: 9.88 });
  });
});
