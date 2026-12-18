import type { Context } from 'hono';
import * as z from 'zod/mini';
import type { Env } from '../types';
import { userOf } from '../access';
import { scopeFor } from '../db/visibility';
import { primaryTextForRow, searchTextForRow, type PhotoRow } from '../db/photos';

const MAX_IDS = 200;
const photoIds = z.array(z.string().check(z.minLength(1), z.maxLength(128))).check(z.minLength(1), z.maxLength(MAX_IDS));
const putBody = z.object({
  photoIds,
  // null means "Not an animal": the photo leaves every species page and the search words of the model.
  species: z.nullable(
    z.object({
      common: z.string().check(z.trim(), z.minLength(1), z.maxLength(120)),
      scientific: z.string().check(z.trim(), z.minLength(1), z.maxLength(200)),
    })
  ),
});
const deleteBody = z.object({ photoIds });

type Ctx = Context<{ Bindings: Env }>;

/**
 * Loads the photos and checks the caller owns every album. All or nothing: a missing or hidden photo gives 404 and a
 * visible photo in an album the caller does not own gives 403, before any write. Reads at most 200 photo rows and one
 * albums row for each distinct album (a primary-key probe).
 */
async function ownedPhotos(c: Ctx, ids: string[]): Promise<{ rows: PhotoRow[] } | Response> {
  const user = userOf(c);
  const unique = [...new Set(ids)];
  const found = await c.env.DB.prepare('SELECT * FROM photos WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(unique))
    .all<PhotoRow>();
  if (found.results.length !== unique.length) return c.text('Not Found', 404);
  const albums = [...new Set(found.results.map((r) => r.album ?? ''))];
  const roles = await c.env.DB.prepare(
    `SELECT name, owner_email = ? AS owner, EXISTS(SELECT 1 FROM json_each(albums.shared_with) WHERE value = ?) AS shared
     FROM albums WHERE name IN (SELECT value FROM json_each(?))`
  )
    .bind(user.email, user.email, JSON.stringify(albums))
    .all<{ name: string; owner: number | null; shared: number }>();
  const byName = new Map(roles.results.map((r) => [r.name, r]));
  let foreign = false;
  for (const album of albums) {
    const role = byName.get(album);
    if (!role || (!role.owner && !role.shared)) return c.text('Not Found', 404);
    if (!role.owner) foreign = true;
  }
  if (foreign) return c.text('Forbidden', 403);
  return { rows: found.results };
}

async function writeOverride(c: Ctx, ids: string[], value: string | null) {
  const owned = await ownedPhotos(c, ids);
  if (owned instanceof Response) return owned;
  const statements = owned.rows.map((row) => {
    row.user_species = value;
    return c.env.DB.prepare('UPDATE photos SET user_species = ?, search_text = ?, search_primary = ? WHERE id = ?').bind(
      value,
      searchTextForRow(row),
      primaryTextForRow(row),
      row.id
    );
  });
  await c.env.DB.batch(statements);
  return c.json({ updated: owned.rows.length });
}

/** Sets the species of photos, or marks them "Not an animal" (species null). Album owner only. */
export async function putSpeciesRoute(c: Ctx) {
  const parsed = putBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const { photoIds: ids, species } = parsed.data;
  return writeOverride(c, ids, JSON.stringify(species ? [{ common: species.common, scientific: species.scientific }] : []));
}

/** Clears the override, so the model species show again. Album owner only. */
export async function deleteSpeciesRoute(c: Ctx) {
  const parsed = deleteBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  return writeOverride(c, parsed.data.photoIds, null);
}

const likeEscape = (text: string) => text.replace(/[\\%_]/g, (m) => '\\' + m);

/**
 * Species names for the picker, from the species of the visible photos. Reads the matching species_photos rows
 * (a substring match cannot use an index, so it scans the table, about one row per photo) and one photos probe each.
 */
export async function suggestSpeciesRoute(c: Ctx) {
  const q = (c.req.query('q') ?? '').trim();
  if (q.length < 1 || q.length > 80) return c.json({ error: 'q must have 1 to 80 characters' }, 400);
  const scope = scopeFor(userOf(c), 'p.album');
  const like = `%${likeEscape(q)}%`;
  const prefix = `${likeEscape(q)}%`;
  const result = await c.env.DB.prepare(
    `SELECT sp.scientific AS scientific, MIN(sp.common) AS common, COUNT(*) AS n,
            MAX(sp.common LIKE ? ESCAPE '\\' OR sp.scientific LIKE ? ESCAPE '\\') AS starts
     FROM species_photos sp JOIN photos p ON p.id = sp.photo_id
     WHERE (sp.common LIKE ? ESCAPE '\\' OR sp.scientific LIKE ? ESCAPE '\\')${scope.sql}
     GROUP BY sp.scientific ORDER BY starts DESC, n DESC, sp.scientific LIMIT 10`
  )
    .bind(prefix, prefix, like, like, ...scope.params)
    .all<{ scientific: string; common: string }>();
  return c.json({ species: result.results.map((r) => ({ common: r.common, scientific: r.scientific })) });
}
