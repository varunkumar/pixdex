import { describe, expect, it } from 'vitest';
import { addManualStop, moveStop, placeStop, removeStop, retryApprox, setLegMode, togglePick } from '../edit';
import { DEFAULT_LOOK } from '../stops';
import type { JourneyData, JourneyLeg, JourneyStop } from '../types';

const stop = (id: string, lat: number | null, lon: number | null): JourneyStop => ({
  id, kind: 'album', name: id, lat, lon, album: 'A', picks: [], seconds: null,
});
const leg = (mode: JourneyLeg['mode'], approx = false): JourneyLeg => ({ mode, seconds: null, km: 5, approx, line: [[0, 0], [1, 1]] });
const data: JourneyData = {
  version: 1,
  stops: [stop('a', 40, -74), stop('b', 40.1, -74), stop('c', 41, -74)],
  legs: [leg('car'), leg('car', true)],
  look: DEFAULT_LOOK,
  pace: 1,
};

describe('journey edits', () => {
  it('moves a stop and keeps only the legs whose ends stay neighbours', () => {
    const d = moveStop(data, 2, -1);
    expect(d.stops.map((s) => s.id)).toEqual(['a', 'c', 'b']);
    expect(d.legs.every((l) => l.line.length === 0)).toBe(true);
    expect(moveStop(data, 0, -1)).toBe(data);
  });

  it('removes a stop and joins its neighbours with a new leg', () => {
    const d = removeStop(data, 'b');
    expect(d.stops.map((s) => s.id)).toEqual(['a', 'c']);
    expect(d.legs).toHaveLength(1);
    expect(d.legs[0].line).toEqual([]);
  });

  it('places a stop and clears the routes of the legs next to it', () => {
    const d = placeStop(data, 'c', { name: 'Hill', lat: 42, lon: -73 });
    expect(d.stops[2]).toMatchObject({ lat: 42, lon: -73 });
    expect(d.legs[0].line).toHaveLength(2);
    expect(d.legs[1].line).toEqual([]);
  });

  it('changes the mode of a leg and clears its route', () => {
    const d = setLegMode(data, 0, 'walk');
    expect(d.legs[0]).toMatchObject({ mode: 'walk', line: [], approx: false });
    expect(d.legs[1]).toBe(data.legs[1]);
  });

  it('adds a manual stop after the selected stop', () => {
    const d = addManualStop(data, 'a');
    expect(d.stops).toHaveLength(4);
    expect(d.stops[1]).toMatchObject({ kind: 'manual', lat: null, album: null, picks: [] });
    expect(d.legs).toHaveLength(3);
  });

  it('refuses a third pick, and a second click removes a pick', () => {
    let d = togglePick(data, 'a', { photoId: 'p1', album: 'A' })!;
    d = togglePick(d, 'a', { photoId: 'p2', album: 'A' })!;
    expect(togglePick(d, 'a', { photoId: 'p3', album: 'A' })).toBeNull();
    expect(togglePick(d, 'a', { photoId: 'p1', album: 'A' })!.stops[0].picks).toEqual([{ photoId: 'p2', album: 'A' }]);
  });

  it('clears only the approximate routes for a retry', () => {
    const d = retryApprox(data);
    expect(d.legs[0]).toBe(data.legs[0]);
    expect(d.legs[1]).toMatchObject({ line: [], approx: false });
  });
});
