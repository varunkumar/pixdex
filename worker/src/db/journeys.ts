import * as z from 'zod/mini';
import { isFavouritesAlbum } from './favorites';
import { COMBINED_SCORE_SQL } from './rating';

/** The largest journey request body (and stored data), in bytes. */
export const MAX_JOURNEY_BYTES = 262_144;
export const MAX_JOURNEY_ALBUMS = 10;
/**
 * Stops that a saved journey can hold. The video takes 10 at most, but adding an album at 10 stops makes more (at most
 * 10 + 9 albums), and autosave must keep them until the owner removes stops.
 */
export const MAX_JOURNEY_STOPS = 20;
export const MAX_STOP_PICKS = 2;
export const MAX_JOURNEYS_LISTED = 50;
/** Points of one leg line. A smoothed road leg has about 100 to 200. */
const MAX_LINE_POINTS = 4000;

const lat = z.number().check(z.minimum(-90), z.maximum(90));
const lon = z.number().check(z.minimum(-180), z.maximum(180));
const seconds = z.nullable(z.number().check(z.minimum(0.5), z.maximum(20)));
const name = z.string().check(z.minLength(1), z.maxLength(120));
const hex = z.string().check(z.regex(/^#[0-9a-fA-F]{6}$/));

const pick = z.object({ photoId: z.string().check(z.minLength(1), z.maxLength(200)), album: name });
const stop = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(64)),
  kind: z.enum(['gps', 'album', 'manual']),
  name,
  lat: z.nullable(lat),
  lon: z.nullable(lon),
  album: z.nullable(name),
  picks: z.array(pick).check(z.maxLength(MAX_STOP_PICKS)),
  seconds,
});
const leg = z.object({
  mode: z.enum(['walk', 'car', 'train', 'flight']),
  seconds,
  km: z.number().check(z.minimum(0)),
  approx: z.boolean(),
  // Longitudes of a flight line can pass 180 (unwrapped), so they are not range checked.
  line: z.array(z.tuple([z.number(), z.number()])).check(z.maxLength(MAX_LINE_POINTS)),
});
const cardSeconds = z.union([z.literal(1.5), z.literal(2), z.literal(3)]);
const card = {
  on: z.boolean(),
  text: z.nullable(z.string().check(z.maxLength(80))),
  // The line under the opening title, or null for the date range. Missing in cards saved before it.
  sub: z.optional(z.nullable(z.string().check(z.maxLength(80)))),
  stats: z.boolean(),
  seconds: cardSeconds,
  // One of the picked photos, or null for the first one. Picks of hidden albums are stripped, so this is checked by the
  // client against the picks it sees.
  photoId: z.nullable(z.string().check(z.maxLength(200))),
};
const data = z.object({
  version: z.literal(1),
  stops: z.array(stop).check(z.maxLength(MAX_JOURNEY_STOPS)),
  legs: z.array(leg),
  look: z.object({
    theme: z.enum(['light', 'dark']),
    car: z.enum(['sedan', 'suv']),
    // `train` came later: older journeys have none.
    colors: z.object({ car: hex, plane: hex, walk: hex, train: z.optional(hex) }),
  }),
  pace: z.union([z.literal(0.7), z.literal(1), z.literal(1.4)]),
  // The opening and closing cards of the video. Older journeys have none: the client uses its defaults.
  cards: z.optional(z.object({ open: z.object(card), close: z.object(card) })),
});
export const journeyBody = z.object({
  title: name,
  albums: z.array(name).check(z.minLength(1), z.maxLength(MAX_JOURNEY_ALBUMS)),
  data,
});

export type JourneyData = z.infer<typeof data>;
export type JourneyBody = z.infer<typeof journeyBody>;

/** Rules that the schema cannot state. Null when the body is good, else the reason. */
export function journeyProblem(body: JourneyBody): string | null {
  const albums = new Set(body.albums);
  if (albums.size !== body.albums.length) return 'Repeated album';
  if (body.albums.some(isFavouritesAlbum)) return 'Favourites cannot be in a journey';
  const { stops, legs } = body.data;
  if (legs.length !== Math.max(stops.length - 1, 0)) return 'Legs must be one fewer than stops';
  if (new Set(stops.map((s) => s.id)).size !== stops.length) return 'Repeated stop id';
  for (const s of stops) {
    if (s.album !== null && !albums.has(s.album)) return 'Stop album is not in the journey';
    if (s.picks.some((p) => !albums.has(p.album))) return 'Pick album is not in the journey';
  }
  return null;
}

/** The data without the picks of hidden albums (what a viewer gets). */
export function stripHidden(stored: JourneyData, hidden: ReadonlySet<string>): JourneyData {
  if (hidden.size === 0) return stored;
  return { ...stored, stops: stored.stops.map((s) => ({ ...s, picks: s.picks.filter((p) => !hidden.has(p.album)) })) };
}

/**
 * Puts the stored picks of hidden albums back into an incoming save, by stop id, so that a save by a viewer who lost
 * an album never loses its picks. Incoming picks of a hidden album are ignored: the viewer cannot see them.
 */
export function mergeHidden(stored: JourneyData, incoming: JourneyData, hidden: ReadonlySet<string>): JourneyData {
  if (hidden.size === 0) return incoming;
  const kept = new Map(stored.stops.map((s) => [s.id, s.picks.filter((p) => hidden.has(p.album))]));
  return {
    ...incoming,
    stops: incoming.stops.map((s) => ({
      ...s,
      picks: [...s.picks.filter((p) => !hidden.has(p.album)), ...(kept.get(s.id) ?? [])].slice(0, MAX_STOP_PICKS),
    })),
  };
}

/** SQL: the names in a JSON array that the user can see (owner or shared). Params: names JSON, email, email. */
export const VISIBLE_ALBUMS_SQL = `SELECT name FROM albums WHERE name IN (SELECT value FROM json_each(?))
  AND (owner_email = ? OR EXISTS (SELECT 1 FROM json_each(albums.shared_with) WHERE value = ?))`;

/** The most GPS photos of one album in `GET /journeys/photos`. More are sampled down to this. */
export const MAX_GPS_PHOTOS = 2000;
export const TOP_PHOTOS = 10;

const PHOTO_COLUMNS = 'id, content_hash AS contentHash, date_time AS dateTime, latitude AS lat, longitude AS lon, place';

/**
 * SQL: the GPS photos of one album in time order, every n-th when there are more than MAX_GPS_PHOTOS. Param: album.
 * Reads each GPS row of the album once (idx_photos_album range), then sorts and numbers them in memory.
 */
export const JOURNEY_GPS_SQL = `WITH g AS (
  SELECT ${PHOTO_COLUMNS}, ${COMBINED_SCORE_SQL} AS score,
    ROW_NUMBER() OVER (ORDER BY date_time, id) AS rn, COUNT(*) OVER () AS n
  FROM photos WHERE album = ? AND latitude IS NOT NULL AND longitude IS NOT NULL)
SELECT id, contentHash, dateTime, lat, lon, place, score FROM g
WHERE (rn - 1) % ((n + ${MAX_GPS_PHOTOS - 1}) / ${MAX_GPS_PHOTOS}) = 0 ORDER BY rn`;

/** SQL: the TOP_PHOTOS best photos of one album by combined score, with or without GPS. Param: album. */
export const JOURNEY_TOP_SQL = `SELECT ${PHOTO_COLUMNS}, ${COMBINED_SCORE_SQL} AS score FROM photos WHERE album = ?
  ORDER BY score DESC NULLS LAST, id LIMIT ${TOP_PHOTOS}`;

/** SQL: date and place of the albums in a JSON array that the user can see. Params: names JSON, email, email. */
export const JOURNEY_ALBUMS_SQL = VISIBLE_ALBUMS_SQL.replace('SELECT name FROM', 'SELECT name, latest_date, place FROM');
