import type { Context } from 'hono';
import { userOf } from '../access';
import { MAX_FAVORITES } from '../db/favorites';
import { photoAccess } from '../db/visibility';
import type { Env } from '../types';

/**
 * PUT /favorites/:photoId: adds the photo to the caller's own favourites. Any user who can see the photo may do it, a
 * viewer of a shared album too (404 when the photo is not visible). Idempotent: 204 again for a photo that is already a
 * favourite, and its created_at stays. 409 for a new favourite beyond MAX_FAVORITES.
 * D1: 1 primary-key read (photoAccess), then 1 insert that counts at most MAX_FAVORITES index entries of the caller
 * (only for a new row, the EXISTS test comes first), 1 row written. A second read only when nothing was written.
 */
export async function putFavoriteRoute(c: Context<{ Bindings: Env }>) {
  const id = c.req.param('photoId') ?? '';
  const user = userOf(c);
  const access = photoAccess(user, 'p');
  const visible = await c.env.DB.prepare(`SELECT 1 AS ok FROM photos p${access.join} WHERE p.id = ?${access.where}`)
    .bind(id, ...access.params)
    .first();
  if (!visible) return c.text('Not Found', 404);

  const res = await c.env.DB.prepare(
    `INSERT INTO favorites (user_email, photo_id, created_at)
     SELECT ?1, ?2, ?3
     WHERE NOT EXISTS (SELECT 1 FROM favorites WHERE user_email = ?1 AND photo_id = ?2)
       AND (SELECT COUNT(*) FROM favorites WHERE user_email = ?1) < ?4
     ON CONFLICT DO NOTHING`
  )
    .bind(user.email, id, new Date().toISOString(), MAX_FAVORITES)
    .run();
  if (res.meta.changes) return c.body(null, 204);

  // Nothing written: the photo is already a favourite (204), or the list is full (409).
  const existing = await c.env.DB.prepare('SELECT 1 AS ok FROM favorites WHERE user_email = ? AND photo_id = ?').bind(user.email, id).first();
  return existing ? c.body(null, 204) : c.json({ error: `At most ${MAX_FAVORITES} favourites` }, 409);
}

/**
 * DELETE /favorites/:photoId: removes the photo from the caller's own favourites. It needs no access check: it can only
 * delete the caller's own row. Idempotent, 204. D1: 1 row written at most.
 */
export async function deleteFavoriteRoute(c: Context<{ Bindings: Env }>) {
  await c.env.DB.prepare('DELETE FROM favorites WHERE user_email = ? AND photo_id = ?')
    .bind(userOf(c).email, c.req.param('photoId') ?? '')
    .run();
  return c.body(null, 204);
}
