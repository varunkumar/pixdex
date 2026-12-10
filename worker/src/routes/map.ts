import type { Context } from 'hono';
import type { Env } from '../types';
import { COMBINED_SCORE_SQL } from '../db/rating';
import { userOf } from '../access';
import * as z from 'zod/mini';
import { canEditFor, scopeFor } from '../db/visibility';
import { serializePhoto, type PhotoRow } from '../db/photos';
import { parseKnown } from '../db/known';
import { albumPick } from '../db/favorites';
import { parsePeople, scopeSql, WITH_GPS_SQL } from '../db/photoFilters';

/** The most points one /map/points answer sends. Above it, the answer keeps the best-scored points. */
export const MAP_POINT_CAP = 50000;

type PointRow = { id: string; latitude: number; longitude: number };

// 5 decimals is about 1 m: enough for a map, and it keeps the JSON small.
const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** Rows come in with at most cap + 1 entries: the extra one only tells that the cap cut the list. */
export function toPointsResponse(rows: PointRow[], cap: number) {
  const truncated = rows.length > cap;
  const kept = truncated ? rows.slice(0, cap) : rows;
  return { points: kept.map((r) => [r.id, round5(r.latitude), round5(r.longitude)] as [string, number, number]), truncated };
}

/** The points query and its parameters for one viewer and filter set. Exported for the query plan test. */
export function mapPointsSql(user: { email: string }, album: string | undefined, people: string[], known: string[]) {
  const access = scopeFor(user, 'photos.album');
  const pick = album ? albumPick(user, album, 'photos.album', 'photos.id') : null;
  const f = scopeSql(undefined, people, known, access);
  const sql =
    `SELECT id, latitude, longitude FROM photos WHERE ${WITH_GPS_SQL('photos')}` +
    (pick ? ` AND ${pick.sql}` : '') +
    `${f.sql} ORDER BY ${COMBINED_SCORE_SQL} DESC, id LIMIT ?`;
  return { sql, params: [...(pick?.params ?? []), ...f.params, MAP_POINT_CAP + 1] };
}

// GET /map/points?album=&people=&known= : [id, lat, lon] of every GPS photo the viewer can see, best score first.
// D1: one statement. It reads the photos of each album that the viewer can see (idx_photos_album), about 36,000 rows
// for the owner on 2026-12-10 with no filter.
export async function mapPointsRoute(c: Context<{ Bindings: Env }>) {
  const user = userOf(c);
  const people = parsePeople(c.req.query('people'));
  const known = parseKnown(c.req.query('known'), people.length);
  const q = mapPointsSql(user, c.req.query('album') || undefined, people, known);
  const rows = await c.env.DB.prepare(q.sql).bind(...q.params).all<PointRow>();
  return c.json(toPointsResponse(rows.results, MAP_POINT_CAP));
}

/** The most photo ids one /map/photos request takes: one page of the map grid. */
export const MAP_PAGE = 60;

const IdsSchema = z.array(z.string().check(z.minLength(1), z.maxLength(200))).check(z.minLength(1), z.maxLength(MAP_PAGE));

// GET /map/photos?ids=a,b,c : the photos of one grid page, in the order of ids. Ids the viewer cannot see, or that do
// not exist, are left out. D1: one statement, at most MAP_PAGE primary-key probes plus the album scope.
export async function mapPhotosRoute(c: Context<{ Bindings: Env }>) {
  const ids = [
    ...new Set(
      (c.req.query('ids') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  ];
  const parsed = IdsSchema.safeParse(ids);
  if (!parsed.success) return c.json({ error: `ids must hold 1 to ${MAP_PAGE} photo ids` }, 400);
  const user = userOf(c);
  const access = scopeFor(user, 'photos.album');
  const [rows, canEdit] = await Promise.all([
    c.env.DB.prepare(`SELECT photos.* FROM json_each(?) j JOIN photos ON photos.id = j.value WHERE 1=1${access.sql} ORDER BY j.key`)
      .bind(JSON.stringify(parsed.data), ...access.params)
      .all<PhotoRow>(),
    canEditFor(c.env.DB, user),
  ]);
  return c.json({ photos: rows.results.map((row) => serializePhoto(row, canEdit(row.album))) });
}
