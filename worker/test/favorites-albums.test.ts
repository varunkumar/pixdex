import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const FAV = '@favourites';

interface Entry {
  name: string;
  photoCount: number;
  coverPhotoId: string | null;
  coverThumbnailUrl: string | null;
  latestDate: string | null;
  coverFraming: { x: number; y: number; zoom: number } | null;
  role: string;
  virtual?: boolean;
  sharedWith?: string[];
  ownerEmail?: string;
}

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (method: string, path: string, as: string, body?: unknown) =>
  SELF.fetch(`https://example.com${path}`, {
    method,
    headers: { ...readHeaders(as), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const hashOf = (id: string) => `hash-${id}-0123456789`;
const list = async (as: string, query = 'limit=12&offset=0') =>
  (await (await send('GET', `/albums?${query}`, as)).json<{ albums: Entry[]; total: number }>());
const entryOf = async (as: string) => (await list(as, `limit=1&name=${encodeURIComponent(FAV)}`)).albums[0];

async function insertPhoto(id: string, album: string, dateTime: string) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', 'a.jpg', ?, ?, 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id,
    hashOf(id),
    album,
    dateTime
  );
}
/** An explicit time, so "newest favourite" is fixed. */
const favour = (email: string, id: string, at: string) =>
  run('INSERT INTO favorites (user_email, photo_id, created_at) VALUES (?, ?, ?)', email, id, at);
const setCover = (as: string, photoId: string) => send('PUT', '/albums/cover', as, { album: FAV, photoId });
const setFraming = (as: string, id: string, over: Record<string, unknown> = {}) =>
  send('PUT', '/albums/framing', as, { album: FAV, contentHash: hashOf(id), x: 20, y: 70, zoom: 1.5, ...over });

beforeEach(async () => {
  await run('DELETE FROM favorites');
  await run('DELETE FROM favorite_prefs');
  await run('DELETE FROM photos');
  await insertPhoto('k1', 'Kanha', '2026-03-05T10:00:00');
  await insertPhoto('k2', 'Kanha', '2026-03-01T10:00:00');
  await insertPhoto('s1', 'Sundarbans', '2026-02-01T10:00:00');
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
});

describe('GET /albums with Favourites', () => {
  it('shows the entry first on page 1 for a user with favourites, with the shape of an own album', async () => {
    const totalBefore = (await list(OWNER)).total;
    await favour(OWNER, 'k2', '2026-04-01T00:00:00.000Z');
    await favour(OWNER, 's1', '2026-04-02T00:00:00.000Z');
    const res = await list(OWNER);
    const first = res.albums[0];
    expect(first.name).toBe(FAV);
    expect(first.photoCount).toBe(2);
    expect(first.role).toBe('owner');
    expect(first.virtual).toBe(true);
    expect(first.sharedWith).toBeUndefined();
    expect(first.ownerEmail).toBeUndefined();
    expect(first.latestDate).toBe('2026-03-01T10:00:00');
    // The newest favourite is the default cover.
    expect(first.coverPhotoId).toBe('s1');
    expect(first.coverThumbnailUrl).toBe(`/thumbnails/${hashOf('s1')}`);
    // The real albums follow, and `total` counts the entry as one item of the list.
    expect(res.albums.slice(1).every((a) => a.name !== FAV)).toBe(true);
    expect(res.total).toBe(totalBefore + 1);
  });

  it.each([1, 2, 3])('keeps every page within the limit of %i and lists each album once, Favourites first', async (limit) => {
    await favour(OWNER, 'k2', '2026-04-01T00:00:00.000Z');
    const names: string[] = [];
    let total = 0;
    for (let offset = 0; offset < 6; offset += limit) {
      const page = await list(OWNER, `limit=${limit}&offset=${offset}`);
      expect(page.albums.length).toBeLessThanOrEqual(limit);
      names.push(...page.albums.map((a) => a.name));
      total = page.total;
    }
    expect(names).toEqual([FAV, 'Kanha', 'Sundarbans']);
    expect(total).toBe(3);
  });

  it('keeps the old paging for a user with no visible favourite', async () => {
    const page = await list(OWNER, 'limit=1&offset=1');
    expect(page.albums.map((a) => a.name)).toEqual(['Sundarbans']);
    expect(page.total).toBe(2);
  });

  it('leaves the entry out for a user with no favourites, on page 2 and in the names list', async () => {
    expect((await list(OWNER)).albums.some((a) => a.name === FAV)).toBe(false);
    await favour(OWNER, 'k1', '2026-04-01T00:00:00.000Z');
    expect((await list(OWNER, 'limit=12&offset=12')).albums.some((a) => a.name === FAV)).toBe(false);
    const names = await (await send('GET', '/albums?names=1', OWNER)).json<{ albums: string[] }>();
    expect(names.albums).not.toContain(FAV);
  });

  it('always returns the entry for name=@favourites, with an empty count and no cover for 0 favourites', async () => {
    const entry = await entryOf(OWNER);
    expect(entry).toMatchObject({ name: FAV, photoCount: 0, coverPhotoId: null, coverThumbnailUrl: null, role: 'owner', virtual: true });
  });

  it('counts only favourites the user can see now, and never those of another user', async () => {
    await favour(VIEWER, 'k1', '2026-04-01T00:00:00.000Z');
    await favour(VIEWER, 's1', '2026-04-02T00:00:00.000Z'); // an orphan row: Sundarbans is not shared
    await favour(OWNER, 'k2', '2026-04-03T00:00:00.000Z');
    const seen = await entryOf(VIEWER);
    expect(seen.photoCount).toBe(1);
    expect(seen.coverPhotoId).toBe('k1');
    await run(`UPDATE albums SET shared_with = NULL WHERE name = 'Kanha'`);
    const lost = await entryOf(VIEWER);
    expect(lost.photoCount).toBe(0);
    expect(lost.coverPhotoId).toBeNull();
    // The row stays. When access returns, the favourite returns.
    await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
    expect((await entryOf(VIEWER)).photoCount).toBe(1);
  });
});

describe('PUT /albums/cover for Favourites', () => {
  it('sets the cover to a favourite and keeps it per user', async () => {
    await favour(OWNER, 'k1', '2026-04-02T00:00:00.000Z');
    await favour(OWNER, 'k2', '2026-04-01T00:00:00.000Z');
    expect((await entryOf(OWNER)).coverPhotoId).toBe('k1');
    const res = await setCover(OWNER, 'k2');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ album: FAV, photoId: 'k2' });
    expect((await entryOf(OWNER)).coverPhotoId).toBe('k2');
    await favour(VIEWER, 'k1', '2026-04-01T00:00:00.000Z');
    expect((await entryOf(VIEWER)).coverPhotoId).toBe('k1');
  });

  it('refuses a photo that is not a favourite, a hidden photo and an unknown photo with 400', async () => {
    await favour(OWNER, 'k1', '2026-04-01T00:00:00.000Z');
    expect((await setCover(OWNER, 'k2')).status).toBe(400);
    expect((await setCover(OWNER, 'nope')).status).toBe(400);
    await favour(VIEWER, 's1', '2026-04-01T00:00:00.000Z'); // a favourite, but not visible to the viewer
    expect((await setCover(VIEWER, 's1')).status).toBe(400);
    expect((await entryOf(OWNER)).coverPhotoId).toBe('k1');
  });

  it('falls back to the newest visible favourite when the chosen cover is no longer visible', async () => {
    await favour(VIEWER, 'k1', '2026-04-01T00:00:00.000Z');
    await favour(VIEWER, 'k2', '2026-04-02T00:00:00.000Z');
    expect((await setCover(VIEWER, 'k1')).status).toBe(200);
    await run('DELETE FROM favorites WHERE user_email = ? AND photo_id = ?', VIEWER, 'k1');
    expect((await entryOf(VIEWER)).coverPhotoId).toBe('k2');
  });
});

describe('PUT /albums/framing for Favourites', () => {
  beforeEach(async () => {
    await favour(OWNER, 'k1', '2026-04-02T00:00:00.000Z');
    await favour(OWNER, 'k2', '2026-04-01T00:00:00.000Z');
  });

  it('saves the framing of the current cover', async () => {
    const res = await setFraming(OWNER, 'k1');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ album: FAV, coverFraming: { x: 20, y: 70, zoom: 1.5 } });
    expect((await entryOf(OWNER)).coverFraming).toEqual({ x: 20, y: 70, zoom: 1.5 });
  });

  it('gives 409 for the hash of a photo that is not the current cover', async () => {
    expect((await setFraming(OWNER, 'k2')).status).toBe(409);
    expect((await entryOf(OWNER)).coverFraming).toBeNull();
  });

  it('stores the centre at 1x as no framing, and a new cover drops the old framing', async () => {
    await setFraming(OWNER, 'k1');
    await setCover(OWNER, 'k2');
    expect((await entryOf(OWNER)).coverFraming).toBeNull();
    await setFraming(OWNER, 'k2');
    await setFraming(OWNER, 'k2', { x: 50, y: 50, zoom: 1 });
    expect((await entryOf(OWNER)).coverFraming).toBeNull();
  });

  it('does not change the prefs of another user', async () => {
    await favour(VIEWER, 'k1', '2026-04-01T00:00:00.000Z');
    await setFraming(OWNER, 'k1');
    expect((await entryOf(VIEWER)).coverFraming).toBeNull();
  });

  it('gives 400 for a body with no album name and keeps normal albums on the old path', async () => {
    expect((await send('PUT', '/albums/framing', OWNER, { album: FAV, contentHash: '', x: 1, y: 1, zoom: 1 })).status).toBe(400);
    const res = await send('PUT', '/albums/framing', OWNER, { album: 'Kanha', contentHash: hashOf('k1'), x: 20, y: 70, zoom: 1.5 });
    expect([200, 409]).toContain(res.status);
  });
});

describe('PUT /albums/shares for Favourites', () => {
  it('gives 403 to every user and writes nothing', async () => {
    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM albums').first<{ n: number }>();
    for (const who of [OWNER, VIEWER]) {
      const res = await send('PUT', '/albums/shares', who, { album: FAV, emails: ['x@example.com'] });
      expect(res.status).toBe(403);
    }
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM albums').first<{ n: number }>())!.n).toBe(before!.n);
    expect(await env.DB.prepare('SELECT 1 FROM albums WHERE name = ?').bind(FAV).first()).toBeNull();
  });
});
