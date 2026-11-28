import type { Context } from 'hono';
import { userOf } from '../access';
import { scopeFor } from '../db/visibility';
import type { Env } from '../types';

export const MAX_MOSAIC_PEOPLE = 6;
export const MAX_MOSAIC_PHOTOS = 400;

/**
 * Photos of the asked people, for the mosaic tiles. Photos with more of the people come first. Then each person gets
 * turns, newest photo first. The person ids drive the query (a person index of faces), and photos are primary-key
 * lookups. The unary `+` keeps the planner on that index. Binds: JSON person ids, scope params.
 */
export const mosaicPhotosSql = (scopeSql: string) => `WITH hit AS (
    SELECT f.photo_id AS id, COUNT(DISTINCT f.person_id) AS n, MIN(f.person_id) AS who
    FROM json_each(?) j CROSS JOIN faces f ON f.person_id = j.value
    WHERE +f.assign_status IN ('auto', 'confirmed') AND +f.ignored_at IS NULL
    GROUP BY f.photo_id),
  shown AS (
    SELECT hit.id, ph.content_hash, hit.n, hit.who,
      ROW_NUMBER() OVER (PARTITION BY hit.n, hit.who ORDER BY ph.date_time DESC, hit.id) AS turn
    FROM hit CROSS JOIN photos ph ON ph.id = hit.id
    WHERE 1 = 1${scopeSql})
  SELECT id, content_hash FROM shown ORDER BY n DESC, turn, who LIMIT ${MAX_MOSAIC_PHOTOS}`;

/**
 * No role check is read: an unknown or invisible person or photo matches nothing, and the answer holds no names.
 * D1: 1 statement, 0 writes.
 */
export async function mosaicRoute(c: Context<{ Bindings: Env }>) {
  const requested = (c.req.query('ids') ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  const people = [...new Set(requested)];
  if (people.length === 0 || people.length > MAX_MOSAIC_PEOPLE)
    return c.json({ error: `ids must list 1 to ${MAX_MOSAIC_PEOPLE} ids` }, 400);
  const access = scopeFor(userOf(c), 'ph.album');
  const { results } = await c.env.DB.prepare(mosaicPhotosSql(access.sql))
    .bind(JSON.stringify(people), ...access.params)
    .all<{ id: string; content_hash: string }>();
  return c.json({ photos: results.map((r) => ({ id: r.id, thumbnailUrl: `/thumbnails/${r.content_hash}` })) });
}
