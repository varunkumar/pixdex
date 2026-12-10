import { newLeg, newStopId, relink } from './stops';
import { cardsOf } from './timeline';
import { MAX_PICKS, type AlbumPlace, type JourneyCard, type JourneyData, type JourneyPick, type LegMode } from './types';

/** Pure edits of a journey. A leg whose ends change gets no line, so the editor fetches its route again. */

const withStops = (data: JourneyData, stops: JourneyData['stops']): JourneyData => ({ ...data, stops, legs: relink(data, stops) });

/** Moves the stop at `index` up (-1) or down (+1). Out of range gives the same data. */
export function moveStop(data: JourneyData, index: number, by: -1 | 1): JourneyData {
  const to = index + by;
  if (to < 0 || to >= data.stops.length) return data;
  const stops = [...data.stops];
  [stops[index], stops[to]] = [stops[to], stops[index]];
  return withStops(data, stops);
}

/** Moves the stop at `from` to the index `to` (a drag of its grip). Out of range or no move gives the same data. */
export function moveStopTo(data: JourneyData, from: number, to: number): JourneyData {
  const n = data.stops.length;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return data;
  const stops = [...data.stops];
  const [moved] = stops.splice(from, 1);
  stops.splice(to, 0, moved);
  return withStops(data, stops);
}

export const removeStop = (data: JourneyData, id: string): JourneyData => withStops(data, data.stops.filter((s) => s.id !== id));

export function renameStop(data: JourneyData, id: string, name: string): JourneyData {
  return { ...data, stops: data.stops.map((s) => (s.id === id ? { ...s, name } : s)) };
}

export function setStopSeconds(data: JourneyData, id: string, seconds: number | null): JourneyData {
  return { ...data, stops: data.stops.map((s) => (s.id === id ? { ...s, seconds } : s)) };
}

/** Sets the place of a stop. The legs before and after it are new legs. */
export function placeStop(data: JourneyData, id: string, place: AlbumPlace): JourneyData {
  const i = data.stops.findIndex((s) => s.id === id);
  if (i < 0) return data;
  const stops = data.stops.map((s, k) => (k === i ? { ...s, lat: place.lat, lon: place.lon } : s));
  const legs = data.legs.map((l, k) => (k === i - 1 || k === i ? newLeg(stops[k], stops[k + 1]) : l));
  return { ...data, stops, legs };
}

export function setLegMode(data: JourneyData, index: number, mode: LegMode): JourneyData {
  return { ...data, legs: data.legs.map((l, k) => (k === index ? { ...l, mode, line: [], approx: false } : l)) };
}

export function setLegSeconds(data: JourneyData, index: number, seconds: number | null): JourneyData {
  return { ...data, legs: data.legs.map((l, k) => (k === index ? { ...l, seconds } : l)) };
}

/** A new manual stop with no place, after the stop `afterId` (or at the end). */
export function addManualStop(data: JourneyData, afterId: string | null): JourneyData {
  const at = afterId ? data.stops.findIndex((s) => s.id === afterId) + 1 : data.stops.length;
  const stop = { id: newStopId(), kind: 'manual' as const, name: 'New stop', lat: null, lon: null, album: null, picks: [], seconds: null };
  const stops = [...data.stops];
  stops.splice(at <= 0 ? data.stops.length : at, 0, stop);
  return withStops(data, stops);
}

/** Adds or removes a pick. A stop has at most 2 photos: a third pick replaces the second. */
export function togglePick(data: JourneyData, id: string, pick: JourneyPick): JourneyData {
  const stop = data.stops.find((s) => s.id === id);
  if (!stop) return data;
  const has = stop.picks.some((p) => p.photoId === pick.photoId);
  const picks = has ? stop.picks.filter((p) => p.photoId !== pick.photoId) : [...stop.picks.slice(0, MAX_PICKS - 1), pick];
  return { ...data, stops: data.stops.map((s) => (s.id === id ? { ...s, picks } : s)) };
}

/** Changes the opening or the closing card. A journey saved before the cards starts from the defaults. */
export function setCard(data: JourneyData, which: 'open' | 'close', patch: Partial<JourneyCard>): JourneyData {
  const cards = cardsOf(data);
  return { ...data, cards: { ...cards, [which]: { ...cards[which], ...patch } } };
}
