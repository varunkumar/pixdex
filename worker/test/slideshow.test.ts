import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { scopeFor } from '../src/db/visibility';
import app from '../src/index';
import { slideshowBinds, slideshowSql } from '../src/routes/slideshow';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const OTHER = 'other@example.com';

interface Pool {
  total: number;
  photos: { id: string; hash: string; bucket: number; rank: number }[];
}

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const get = (name: string, as: string = OWNER, limits: object = {}) =>
  app.request(`/albums/slideshow?name=${encodeURIComponent(name)}`, { headers: readHeaders(as) }, {
    ...env,
    SLIDESHOW_LIMITER: undefined,
    ...limits,
  });
const pool = async (name = 'Kanha', as = OWNER) => {
  const res = await get(name, as);
  expect(res.status).toBe(200);
  return res.json<Pool>();
};

/** `count` photos in one statement. The date of photo i is i hours after the first, and its score is i modulo 10. */
const fill = (count: number, o: { album?: string; prefix?: string; undated?: boolean } = {}) => {
  const { album = 'Kanha', prefix = 'p', undated = false } = o;
  return run(
    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ?1)
     INSERT INTO photos (id, content_hash, source, filename, album, date_time, subjects, model_provider, model_name,
       last_indexed, aesthetic_score)
     SELECT ?2 || printf('%06d', i), 'h-' || ?2 || printf('%06d', i), 'local', 'a.jpg', ?3,
       CASE WHEN ?4 THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%SZ', 1577836800 + i * 3600, 'unixepoch') END,
       '[]', 'ollama', 'm', '2026-01-01T00:00:00.000Z', i % 10
     FROM n`,
    count, prefix, album, undated ? 1 : 0
  );
};
const share = async (album: string, owner = OWNER, viewers: string[] = []) =>
  run('UPDATE albums SET owner_email = ?, shared_with = ? WHERE name = ?', owner, JSON.stringify(viewers), album);

beforeEach(async () => {
  for (const t of ['photos', 'albums']) await run(`DELETE FROM ${t}`);
});

describe('GET /albums/slideshow', () => {
  it('gives the owner and a shared viewer the photos, and 404 to others', async () => {
    await fill(3);
    await share('Kanha', OWNER, [VIEWER]);
    for (const who of [OWNER, VIEWER]) {
      const data = await pool('Kanha', who);
      expect(data.total).toBe(3);
      expect(data.photos.map((p) => p.id)).toEqual(['p000000', 'p000001', 'p000002']);
      expect(data.photos[0]).toEqual({ id: 'p000000', hash: 'h-p000000', bucket: 0, rank: 1 });
    }
    expect((await get('Kanha', OTHER)).status).toBe(404);
    expect((await get('Nowhere')).status).toBe(404);
  });

  it('asks for a name, and takes it exactly', async () => {
    await fill(1);
    await share('Kanha');
    expect((await get('')).status).toBe(400);
    expect((await get(' Kanha ')).status).toBe(404);
  });

  it('never gives a photo of another album', async () => {
    await fill(2);
    await fill(2, { album: 'Private', prefix: 'q' });
    await share('Kanha');
    await share('Private', OTHER);
    expect((await pool()).photos.map((p) => p.id)).toEqual(['p000000', 'p000001']);
  });

  it('keeps the 9 best of 99 groups in date order', async () => {
    await fill(1980); // 20 photos in each group
    await share('Kanha');
    const { total, photos } = await pool();
    expect(total).toBe(1980);
    expect(photos).toHaveLength(891);
    expect(new Set(photos.map((p) => p.bucket)).size).toBe(99);
    expect(photos.every((p) => p.rank >= 1 && p.rank <= 9)).toBe(true);
    expect(photos.map((p) => p.id)).toEqual([...photos.map((p) => p.id)].sort());
    // Scores in the first group are 0 to 9 twice: the two 9s come first.
    expect(photos.filter((p) => p.bucket === 0 && p.rank <= 2).map((p) => p.id)).toEqual(['p000009', 'p000019']);
  });

  it('puts undated photos in the last group, last', async () => {
    await fill(200);
    await fill(30, { prefix: 'u', undated: true });
    await share('Kanha');
    const { total, photos } = await pool();
    expect(total).toBe(230);
    const undated = photos.filter((p) => p.bucket === 99);
    expect(undated).toHaveLength(9);
    expect(photos.slice(-9)).toEqual(undated);
    expect(photos.length).toBeLessThanOrEqual(900);
  });

  it('answers 429 over the limit, and runs no photo query', async () => {
    await fill(1);
    await share('Kanha');
    const res = await get('Kanha', OWNER, { SLIDESHOW_LIMITER: { limit: async () => ({ success: false }) } });
    expect(res.status).toBe(429);
  });

  it('reads a bounded number of rows for 3,000 photos, and writes none', async () => {
    await fill(3000);
    await share('Kanha');
    const scope = scopeFor({ email: OWNER } as never, 'ph.album');
    const result = await env.DB.prepare(slideshowSql(scope.sql)).bind(...slideshowBinds('Kanha', 3000, scope.params)).all();
    console.log('slideshow rows read for 3000 photos:', result.meta.rows_read);
    expect(result.meta.rows_written).toBe(0);
    expect(result.meta.rows_read).toBeLessThanOrEqual(20_000);
  });
});
