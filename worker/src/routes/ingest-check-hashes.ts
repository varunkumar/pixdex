import * as z from 'zod/mini';
import type { Context } from 'hono';
import type { Env } from '../types';

const requestSchema = z.object({
  hashes: z.array(z.string()).check(z.maxLength(500)),
  // The phone asks which known iPhone photos still need faces with this model (a partial send left them without).
  facesModel: z.optional(z.string().check(z.minLength(1), z.maxLength(60))),
});

// D1's documented limit is 100 bound parameters per query, so the (up to
// 500) hashes accepted at the API level are checked in chunks of 100.
const D1_MAX_BINDINGS = 100;

export async function checkHashesRoute(c: Context<{ Bindings: Env }>) {
  let payload: unknown;
  try {
    payload = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const body = requestSchema.safeParse(payload);
  if (!body.success) {
    return c.json({ error: z.flattenError(body.error) }, 400);
  }

  const { hashes, facesModel } = body.data;
  if (hashes.length === 0) {
    return facesModel ? c.json({ known: [], facesPending: [] }) : c.json({ known: [] });
  }

  // Same search of the UNIQUE(content_hash) index either way: one row read per known hash. With facesModel the two
  // more columns come from that same row.
  const columns = facesModel ? 'content_hash, source, faces_scanned_model' : 'content_hash';
  const known = new Set<string>();
  const facesPending = new Set<string>();
  for (let i = 0; i < hashes.length; i += D1_MAX_BINDINGS) {
    const chunk = hashes.slice(i, i + D1_MAX_BINDINGS);
    const placeholders = chunk.map(() => '?').join(',');
    const result = await c.env.DB.prepare(
      `SELECT ${columns} FROM photos WHERE content_hash IN (${placeholders})`
    )
      .bind(...chunk)
      .all<{ content_hash: string; source?: string; faces_scanned_model?: string | null }>();
    for (const r of result.results) {
      known.add(r.content_hash);
      // Only iPhone photos: the phone may not send faces of a photo from another source.
      if (facesModel && r.source === 'iphone' && r.faces_scanned_model !== facesModel) facesPending.add(r.content_hash);
    }
  }

  if (!facesModel) return c.json({ known: Array.from(known) });
  return c.json({ known: Array.from(known), facesPending: Array.from(facesPending) });
}
