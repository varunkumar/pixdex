import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { readHeaders } from './helpers';

const payload = {
  id: '123e4567-e89b-12d3-a456-426614174000',
  contentHash: 'hash-1',
  source: 'local' as const,
  path: '/Users/me/Photos/leopard.jpg',
  filename: 'leopard.jpg',
  dateTime: '2026-01-05T10:00:00.000Z',
  width: 4000,
  height: 3000,
  format: 'jpeg',
  fileSize: 5_000_000,
  subjects: ['leopard'],
  colors: ['gold', 'green'],
  patterns: ['spots'],
  tags: ['leopard', 'big cat', 'tree'],
  season: 'winter',
  environment: 'dense forest',
  album: 'Kanha 2026',
  description: 'A leopard resting on a tree branch at dusk.',
  suggestedCaption: 'Golden hour, golden coat. 🐆',
  suggestedHashtags: ['leopard', 'wildlife', 'kanha'],
  modelProvider: 'ollama',
  modelName: 'qwen3.5:27b-mlx',
  ownerEmail: 'owner@example.com',
};

describe('POST /ingest/photo', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
  });

  it('stores a google_photos photo with its gphotos path', async () => {
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, source: 'google_photos', path: 'gphotos://abc', album: 'Mobile Uploads 2026' }),
    });
    expect(response.status).toBe(201);
    const row = await env.DB.prepare('SELECT source, path FROM photos').first();
    expect(row).toEqual({ source: 'google_photos', path: 'gphotos://abc' });
  });

  it('rejects the reserved album name @favourites with 400', async () => {
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, album: '@favourites' }),
    });
    expect(response.status).toBe(400);
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM photos').first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it('inserts a photo row that is immediately searchable', async () => {
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(201);

    const row = await env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind('123e4567-e89b-12d3-a456-426614174000').first();
    expect(row?.filename).toBe('leopard.jpg');
    expect(row?.model_name).toBe('qwen3.5:27b-mlx');

    const match = await env.DB.prepare(
      `SELECT photos.id FROM photos JOIN photos_fts ON photos.rowid = photos_fts.rowid WHERE photos_fts MATCH 'leopard'`
    ).all<{ id: string }>();
    expect(match.results.map((r) => r.id)).toEqual(['123e4567-e89b-12d3-a456-426614174000']);
  });

  it('updates file identity and album fields on re-ingest of the same id', async () => {
    await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const moved = {
      ...payload,
      path: '/Users/me/Photos/Kanha 2026 (renamed)/leopard.jpg',
      filename: 'leopard-renamed.jpg',
      album: 'Kanha 2026 (renamed)',
    };
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(moved),
    });
    expect(response.status).toBe(201);

    const row = await env.DB.prepare('SELECT path, filename, album FROM photos WHERE id = ?')
      .bind(payload.id)
      .first<{ path: string; filename: string; album: string }>();
    expect(row?.path).toBe(moved.path);
    expect(row?.filename).toBe(moved.filename);
    expect(row?.album).toBe(moved.album);
  });

  it('accepts a photo from the iPhone app, with no path and no Drive id', async () => {
    const { path: _path, ...rest } = payload;
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...rest, source: 'iphone', filename: 'IMG_0001.HEIC' }),
    });
    expect(response.status).toBe(201);
    const row = await env.DB.prepare('SELECT source, path, drive_file_id FROM photos WHERE id = ?')
      .bind(payload.id).first<{ source: string; path: string | null; drive_file_id: string | null }>();
    expect(row).toEqual({ source: 'iphone', path: null, drive_file_id: null });
  });

  it('returns 409 when content_hash collides with a different id', async () => {
    await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const otherId = {
      ...payload,
      id: '223e4567-e89b-12d3-a456-426614174001',
    };
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(otherId),
    });
    expect(response.status).toBe(409);
    const body = (await response.json()) as any;
    expect(body.error).toBe('content_hash already exists for a different id');
  });

  it('returns 400 (not 500) for a malformed JSON body', async () => {
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: '{not valid json',
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as any;
    expect(body.error).toBe('Invalid JSON body');
  });

  it('makes colors, patterns and season searchable on ingest', async () => {
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, description: 'An animal.', colors: ['vermilion'], patterns: ['rosettes'], season: 'monsoon' }),
    });
    expect(response.status).toBe(201);

    for (const term of ['vermilion', 'rosettes', 'monsoon']) {
      const search = await SELF.fetch(`https://example.com/search?q=${term}`, {
        headers: readHeaders(),
      });
      expect(((await search.json()) as any).results.map((r: { id: string }) => r.id)).toEqual([payload.id]);
    }
  });
});
