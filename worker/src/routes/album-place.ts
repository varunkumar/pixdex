import type { Context } from 'hono';
import * as z from 'zod/mini';
import { albumRole, userOf } from '../access';
import type { Env } from '../types';

export const placeSchema = z.object({
  name: z.string().check(z.minLength(1), z.maxLength(120)),
  lat: z.number().check(z.minimum(-90), z.maximum(90)),
  lon: z.number().check(z.minimum(-180), z.maximum(180)),
});
const placeBody = z.object({ album: z.string().check(z.minLength(1)), place: z.nullable(placeSchema) });

/**
 * PUT /albums/place: saves the place of an album (for an album with no GPS in a journey). Owner only (404 no access,
 * 403 viewer). A null place clears it. D1: 1 albums point read (albumRole) + 1 write (albums.place, one row).
 */
export async function putAlbumPlaceRoute(c: Context<{ Bindings: Env }>) {
  const parsed = placeBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const { album, place } = parsed.data;
  const role = await albumRole(c.env.DB, userOf(c), album);
  if (role === null) return c.text('Not Found', 404);
  if (role !== 'owner') return c.text('Forbidden', 403);
  const value = place && JSON.stringify({ name: place.name, lat: place.lat, lon: place.lon });
  await c.env.DB.prepare('UPDATE albums SET place = ? WHERE name = ?').bind(value, album).run();
  return c.json({ album, place });
}
