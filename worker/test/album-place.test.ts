import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error Vite raw import, resolved by the test runner
import migration0030 from '../migrations/0030_journeys.sql?raw';
import { PHOTOS_MIGRATION_STATEMENTS } from '../migrations/index';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const STRANGER = 'stranger@example.com';
const PLACE = { name: 'Central Park', lat: 40.78, lon: -73.97 };

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const put = (as: string, body: unknown) =>
  SELF.fetch('https://example.com/albums/place', {
    method: 'PUT',
    headers: { ...readHeaders(as), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const column = async (album = 'Park') =>
  (await env.DB.prepare('SELECT place FROM albums WHERE name = ?').bind(album).first<{ place: string | null }>())!.place;

async function insertPhoto(id: string, album: string) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', 'a.jpg', ?, '2026-03-05T10:00:00', 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id,
    `hash-${id}-0123456789`,
    album
  );
}

beforeEach(async () => {
  await run('DELETE FROM photos');
  await insertPhoto('p1', 'Park');
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Park'`);
});

describe('PUT /albums/place', () => {
  it('owner saves a place', async () => {
    const res = await put(OWNER, { album: 'Park', place: PLACE });
    expect(res.status).toBe(200);
    expect(JSON.parse((await column())!)).toEqual(PLACE);
  });

  it('null clears it', async () => {
    await put(OWNER, { album: 'Park', place: PLACE });
    expect((await put(OWNER, { album: 'Park', place: null })).status).toBe(200);
    expect(await column()).toBeNull();
  });

  it('viewer gets 403 and stranger gets 404, unchanged', async () => {
    expect((await put(VIEWER, { album: 'Park', place: PLACE })).status).toBe(403);
    expect((await put(STRANGER, { album: 'Park', place: PLACE })).status).toBe(404);
    expect((await put(OWNER, { album: 'Nope', place: PLACE })).status).toBe(404);
    expect(await column()).toBeNull();
  });

  it('bad values give 400', async () => {
    expect((await put(OWNER, { album: 'Park', place: { ...PLACE, lat: 91 } })).status).toBe(400);
    expect((await put(OWNER, { album: 'Park', place: { ...PLACE, lon: -181 } })).status).toBe(400);
    expect((await put(OWNER, { album: 'Park', place: { ...PLACE, name: '' } })).status).toBe(400);
    expect((await put(OWNER, { album: 'Park', place: { ...PLACE, name: 'x'.repeat(121) } })).status).toBe(400);
  });

  it('a photo ingest keeps the place', async () => {
    await put(OWNER, { album: 'Park', place: PLACE });
    await insertPhoto('p2', 'Park');
    expect(JSON.parse((await column())!)).toEqual(PLACE);
  });

  it('the migration mirror matches the file', () => {
    for (const stmt of PHOTOS_MIGRATION_STATEMENTS.filter((s) => s.includes('journeys') || s.includes('ADD COLUMN place TEXT;') && s.includes('albums'))) {
      expect(migration0030 as string).toContain(stmt);
    }
  });
});
