import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { albumPick } from '../src/db/favorites';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const FAV = encodeURIComponent('@favourites');

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (method: string, path: string, as: string) =>
  SELF.fetch(`https://example.com${path}`, { method, headers: readHeaders(as) });
const getJson = async (path: string, as: string) => (await SELF.fetch(`https://example.com${path}`, { headers: readHeaders(as) })).json<any>();
const ids = (res: any) => res.results.map((r: any) => r.id);

async function insertPhoto(id: string, album: string, dateTime = '2026-03-05T10:00:00') {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', ?, ?, ?, 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id,
    `hash-${id}-0123456789`,
    `${id}.jpg`,
    album,
    dateTime
  );
}

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM favorites');
  await insertPhoto('k1', 'Kanha', '2026-03-05T10:00:00');
  await insertPhoto('k2', 'Kanha', '2026-03-06T10:00:00');
  await insertPhoto('s1', 'Sundarbans', '2026-03-07T10:00:00');
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
});

describe('albumPick', () => {
  it('matches a normal album by name', () => {
    expect(albumPick({ email: OWNER }, 'Kanha', 'album', 'photos.id')).toEqual({ sql: 'album = ?', params: ['Kanha'] });
  });

  it('matches @favourites through the caller favorites rows', () => {
    const pick = albumPick({ email: OWNER }, '@favourites', 'album', 'photos.id');
    expect(pick.sql).toBe('photos.id IN (SELECT photo_id FROM favorites WHERE user_email = ?)');
    expect(pick.params).toEqual([OWNER]);
  });
});

describe('GET /search?album=@favourites', () => {
  it('lists the favourites of the caller, across albums, newest first', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    await send('PUT', '/favorites/s1', OWNER);
    const res = await getJson(`/search?album=${FAV}&sort=date`, OWNER);
    expect(ids(res)).toEqual(['s1', 'k1']);
    expect(res.total).toBe(2);
    expect(res.results.every((r: any) => r.favorite === true)).toBe(true);
  });

  it('is empty with status 200 for a user with no favourites', async () => {
    const res = await SELF.fetch(`https://example.com/search?album=${FAV}`, { headers: readHeaders(OWNER) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [], total: 0 });
  });

  it('never shows the favourites of another user', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    const res = await getJson(`/search?album=${FAV}`, VIEWER);
    expect(res.results).toEqual([]);
    expect(res.total).toBe(0);
  });

  it('hides a favourite when the viewer loses access to its album, and shows it again when access returns', async () => {
    await send('PUT', '/favorites/k1', VIEWER);
    expect(ids(await getJson(`/search?album=${FAV}`, VIEWER))).toEqual(['k1']);
    await run(`UPDATE albums SET shared_with = NULL WHERE name = 'Kanha'`);
    const gone = await getJson(`/search?album=${FAV}`, VIEWER);
    expect(gone.results).toEqual([]);
    expect(gone.total).toBe(0);
    await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
    expect(ids(await getJson(`/search?album=${FAV}`, VIEWER))).toEqual(['k1']);
  });

  it('ignores a favourite row whose photo no longer exists', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    await run("INSERT INTO favorites (user_email, photo_id, created_at) VALUES (?, 'gone', '2026-01-01T00:00:00.000Z')", OWNER);
    const res = await getJson(`/search?album=${FAV}`, OWNER);
    expect(ids(res)).toEqual(['k1']);
    expect(res.total).toBe(1);
  });

  it('combines with a text query and pages with offset', async () => {
    await run("UPDATE photos SET search_text = 'langur', search_primary = 'langur' WHERE id IN ('k1', 'k2', 's1')");
    for (const id of ['k1', 'k2', 's1']) await send('PUT', `/favorites/${id}`, OWNER);
    const first = await getJson(`/search?album=${FAV}&q=langur&sort=date&limit=2`, OWNER);
    const second = await getJson(`/search?album=${FAV}&q=langur&sort=date&limit=2&offset=2`, OWNER);
    expect([...ids(first), ...ids(second)]).toEqual(['s1', 'k2', 'k1']);
    expect(first.total).toBe(3);
  });

  it('leaves a normal album search unchanged', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    const res = await getJson('/search?album=Kanha&sort=date', OWNER);
    expect(ids(res)).toEqual(['k2', 'k1']);
  });
});
