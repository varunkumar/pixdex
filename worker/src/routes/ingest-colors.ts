import type { Context } from 'hono';
import * as z from 'zod/mini';
import type { Env } from '../types';
import { paletteColorsSchema, paletteVersionSchema, replacePalettesStatements } from '../db/colors';

// Dominant colors for already-indexed photos (`backfill-colors`). The phone token cannot call these routes (they
// are not in PHONE_ROUTES). See docs/agents/colors.md.

const MAX_PHOTOS = 100;

/** The ids of up to 100 photos by the unique content_hash index (a plan test checks it). */
export const COLOR_ROWS_BY_HASH_SQL = 'SELECT id, content_hash FROM photos WHERE content_hash IN (SELECT value FROM json_each(?))';

const setSchema = z.object({
  version: paletteVersionSchema,
  photos: z
    .array(z.object({ contentHash: z.string().check(z.minLength(1)), colors: paletteColorsSchema }))
    .check(z.minLength(1), z.maxLength(MAX_PHOTOS)),
});

async function readBody(c: Context<{ Bindings: Env }>): Promise<unknown> {
  return c.req.json().catch(() => undefined);
}

/**
 * Sets the colors of up to 100 photos, keyed by content hash. An empty list stamps the version too ("done, no color
 * reached 10%"), so the backfill does not pick the photo again.
 * Cost per request: one SELECT of those rows by the unique content_hash index, then one batch of 3 set-based
 * statements: DELETE (at most 300 rows), INSERT (at most 300 rows) and UPDATE of palette_version (at most 100 rows;
 * the FTS triggers do not fire on this column).
 */
export async function setColorsRoute(c: Context<{ Bindings: Env }>) {
  const body = await readBody(c);
  if (body === undefined) return c.json({ error: 'Invalid JSON body' }, 400);
  const parsed = setSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const { version, photos } = parsed.data;

  // The last entry wins when a hash is repeated in one request.
  const byHash = new Map(photos.map((p) => [p.contentHash, p.colors]));
  const { results } = await c.env.DB.prepare(COLOR_ROWS_BY_HASH_SQL)
    .bind(JSON.stringify([...byHash.keys()]))
    .all<{ id: string; content_hash: string }>();
  if (results.length > 0) {
    const photos = results.map((r) => ({ photoId: r.id, colors: byHash.get(r.content_hash) ?? [] }));
    await c.env.DB.batch(replacePalettesStatements(c.env.DB, version, photos));
  }
  return c.json({ updated: results.length, unknown: byHash.size - results.length });
}

const pendingSchema = z.object({
  version: paletteVersionSchema,
  cursor: z.optional(z.int().check(z.minimum(0))),
  limit: z.int().check(z.minimum(1), z.maximum(MAX_PHOTOS)),
  album: z.optional(z.string().check(z.minLength(1))),
});

export const pendingColorsSql = (albumClause = '') =>
  `SELECT rowid AS cursor, content_hash, album, filename
     FROM photos
     WHERE (palette_version IS NULL OR palette_version != ?) AND rowid > ?${albumClause}
     ORDER BY rowid LIMIT ?`;

/**
 * Photos whose colors are missing or from another method version. Every photo has a thumbnail, so every source
 * counts (iPhone photos too). Paged by rowid, at most 100 a page; `album` limits it to one album.
 * Rows read: the scan walks rowids from the cursor until it has a page, so one full pass reads each photo row about
 * once. Rows written: 0.
 */
export async function pendingColorsRoute(c: Context<{ Bindings: Env }>) {
  const body = await readBody(c);
  if (body === undefined) return c.json({ error: 'Invalid JSON body' }, 400);
  const parsed = pendingSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const { version, cursor = 0, limit, album } = parsed.data;

  const params: (string | number)[] = [version, cursor];
  let albumClause = '';
  if (album) {
    albumClause = ' AND album = ?';
    params.push(album);
  }
  params.push(limit);
  const { results } = await c.env.DB.prepare(pendingColorsSql(albumClause))
    .bind(...params)
    .all<{ cursor: number; content_hash: string; album: string | null; filename: string }>();
  return c.json({
    items: results.map((r) => ({ contentHash: r.content_hash, album: r.album, filename: r.filename })),
    nextCursor: results.length === limit ? results[results.length - 1].cursor : null,
  });
}

const summarySchema = z.object({ version: paletteVersionSchema });

/** For each album: the photo count and how many still need colors. One pass over photos, for `--list`; 0 written. */
export async function colorsSummaryRoute(c: Context<{ Bindings: Env }>) {
  const body = await readBody(c);
  if (body === undefined) return c.json({ error: 'Invalid JSON body' }, 400);
  const parsed = summarySchema.safeParse(body);
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT album, COUNT(*) AS total,
            SUM(CASE WHEN palette_version IS NULL OR palette_version != ? THEN 1 ELSE 0 END) AS pending
     FROM photos GROUP BY album ORDER BY album`
  )
    .bind(parsed.data.version)
    .all<{ album: string | null; total: number; pending: number }>();
  return c.json({ albums: results });
}
