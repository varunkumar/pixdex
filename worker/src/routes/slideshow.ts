import type { Context } from 'hono';
import { userOf } from '../access';
import { COMBINED_SCORE_SQL } from '../db/rating';
import { scopeFor } from '../db/visibility';
import type { Env } from '../types';

/** Groups of photos by date order, and the photos that each group keeps: 900 at most. */
export const SLIDESHOW_GROUPS = 100;
export const PHOTOS_PER_GROUP = 9;

/**
 * The candidate photos of one album as one JSON text: 100 equal groups by place in date order, each with its 9 best.
 * So the answer comes from the whole date range, and an album with no dates fills it too. Undated photos sort first by
 * date, and come last in the answer. The query costs about 6 rows for each photo; `NTILE` costs one more. It reads
 * only `idx_photos_album_cover`. Binds: see `slideshowBinds`.
 */
export const slideshowSql = (scopeSql: string) => `WITH placed AS (
  SELECT ph.id AS id, ph.content_hash AS hash, ph.date_time AS taken, ${COMBINED_SCORE_SQL} AS score,
    ROW_NUMBER() OVER (ORDER BY ph.date_time) AS place
  FROM photos ph WHERE ph.album = ?${scopeSql}
),
grouped AS (
  SELECT id, hash, taken, score,
    CAST(MIN(${SLIDESHOW_GROUPS - 1}, (place - 1) * ${SLIDESHOW_GROUPS} / MAX(1, ?)) AS INTEGER) AS bucket
  FROM placed
),
best AS (
  SELECT id, hash, taken, bucket, ROW_NUMBER() OVER (PARTITION BY bucket ORDER BY score IS NULL, score DESC, id) AS rank
  FROM grouped
)
SELECT json_group_array(json_object('id', id, 'hash', hash, 'bucket', bucket, 'rank', rank)) AS photos
FROM (SELECT * FROM best WHERE rank <= ${PHOTOS_PER_GROUP}
  ORDER BY taken IS NULL OR taken = '', bucket, taken, id)`;

/** The binds of `slideshowSql`, in order. The scope params come before the number of photos. */
export const slideshowBinds = (album: string, total: number, scope: unknown[]): unknown[] => [album, ...scope, total];

/**
 * The pool of a slideshow: ids and thumbnail hashes only, with no names, paths or dates. The browser picks from it,
 * so a replay needs no request. SQL builds the list and the Worker passes it on. D1: 1 primary-key read of the album
 * (visibility and photo count) and 1 statement over its photos, 0 writes. SLIDESHOW_LIMITER bounds the calls of each
 * viewer; an absent binding means no limit.
 */
export async function slideshowRoute(c: Context<{ Bindings: Env }>) {
  const name = c.req.query('name') ?? '';
  if (!name) return c.json({ error: 'name is required' }, 400);
  const user = userOf(c);
  if (c.env.SLIDESHOW_LIMITER && !(await c.env.SLIDESHOW_LIMITER.limit({ key: user.email })).success)
    return c.json({ error: 'Too many requests' }, 429);
  const vis = scopeFor(user, 'name');
  const album = await c.env.DB.prepare(`SELECT photo_count AS total FROM albums WHERE name = ?${vis.sql}`)
    .bind(name, ...vis.params)
    .first<{ total: number }>();
  if (!album) return c.json({ error: 'Not found' }, 404);
  const scope = scopeFor(user, 'ph.album');
  const row = await c.env.DB.prepare(slideshowSql(scope.sql))
    .bind(...slideshowBinds(name, album.total, scope.params))
    .first<{ photos: string }>();
  return c.body(`{"total":${Number(album.total)},"photos":${row!.photos}}`, 200, { 'Content-Type': 'application/json' });
}
