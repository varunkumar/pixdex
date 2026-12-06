import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_FAVORITES } from '../src/db/favorites';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const STRANGER = 'stranger@example.com';

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (method: string, path: string, as: string) =>
  SELF.fetch(`https://example.com${path}`, { method, headers: readHeaders(as) });

async function insertPhoto(id: string, album: string) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', 'a.jpg', ?, '2026-03-05T10:00:00', 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id,
    `hash-${id}-0123456789`,
    album
  );
}

const rows = async (email: string) =>
  (await env.DB.prepare('SELECT photo_id FROM favorites WHERE user_email = ? ORDER BY photo_id').bind(email).all<{ photo_id: string }>()).results.map(
    (r) => r.photo_id
  );

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM favorites');
  await insertPhoto('k1', 'Kanha');
  await insertPhoto('s1', 'Sundarbans');
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
});

describe('PUT /favorites/:photoId', () => {
  it('lets the owner favourite a photo', async () => {
    expect((await send('PUT', '/favorites/k1', OWNER)).status).toBe(204);
    expect(await rows(OWNER)).toEqual(['k1']);
  });

  it('lets a viewer favourite a photo of a shared album, in their own list only', async () => {
    expect((await send('PUT', '/favorites/k1', VIEWER)).status).toBe(204);
    expect(await rows(VIEWER)).toEqual(['k1']);
    expect(await rows(OWNER)).toEqual([]);
  });

  it('gives 404 for a photo the user cannot see, and writes no row', async () => {
    expect((await send('PUT', '/favorites/s1', VIEWER)).status).toBe(404);
    expect((await send('PUT', '/favorites/k1', STRANGER)).status).toBe(404);
    expect(await rows(VIEWER)).toEqual([]);
    expect(await rows(STRANGER)).toEqual([]);
  });

  it('gives 404 for an unknown photo', async () => {
    expect((await send('PUT', '/favorites/nope', OWNER)).status).toBe(404);
  });

  it('is idempotent and keeps the first created_at', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    const first = await env.DB.prepare('SELECT created_at FROM favorites').first<{ created_at: string }>();
    expect((await send('PUT', '/favorites/k1', OWNER)).status).toBe(204);
    expect(await rows(OWNER)).toEqual(['k1']);
    const second = await env.DB.prepare('SELECT created_at FROM favorites').first<{ created_at: string }>();
    expect(second?.created_at).toBe(first?.created_at);
  });

  describe('at the cap', () => {
    beforeEach(async () => {
      // Fill the list with orphan rows: the cap counts the user's rows, not their visibility.
      await env.DB.batch(
        Array.from({ length: MAX_FAVORITES }, (_, i) =>
          env.DB.prepare("INSERT INTO favorites (user_email, photo_id, created_at) VALUES (?, ?, '2026-01-01T00:00:00.000Z')").bind(OWNER, `orphan-${i}`)
        )
      );
    });

    it('gives 409 for one more favourite', async () => {
      expect((await send('PUT', '/favorites/k1', OWNER)).status).toBe(409);
      expect(await rows(OWNER)).not.toContain('k1');
    });

    it('gives 204 for a photo that is already a favourite', async () => {
      await run("INSERT INTO favorites (user_email, photo_id, created_at) VALUES (?, 'k1', '2026-01-01T00:00:00.000Z')", OWNER);
      await run("DELETE FROM favorites WHERE user_email = ? AND photo_id = 'orphan-0'", OWNER);
      expect((await send('PUT', '/favorites/k1', OWNER)).status).toBe(204);
    });

    it('does not count the rows of another user', async () => {
      expect((await send('PUT', '/favorites/k1', VIEWER)).status).toBe(204);
    });
  });
});

describe('DELETE /favorites/:photoId', () => {
  it('removes the favourite and answers 204', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    expect((await send('DELETE', '/favorites/k1', OWNER)).status).toBe(204);
    expect(await rows(OWNER)).toEqual([]);
  });

  it('answers 204 for a photo that is not a favourite', async () => {
    expect((await send('DELETE', '/favorites/k1', OWNER)).status).toBe(204);
  });

  it('removes only the row of the caller', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    await send('PUT', '/favorites/k1', VIEWER);
    await send('DELETE', '/favorites/k1', VIEWER);
    expect(await rows(OWNER)).toEqual(['k1']);
    expect(await rows(VIEWER)).toEqual([]);
  });
});
