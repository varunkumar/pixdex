import type { Context } from 'hono';
import type { Env } from '../types';
import { userOf } from '../access';
import { isPhoneCaller } from '../auth';
import { photoAccess } from '../db/visibility';

const CONTENT_HASH_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024; // 2MB

function keyFor(contentHash: string): string {
  return `${contentHash}.jpg`;
}

export async function putThumbnailRoute(c: Context<{ Bindings: Env }>) {
  const contentHash = c.req.param('contentHash');
  if (!contentHash || !CONTENT_HASH_PATTERN.test(contentHash)) {
    return c.text('Bad Request', 400);
  }

  const contentLength = c.req.header('content-length');
  if (contentLength && Number(contentLength) > MAX_THUMBNAIL_BYTES) {
    return c.text('Payload Too Large', 413);
  }

  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength > MAX_THUMBNAIL_BYTES) {
    return c.text('Payload Too Large', 413);
  }

  // A phone token may not replace the thumbnail of a photo from another source: one UNIQUE(content_hash) read,
  // phone requests only (each new iPhone photo sends one thumbnail).
  if (isPhoneCaller(c)) {
    const row = await c.env.DB.prepare('SELECT source FROM photos WHERE content_hash = ?').bind(contentHash).first<{ source: string }>();
    if (row && row.source !== 'iphone') return c.text('Conflict', 409);
  }

  await c.env.THUMBNAILS.put(keyFor(contentHash), bytes, {
    httpMetadata: { contentType: 'image/jpeg' },
  });
  return c.text('created', 201);
}

export async function getThumbnailRoute(c: Context<{ Bindings: Env }>) {
  const contentHash = c.req.param('contentHash');
  if (!contentHash) {
    return c.text('Bad Request', 400);
  }
  // Every viewer needs a visible photo: one UNIQUE(content_hash) search plus one albums primary-key
  // search (photoAccess), so one D1 read per thumbnail request (the response is immutable-cached for a year).
  const access = photoAccess(userOf(c), 'p');
  const visible = await c.env.DB.prepare(`SELECT 1 AS x FROM photos p${access.join} WHERE p.content_hash = ?${access.where}`)
    .bind(contentHash, ...access.params)
    .first();
  if (!visible) {
    return c.text('Not Found', 404);
  }
  const object = await c.env.THUMBNAILS.get(keyFor(contentHash));
  if (!object) {
    return c.text('Not Found', 404);
  }
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'image/jpeg',
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
}

/**
 * The stored thumbnail for the owner's agent (`backfill-colors` reads its pixels). The ingest token already sees
 * every photo, so there is no D1 read: one R2 get. The phone token cannot call it (not in PHONE_ROUTES).
 */
export async function getIngestThumbnailRoute(c: Context<{ Bindings: Env }>) {
  const contentHash = c.req.param('contentHash');
  if (!contentHash || !CONTENT_HASH_PATTERN.test(contentHash)) {
    return c.text('Bad Request', 400);
  }
  const object = await c.env.THUMBNAILS.get(keyFor(contentHash));
  if (!object) {
    return c.text('Not Found', 404);
  }
  return new Response(object.body, { headers: { 'Content-Type': object.httpMetadata?.contentType ?? 'image/jpeg' } });
}
