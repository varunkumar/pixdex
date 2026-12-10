import { describe, expect, it } from 'vitest';
import { approxLine, defaultMode, flightLine, km, smoothRoute, type LngLat } from '../geo';

const LONDON: LngLat = [-0.1276, 51.5072];
const PARIS: LngLat = [2.3522, 48.8566];
const TOKYO: LngLat = [139.6917, 35.6895];
const LA: LngLat = [-118.2437, 34.0522];
const last = <T,>(xs: T[]): T => xs[xs.length - 1];

describe('geo', () => {
  it('km London to Paris is 343 ± 2', () => {
    expect(Math.abs(km(LONDON, PARIS) - 343)).toBeLessThanOrEqual(2);
  });

  it('defaultMode 1.9 walk, 2.1 car, 300 car, 301 flight', () => {
    expect([1.9, 2.1, 300, 301].map(defaultMode)).toEqual(['walk', 'car', 'car', 'flight']);
  });

  it('flight ends at both points', () => {
    const line = flightLine(LONDON, PARIS);
    expect(line[0][0]).toBeCloseTo(LONDON[0], 5);
    expect(line[0][1]).toBeCloseTo(LONDON[1], 5);
    expect(last(line)[0]).toBeCloseTo(PARIS[0], 5);
    expect(last(line)[1]).toBeCloseTo(PARIS[1], 5);
    expect(line).toHaveLength(97);
  });

  it('flight bows north in the north', () => {
    const a: LngLat = [0, 40];
    const b: LngLat = [10, 40];
    const mid = flightLine(a, b)[48];
    expect(mid[1]).toBeGreaterThan(40.5);
  });

  it('approxLine takes the short way across 180', () => {
    const line = approxLine([179, 0], [-179, 0]);
    expect(Math.max(...line.map((p) => Math.abs(p[0] - 180)))).toBeLessThan(2);
  });

  it('crosses 180', () => {
    const line = flightLine(TOKYO, LA);
    for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][0] - line[i - 1][0])).toBeLessThan(10);
    expect(((last(line)[0] % 360) + 360) % 360).toBeCloseTo(LA[0] + 360, 4);
  });

  it('smooth keeps ends and has fewer points than a dense input', () => {
    const dense: LngLat[] = Array.from({ length: 1000 }, (_, i) => [i * 0.0001 + (i % 2) * 0.000001, 40 + i * 0.00005]);
    const out = smoothRoute(dense, 12);
    expect(out[0]).toEqual(dense[0]);
    expect(last(out)).toEqual([0.0999, 40.04995]);
    expect(out.length).toBeLessThan(dense.length);
    for (const p of out) expect(Number(p[0].toFixed(5))).toBe(p[0]);
  });

  it('smooth of 2 points is the same 2 points', () => {
    expect(smoothRoute([LONDON, PARIS], 343)).toEqual([LONDON, PARIS]);
  });

  it('approx line is a soft curve between the points', () => {
    const line = approxLine(LONDON, PARIS);
    expect(line[0]).toEqual(LONDON);
    expect(last(line)[0]).toBeCloseTo(PARIS[0], 9);
    expect(line.length).toBeGreaterThan(2);
  });
});
