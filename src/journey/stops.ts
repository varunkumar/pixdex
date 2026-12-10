import { clamp, defaultMode, km } from './geo';
import { MAX_PICKS, MAX_STOPS, type JourneyAlbumPhotos, type JourneyBody, type JourneyData, type JourneyLeg, type JourneyLook, type JourneyPhoto, type JourneyStop, type LngLat } from './types';

const TOP = 10;

export const newStopId = (): string => crypto.randomUUID();

const byScore = (a: JourneyPhoto, b: JourneyPhoto) => (b.score ?? -1) - (a.score ?? -1) || a.id.localeCompare(b.id);
const hasGps = (p: JourneyPhoto): p is JourneyPhoto & { lat: number; lon: number } => p.lat !== null && p.lon !== null;
const at = (s: { lat: number | null; lon: number | null }): LngLat | null => (s.lat === null || s.lon === null ? null : [s.lon, s.lat]);

/** The stop radius of an album in km: 4% of its spread, at least 25 m and at most 25 km. */
export function albumRadius(album: JourneyAlbumPhotos): number {
  const gps = album.gps.filter(hasGps);
  if (gps.length < 2) return 0.025;
  const lats = gps.map((p) => p.lat);
  const lons = gps.map((p) => p.lon);
  const spread = km([Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]);
  return clamp(spread * 0.04, 0.025, 25);
}

/** "Town, CC" gives "Town". */
const town = (place: string | null): string | null => {
  if (!place) return null;
  const cut = place.lastIndexOf(',');
  const t = (cut < 0 ? place : place.slice(0, cut)).trim();
  return t || null;
};

function mostFrequentTown(photos: JourneyPhoto[]): string | null {
  const counts = new Map<string, number>();
  for (const p of photos) {
    const t = town(p.place);
    if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  let best: string | null = null;
  let n = 0;
  for (const [t, c] of counts) {
    if (c > n) {
      best = t;
      n = c;
    }
  }
  return best;
}

interface Cluster {
  lat: number;
  lon: number;
  photos: JourneyPhoto[];
}

/** Groups the GPS photos in time order: a photo farther than the radius from the current group starts a new one. */
function cluster(album: JourneyAlbumPhotos): Cluster[] {
  const radius = albumRadius(album);
  const out: Cluster[] = [];
  for (const p of album.gps.filter(hasGps)) {
    const cur = out[out.length - 1];
    if (cur && km([cur.lon, cur.lat], [p.lon, p.lat]) <= radius) {
      const n = cur.photos.length;
      cur.lat = (cur.lat * n + p.lat) / (n + 1);
      cur.lon = (cur.lon * n + p.lon) / (n + 1);
      cur.photos.push(p);
    } else {
      out.push({ lat: p.lat, lon: p.lon, photos: [p] });
    }
  }
  return out;
}

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

/** A GPS spot of an album: a stop ready to add, its first photo time, its photo count and its best photo. */
export interface Spot {
  stop: JourneyStop;
  album: string;
  time: string | null;
  count: number;
  thumb: JourneyPhoto | null;
  photoIds: Set<string>;
}

/** The GPS spots of an album, in time order. Each spot picks its best photo. */
function spotsOf(album: JourneyAlbumPhotos): Spot[] {
  const groups = cluster(album);
  return groups.map((g, i) => {
    const best = [...g.photos].sort(byScore)[0] ?? null;
    const stop: JourneyStop = {
      id: newStopId(),
      kind: 'gps',
      name: mostFrequentTown(g.photos) ?? (groups.length === 1 ? album.name : `${album.name} ${i + 1}`),
      lat: round5(g.lat),
      lon: round5(g.lon),
      album: album.name,
      picks: best ? [{ photoId: best.id, album: album.name }] : [],
      seconds: null,
    };
    const times = g.photos.map((p) => p.dateTime).filter((t): t is string => t !== null);
    return { stop, album: album.name, time: times.length ? times.reduce((a, b) => (b < a ? b : a)) : null, count: g.photos.length, thumb: best, photoIds: new Set(g.photos.map((p) => p.id)) };
  });
}

/** The GPS stops of an album, in time order. Each stop picks its best photo. */
export const gpsStops = (album: JourneyAlbumPhotos): JourneyStop[] => spotsOf(album).map((s) => s.stop);

/** Time order: an ISO time or date, and no time last. The sort is stable, so equal times keep their order. */
const byTime = (a: string | null, b: string | null): number => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : a.localeCompare(b));

/** One stop for an album without GPS: at the album place, or with no position until the owner sets one. */
export function albumStop(album: JourneyAlbumPhotos): JourneyStop {
  const best = [...album.top].sort(byScore)[0];
  return {
    id: newStopId(),
    kind: 'album',
    name: album.place?.name ?? album.name,
    lat: album.place?.lat ?? null,
    lon: album.place?.lon ?? null,
    album: album.name,
    picks: best ? [{ photoId: best.id, album: album.name }] : [],
    seconds: null,
  };
}

/** The stops of an album with their times: a GPS stop at its first photo, an album stop at the album date. */
const timedStopsOf = (album: JourneyAlbumPhotos): { stop: JourneyStop; time: string | null }[] => {
  const spots = spotsOf(album);
  return spots.length ? spots.map(({ stop, time }) => ({ stop, time })) : [{ stop: albumStop(album), time: album.date }];
};

/**
 * Joins the nearest pair of GPS stops that are next in their album until there are at most `max` stops. Stops of other
 * albums can be between them, so albums whose times alternate are joined too. The joined stop takes the place of the
 * first one. With `only`, joins stops of those albums only. Album and manual stops are never joined.
 */
export function capStops(stops: JourneyStop[], max = MAX_STOPS, only?: Set<string>): JourneyStop[] {
  const out = [...stops];
  while (out.length > max) {
    let best = -1;
    let next = -1;
    let bestKm = Infinity;
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i];
      if (a.kind !== 'gps' || (only && !only.has(a.album ?? ''))) continue;
      const j = out.findIndex((b, k) => k > i && b.kind === 'gps' && b.album === a.album);
      if (j < 0) continue;
      const pa = at(a);
      const pb = at(out[j]);
      const d = pa && pb ? km(pa, pb) : Infinity;
      if (d < bestKm || best < 0) {
        bestKm = d;
        best = i;
        next = j;
      }
    }
    if (best < 0) break;
    const [a, b] = [out[best], out[next]];
    const joined: JourneyStop = {
      ...a,
      lat: a.lat !== null && b.lat !== null ? round5((a.lat + b.lat) / 2) : a.lat,
      lon: a.lon !== null && b.lon !== null ? round5((a.lon + b.lon) / 2) : a.lon,
      picks: [...a.picks, ...b.picks.filter((p) => !a.picks.some((q) => q.photoId === p.photoId))].slice(0, MAX_PICKS),
    };
    out.splice(next, 1);
    out[best] = joined;
  }
  return out;
}

/** The first stops of a journey, in time order (no time last), then capped at 10. */
export function buildStops(albums: JourneyAlbumPhotos[]): JourneyStop[] {
  const ordered = [...albums].sort((a, b) => byTime(a.date, b.date));
  const timed = ordered.flatMap(timedStopsOf).sort((a, b) => byTime(a.time, b.time));
  return capStops(timed.map((t) => t.stop));
}

/**
 * The GPS spots of the loaded albums that are not in the journey, in time order. A spot is in the journey when a stop
 * of its album picks one of its photos, or lies within the album radius of it.
 */
export function spareSpots(stops: JourneyStop[], albums: JourneyAlbumPhotos[]): Spot[] {
  const out: Spot[] = [];
  for (const album of albums) {
    const radius = albumRadius(album);
    const mine = stops.filter((s) => s.album === album.name);
    for (const spot of spotsOf(album)) {
      const here: LngLat = [spot.stop.lon!, spot.stop.lat!];
      const used = mine.some((s) => s.picks.some((p) => spot.photoIds.has(p.photoId)) || (at(s) !== null && km(at(s)!, here) <= radius));
      if (!used) out.push(spot);
    }
  }
  return out.sort((a, b) => byTime(a.time, b.time));
}

/** The time of a stop: the first time of its picks, or null. */
const stopTime = (s: JourneyStop, byId: Map<string, JourneyPhoto>): string | null =>
  s.picks.map((p) => byId.get(p.photoId)?.dateTime ?? null).reduce<string | null>((a, b) => (a === null || (b !== null && b < a) ? b : a), null);

/** Puts each new stop before the first stop with a later known time. The old stops keep their order. */
function insertByTime(old: JourneyStop[], added: { stop: JourneyStop; time: string | null }[], byId: Map<string, JourneyPhoto>): JourneyStop[] {
  const stops = [...old];
  const times = stops.map((s) => stopTime(s, byId));
  for (const { stop, time } of [...added].sort((a, b) => byTime(a.time, b.time))) {
    let i = time === null ? -1 : times.findIndex((t) => t !== null && t > time);
    if (i < 0) i = stops.length;
    stops.splice(i, 0, stop);
    times.splice(i, 0, time);
  }
  return stops;
}

/** Adds a spot before the first stop with a later time. */
export function addSpot(data: JourneyData, spot: Spot, byId: Map<string, JourneyPhoto>): JourneyData {
  const stops = insertByTime(data.stops, [spot], byId);
  return { ...data, stops, legs: relink(data, stops) };
}

/** A new leg between two stops: no line yet, so the builder fetches it. */
export function newLeg(a: JourneyStop, b: JourneyStop): JourneyLeg {
  const pa = at(a);
  const pb = at(b);
  const d = pa && pb ? km(pa, pb) : 0;
  return { mode: pa && pb ? defaultMode(d) : 'car', seconds: null, km: Math.round(d * 10) / 10, approx: false, line: [] };
}

/** The legs for new stops: a leg between two stops that were already neighbours is kept, the others are new. */
export function relink(old: JourneyData, stops: JourneyStop[]): JourneyLeg[] {
  const kept = new Map(old.legs.map((leg, i) => [`${old.stops[i].id}>${old.stops[i + 1].id}`, leg]));
  return stops.slice(1).map((b, i) => kept.get(`${stops[i].id}>${b.id}`) ?? newLeg(stops[i], b));
}

/** Adds the stops of an album in time order. Only its own GPS stops are joined to stay at 10. */
export function addAlbum(data: JourneyData, album: JourneyAlbumPhotos, byId: Map<string, JourneyPhoto>): JourneyData {
  const stops = capStops(insertByTime(data.stops, timedStopsOf(album), byId), MAX_STOPS, new Set([album.name]));
  return { ...data, stops, legs: relink(data, stops) };
}

/** Removes the stops of an album and its picks. A manual stop stays, without the album. */
export function removeAlbum(data: JourneyData, name: string): JourneyData {
  const stops = data.stops
    .filter((s) => s.kind === 'manual' || s.album !== name)
    .map((s) => ({ ...s, album: s.album === name ? null : s.album, picks: s.picks.filter((p) => p.album !== name) }));
  return { ...data, stops, legs: relink(data, stops) };
}

/**
 * The photos to pick from for a stop, best first, at most 10. A GPS stop offers the GPS photos of its album that are
 * nearer to it than to the album's other GPS stops in `stops`. Other stops offer the best photos of their album (or of
 * all albums for a manual stop without one).
 */
export function candidates(stop: JourneyStop, albums: JourneyAlbumPhotos[], stops: JourneyStop[] = [stop]): JourneyPhoto[] {
  const own = albums.find((a) => a.name === stop.album);
  const pos = at(stop);
  if (stop.kind === 'gps' && own && pos) {
    const peers = stops.filter((s) => s.kind === 'gps' && s.album === stop.album && at(s)).map((s) => ({ id: s.id, p: at(s)! }));
    if (!peers.some((s) => s.id === stop.id)) peers.push({ id: stop.id, p: pos });
    const mine = own.gps.filter(hasGps).filter((ph) => {
      let nearest = '';
      let d = Infinity;
      for (const s of peers) {
        const x = km(s.p, [ph.lon, ph.lat]);
        if (x < d) {
          d = x;
          nearest = s.id;
        }
      }
      return nearest === stop.id;
    });
    if (mine.length) return mine.sort(byScore).slice(0, TOP);
  }
  const pool = own ? own.top : albums.flatMap((a) => a.top);
  return [...pool].sort(byScore).slice(0, TOP);
}

/** The train colour of a journey saved before the train mode. */
export const TRAIN_COLOR = '#f26b1d';
export const trainColor = (look: JourneyLook): string => look.colors.train ?? TRAIN_COLOR;

export const DEFAULT_LOOK: JourneyLook = { theme: 'light', car: 'sedan', colors: { car: '#d7262e', plane: '#1f5fd6', walk: '#1f9d55', train: TRAIN_COLOR } };

/** The body of a new journey. The editor builds the stops when it loads the photos. */
export function blankJourney(albums: string[]): JourneyBody {
  return { title: albums[0], albums, data: { version: 1, stops: [], legs: [], look: DEFAULT_LOOK, pace: 1 } };
}
