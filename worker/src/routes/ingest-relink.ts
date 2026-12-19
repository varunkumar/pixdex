import type { Context } from 'hono';
import * as z from 'zod/mini';
import type { Env } from '../types';

const requestSchema = z.object({
  items: z
    .array(
      z.object({
        hash: z.string().check(z.minLength(1), z.maxLength(128)),
        driveFileId: z.string().check(z.minLength(1), z.maxLength(200)),
      })
    )
    .check(z.minLength(1), z.maxLength(100)),
  dryRun: z.optional(z.boolean()),
});

/**
 * Changes the source of indexed local photos to Google Drive, matched by content hash. Only `source`,
 * `drive_file_id` and `path` change: the content hash, album, owner edits, faces and thumbnails stay.
 * Rows that are not `local` are never written. `alreadyDrive` counts rows that already come from Drive.
 * Cost: at most 100 rows read through the UNIQUE(content_hash) index and 100 written, in one statement.
 */
export async function ingestRelinkRoute(c: Context<{ Bindings: Env }>) {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: z.flattenError(parsed.error) }, 400);
  }

  const items = JSON.stringify(parsed.data.items);
  const hashes = `SELECT json_extract(value, '$.hash') FROM json_each(?1)`;
  const counts = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(source = 'local'), 0) AS matched, COALESCE(SUM(source = 'google_drive'), 0) AS drive
     FROM photos WHERE content_hash IN (${hashes})`
  )
    .bind(items)
    .first<{ matched: number; drive: number }>();
  const matched = counts?.matched ?? 0;
  const alreadyDrive = counts?.drive ?? 0;
  if (parsed.data.dryRun || matched === 0) {
    return c.json({ matched, updated: 0, alreadyDrive });
  }

  await c.env.DB.prepare(
    `WITH m AS MATERIALIZED (
       SELECT json_extract(value, '$.hash') AS h, json_extract(value, '$.driveFileId') AS d FROM json_each(?1)
     )
     UPDATE photos
     SET source = 'google_drive', drive_file_id = m.d, path = NULL
     FROM m
     WHERE photos.content_hash = m.h AND photos.source = 'local'`
  )
    .bind(items)
    .run();
  return c.json({ matched, updated: matched, alreadyDrive });
}
