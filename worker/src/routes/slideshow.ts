import type { Context } from 'hono';
import { userOf } from '../access';
import { COMBINED_SCORE_SQL } from '../db/rating';
import { scopeFor } from '../db/visibility';
import type { Env } from '../types';

/** Groups of dated photos by date order, and the photos that each group keeps. Undated photos are one more group. */
export const SLIDESHOW_GROUPS = 99;
export const PHOTOS_PER_GROUP = 9;

/**
 * The candidate photos of one album as one JSON text: 99 groups of the dated photos in date order, and a last group
 * of undated photos, each with its 9 best. So the answer has at most 900 photos from the whole date range. The group
 * of a photo comes from its place in date order: an empty date sorts before each real date. This costs about 6 rows
 * for each photo; `NTILE` costs one more. It reads only `idx_photos_album_cover`.
 * Binds: see `slideshowBinds`.
 */
export const slideshowSql = (scopeSql: string) => `WITH u AS MATERIALIZED (
  SELECT
    (SELECT COUNT(*) FROM photos ph WHERE ph.album = ? AND ph.date_time IS NULL${scopeSql})
    + (SELECT COUNT(*) FROM photos ph WHERE ph.album = ? AND ph.date_time = ''${scopeSql}) AS n,
    ? AS total
),
placed AS (
  SELECT ph.id AS id, ph.content_hash AS hash, ph.date_time AS taken, ${COMBINED_SCORE_SQL} AS score,
    ROW_NUMBER() OVER (ORDER BY ph.date_time) AS place
  FROM photos ph WHERE ph.album = ?${scopeSql}
),
grouped AS (
  SELECT id, hash, taken, score,
    CASE WHEN taken IS NULL OR taken = '' THEN ${SLIDESHOW_GROUPS}
      ELSE CAST(MAX(0, MIN(${SLIDESHOW_GROUPS - 1},
        (place - 1 - (SELECT n FROM u)) * ${SLIDESHOW_GROUPS} / MAX(1, (SELECT total - n FROM u)))) AS INTEGER)
    END AS bucket
  FROM placed
),
best AS (
  SELECT id, hash, taken, bucket, ROW_NUMBER() OVER (PARTITION BY bucket ORDER BY score IS NULL, score DESC, id) AS rank
  FROM grouped
)
SELECT json_group_array(json_object('id', id, 'hash', hash, 'bucket', bucket, 'rank', rank)) AS photos
FROM (SELECT * FROM best WHERE rank <= ${PHOTOS_PER_GROUP} ORDER BY bucket, taken, id)`;

/** The binds of `slideshowSql`, in order. */
export const slideshowBinds = (album: string, total: number, scope: unknown[]): unknown[] => [
  album, ...scope, album, ...scope, total, album, ...scope,
];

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
