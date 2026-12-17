import type { Context } from 'hono';
import { userOf } from '../access';
import { scopeFor } from '../db/visibility';
import { COMBINED_SCORE_SQL } from '../db/rating';
import type { Env } from '../types';

export const PAGE = 160;
const select = `SELECT id, album, source, '/thumbnails/' || content_hash AS thumbnailUrl,
  json_extract(species, '$[0].common') AS common, json_extract(species, '$[0].scientific') AS scientific,
  json_extract(species, '$[0].score') AS confidence, ${COMBINED_SCORE_SQL} AS rating
  FROM photos INDEXED BY idx_wildlife
  WHERE content_hash > '' AND CASE WHEN json_valid(species) THEN json_array_length(species) = 1 AND json_extract(species, '$[0].score') >= 0.9 ELSE 0 END`;

// Finish the current album by id. The next range starts at the next visible album.
export function wildlifeSql(scope: string, single: boolean) {
  const current = `${select} AND album = ? AND id > ? ${scope}`;
  const later = single ? '' : ` UNION ALL ${select} AND album > ? ${scope}`;
  return `${current}${later} ORDER BY album, id LIMIT ${PAGE + 1}`;
}

export async function wildlifeRoute(c: Context<{ Bindings: Env }>) {
  const album = c.req.query('album');
  const after = c.req.query('after') ?? '';
  const id = c.req.query('id') ?? '';
  const user = userOf(c);
  const scope = scopeFor(user, 'album');
  if (album !== undefined) {
    const visible = scopeFor(user, 'name');
    const found = await c.env.DB.prepare(`SELECT 1 FROM albums WHERE name = ?${visible.sql}`)
      .bind(album, ...visible.params)
      .first();
    if (!found) return c.json({ error: 'Not found' }, 404);
  }
  const later = album === undefined ? [after, ...scope.params] : [];
  const { results } = await c.env.DB.prepare(wildlifeSql(scope.sql, album !== undefined))
    .bind(album ?? after, id, ...scope.params, ...later)
    .all<{ album: string; id: string }>();
  const more = results.length > PAGE;
  if (more) results.pop();
  const last = results[results.length - 1];
  return c.json({ photos: results, next: more ? { after: last.album, id: last.id } : null });
}
