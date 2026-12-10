import type { Context } from 'hono';
import * as z from 'zod/mini';
import { userOf } from '../access';
import {
  journeyBody,
  journeyProblem,
  mergeHidden,
  stripHidden,
  MAX_JOURNEY_BYTES,
  MAX_JOURNEYS_LISTED,
  VISIBLE_ALBUMS_SQL,
  type JourneyBody,
  type JourneyData,
} from '../db/journeys';
import type { Env } from '../types';

type C = Context<{ Bindings: Env }>;
interface JourneyRow {
  id: string;
  owner_email: string;
  title: string;
  albums: string;
  data: string;
  updated_at: number;
}

/** The albums of the list that the user can see. One statement. */
async function visibleAlbums(db: D1Database, email: string, names: string[]): Promise<Set<string>> {
  const rows = await db.prepare(VISIBLE_ALBUMS_SQL).bind(JSON.stringify(names), email, email).all<{ name: string }>();
  return new Set(rows.results.map((r) => r.name));
}

/** Reads and checks a body. The size check comes before the JSON parse. */
async function readBody(c: C): Promise<JourneyBody | Response> {
  const declared = Number(c.req.header('Content-Length') ?? 0);
  if (declared > MAX_JOURNEY_BYTES) return c.json({ error: 'Journey too large' }, 413);
  const text = await c.req.text();
  if (text.length > MAX_JOURNEY_BYTES) return c.json({ error: 'Journey too large' }, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }
  const parsed = journeyBody.safeParse(raw);
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const problem = journeyProblem(parsed.data);
  if (problem) return c.json({ error: problem }, 400);
  return parsed.data;
}

const ownJourney = (c: C, id: string, email: string) =>
  c.env.DB.prepare('SELECT * FROM journeys WHERE id = ? AND owner_email = ?').bind(id, email).first<JourneyRow>();

/** GET /journeys: the caller's own journeys, newest first, at most 50. D1: an index range of at most 50 rows. */
export async function listJourneysRoute(c: C) {
  const { email } = userOf(c);
  const rows = await c.env.DB.prepare(
    'SELECT id, title, albums, updated_at FROM journeys WHERE owner_email = ? ORDER BY updated_at DESC LIMIT ?'
  )
    .bind(email, MAX_JOURNEYS_LISTED)
    .all<Omit<JourneyRow, 'data' | 'owner_email'>>();
  return c.json({
    journeys: rows.results.map((r) => ({ id: r.id, title: r.title, albums: JSON.parse(r.albums) as string[], updatedAt: r.updated_at })),
  });
}

/**
 * GET /journeys/:id: one journey of its creator (404 for others). The picks of albums that the caller can no longer
 * see are removed, and those albums are in `hiddenAlbums`. D1: 1 primary-key read + 1 albums read.
 */
export async function getJourneyRoute(c: C) {
  const { email } = userOf(c);
  const row = await ownJourney(c, c.req.param('id') ?? '', email);
  if (!row) return c.text('Not Found', 404);
  const albums = JSON.parse(row.albums) as string[];
  const visible = await visibleAlbums(c.env.DB, email, albums);
  const hidden = albums.filter((a) => !visible.has(a));
  const data = stripHidden(JSON.parse(row.data) as JourneyData, new Set(hidden));
  return c.json({ id: row.id, title: row.title, albums, data, hiddenAlbums: hidden });
}

/** POST /journeys: a new journey. Every album must be visible (else 404). D1: 1 albums read + 1 insert. */
export async function createJourneyRoute(c: C) {
  const { email } = userOf(c);
  const body = await readBody(c);
  if (body instanceof Response) return body;
  const visible = await visibleAlbums(c.env.DB, email, body.albums);
  if (body.albums.some((a) => !visible.has(a))) return c.text('Not Found', 404);
  const id = crypto.randomUUID();
  const now = Date.now();
  await c.env.DB.prepare(
    'INSERT INTO journeys (id, owner_email, title, albums, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, email, body.title, JSON.stringify(body.albums), JSON.stringify(body.data), now, now)
    .run();
  return c.json({ id });
}

/**
 * PUT /journeys/:id: saves a journey of its creator (404 for others). A stored album that the caller can no longer see
 * may stay, and its stored picks are kept; a new album must be visible (else 404).
 * D1: 1 primary-key read + 1 albums read + 1 update.
 */
export async function putJourneyRoute(c: C) {
  const { email } = userOf(c);
  const body = await readBody(c);
  if (body instanceof Response) return body;
  const row = await ownJourney(c, c.req.param('id') ?? '', email);
  if (!row) return c.text('Not Found', 404);
  const stored = new Set(JSON.parse(row.albums) as string[]);
  const visible = await visibleAlbums(c.env.DB, email, body.albums);
  if (body.albums.some((a) => !visible.has(a) && !stored.has(a))) return c.text('Not Found', 404);
  const hidden = new Set(body.albums.filter((a) => !visible.has(a)));
  const data = mergeHidden(JSON.parse(row.data) as JourneyData, body.data, hidden);
  await c.env.DB.prepare('UPDATE journeys SET title = ?, albums = ?, data = ?, updated_at = ? WHERE id = ? AND owner_email = ?')
    .bind(body.title, JSON.stringify(body.albums), JSON.stringify(data), Date.now(), row.id, email)
    .run();
  return c.body(null, 204);
}

/** DELETE /journeys/:id: removes a journey of its creator (404 for others). D1: 1 delete. */
export async function deleteJourneyRoute(c: C) {
  const { email } = userOf(c);
  const res = await c.env.DB.prepare('DELETE FROM journeys WHERE id = ? AND owner_email = ?')
    .bind(c.req.param('id') ?? '', email)
    .run();
  if (!res.meta.changes) return c.text('Not Found', 404);
  return c.body(null, 204);
}
