import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (method: string, path: string, as: string) =>
  SELF.fetch(`https://example.com${path}`, { method, headers: readHeaders(as) });
const getJson = async (path: string, as: string) => (await SELF.fetch(`https://example.com${path}`, { headers: readHeaders(as) })).json<any>();

async function insertPhoto(id: string, album: string) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', ?, ?, '2026-03-05T10:00:00', 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id,
    `hash-${id}-0123456789`,
    `${id}.jpg`,
    album
  );
}

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM favorites');
  await insertPhoto('k1', 'Kanha');
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
});

describe('the favorite flag', () => {
  it('is on photo detail, for the caller only', async () => {
    expect((await getJson('/photos/k1', OWNER)).favorite).toBe(false);
    await send('PUT', '/favorites/k1', OWNER);
    expect((await getJson('/photos/k1', OWNER)).favorite).toBe(true);
    // A viewer of the shared album never sees the owner's choice, and the owner never sees the viewer's.
    expect((await getJson('/photos/k1', VIEWER)).favorite).toBe(false);
    await send('PUT', '/favorites/k1', VIEWER);
    await send('DELETE', '/favorites/k1', OWNER);
    expect((await getJson('/photos/k1', OWNER)).favorite).toBe(false);
    expect((await getJson('/photos/k1', VIEWER)).favorite).toBe(true);
  });

  it('is on each search result, for the caller only', async () => {
    await insertPhoto('k2', 'Kanha');
    await send('PUT', '/favorites/k2', OWNER);
    const own = await getJson('/search?album=Kanha&sort=name', OWNER);
    expect(Object.fromEntries(own.results.map((r: any) => [r.id, r.favorite]))).toEqual({ k1: false, k2: true });
    const theirs = await getJson('/search?album=Kanha&sort=name', VIEWER);
    expect(theirs.results.every((r: any) => r.favorite === false)).toBe(true);
  });

  it('is on a text search result too (the FTS join keeps the parameter order)', async () => {
    await run("UPDATE photos SET search_text = 'langur monkey', search_primary = 'langur' WHERE id = 'k1'");
    await send('PUT', '/favorites/k1', OWNER);
    const res = await getJson('/search?q=langur', OWNER);
    expect(res.results.map((r: any) => [r.id, r.favorite])).toEqual([['k1', true]]);
  });

  it('comes back from PATCH, so a rating change does not clear the heart', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    const res = await SELF.fetch('https://example.com/photos/k1', {
      method: 'PATCH',
      headers: { ...readHeaders(OWNER), 'content-type': 'application/json' },
      body: JSON.stringify({ userRating: 4 }),
    });
    expect(res.status).toBe(200);
    expect((await res.json<any>()).favorite).toBe(true);
  });
});
