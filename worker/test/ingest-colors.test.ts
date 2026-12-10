import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { readHeaders } from './helpers';

const ingest = (path: string, body: unknown, token = env.INGEST_TOKEN) =>
  SELF.fetch(`https://example.com${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const red = [{ name: 'red', hex: '#c81e28', share: 72 }];
const palette = async (id: string) =>
  (await (await SELF.fetch(`https://example.com/photos/${id}`, { headers: readHeaders() })).json<{ palette: unknown }>()).palette;

describe('color ingest routes', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photo_colors').run();
    await env.DB.prepare('DELETE FROM photos').run();
    await env.DB.prepare(
      `INSERT INTO photos (id, content_hash, source, filename, album, description, search_text, model_provider, model_name, last_indexed, palette_version)
       VALUES ('p1','h1','local','a.jpg','A','','','o','m','2026-09-18T00:00:00.000Z',NULL),
              ('p2','h2','iphone','b.jpg','B','','','o','m','2026-09-18T00:00:00.000Z',NULL),
              ('p3','h3','local','c.jpg','A','','','o','m','2026-09-18T00:00:00.000Z',1)`
    ).run();
  });

  it('POST /ingest/colors sets colors by hash, counts unknown hashes, and an empty list stamps the version', async () => {
    const res = await ingest('/ingest/colors', {
      version: 1,
      photos: [{ contentHash: 'h1', colors: red }, { contentHash: 'h2', colors: [] }, { contentHash: 'nope', colors: red }],
    });
    expect(await res.json()).toEqual({ updated: 2, unknown: 1 });
    expect(await palette('p1')).toEqual([{ name: 'red', hex: '#C81E28', share: 72 }]);
    expect(await palette('p2')).toEqual([]);
  });

  it('POST /ingest/colors replaces old colors and rejects bad bodies', async () => {
    await ingest('/ingest/colors', { version: 1, photos: [{ contentHash: 'h1', colors: red }] });
    await ingest('/ingest/colors', { version: 1, photos: [{ contentHash: 'h1', colors: [{ name: 'blue', hex: '#285ADC', share: 100 }] }] });
    expect(await palette('p1')).toEqual([{ name: 'blue', hex: '#285ADC', share: 100 }]);
    expect((await ingest('/ingest/colors', { version: 1, photos: [] })).status).toBe(400);
    expect((await ingest('/ingest/colors', { version: 0, photos: [{ contentHash: 'h1', colors: red }] })).status).toBe(400);
  });

  it('pending lists missing and old-version photos, pages by cursor and filters by album', async () => {
    const first = await (await ingest('/ingest/colors/pending', { version: 1, limit: 1 })).json<any>();
    expect(first.items).toEqual([{ contentHash: 'h1', album: 'A', filename: 'a.jpg' }]);
    const second = await (await ingest('/ingest/colors/pending', { version: 1, limit: 1, cursor: first.nextCursor })).json<any>();
    expect(second.items.map((i: any) => i.contentHash)).toEqual(['h2']);
    const v2 = await (await ingest('/ingest/colors/pending', { version: 2, limit: 100, album: 'A' })).json<any>();
    expect(v2.items.map((i: any) => i.contentHash)).toEqual(['h1', 'h3']);
    expect(v2.nextCursor).toBeNull();
  });

  it('summary counts pending photos for each album', async () => {
    const res = await (await ingest('/ingest/colors/summary', { version: 1 })).json<any>();
    expect(res.albums).toEqual([
      { album: 'A', total: 2, pending: 1 },
      { album: 'B', total: 1, pending: 1 },
    ]);
  });

  it('GET /ingest/thumbnail gives the stored bytes with the ingest token, 404 when missing', async () => {
    await env.THUMBNAILS.put('h1h1h1h1h1h1h1h1.jpg', new Uint8Array([1, 2, 3]));
    const get = (hash: string, token: string) =>
      SELF.fetch(`https://example.com/ingest/thumbnail/${hash}`, { headers: { Authorization: `Bearer ${token}` } });
    const ok = await get('h1h1h1h1h1h1h1h1', env.INGEST_TOKEN);
    expect(ok.status).toBe(200);
    expect([...new Uint8Array(await ok.arrayBuffer())]).toEqual([1, 2, 3]);
    expect((await get('missingmissing00', env.INGEST_TOKEN)).status).toBe(404);
    expect((await get('h1h1h1h1h1h1h1h1', 'wrong')).status).toBe(401);
  });
});
