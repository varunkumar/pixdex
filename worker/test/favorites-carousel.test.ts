import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { CAROUSEL_PAGE } from '../src/routes/carousel';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const FAV = '@favourites';

interface Page {
  total: number;
  photos: { id: string; hash: string }[];
  next: string | null;
}

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const get = (after?: string, as: string = OWNER) =>
  app.request(
    `/albums/carousel?name=${encodeURIComponent(FAV)}${after === undefined ? '' : `&after=${encodeURIComponent(after)}`}`,
    { headers: readHeaders(as) },
    env
  );
const page = async (after?: string, as = OWNER) => {
  const res = await get(after, as);
  expect(res.status).toBe(200);
  return res.json<Page>();
};
const walk = async (as = OWNER) => {
  const pages: Page[] = [];
  let after: string | undefined;
  do {
    const next = await page(after, as);
    pages.push(next);
    after = next.next ?? undefined;
  } while (after !== undefined && pages.length < 20);
  return pages;
};

async function insertPhoto(id: string, album: string, dateTime: string | null) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, subjects, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', 'a.jpg', ?, ?, '[]', 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id,
    `h-${id}`,
    album,
    dateTime
  );
}
const favour = (email: string, id: string) =>
  run("INSERT INTO favorites (user_email, photo_id, created_at) VALUES (?, ?, '2026-01-01T00:00:00.000Z')", email, id);

beforeEach(async () => {
  await run('DELETE FROM favorites');
  await run('DELETE FROM photos');
  await insertPhoto('k1', 'Kanha', '2026-03-05T10:00:00Z');
  await insertPhoto('k2', 'Kanha', '2026-03-01T10:00:00Z');
  await insertPhoto('s1', 'Sundarbans', '2026-02-01T10:00:00Z');
  await insertPhoto('n1', 'Sundarbans', null);
  await insertPhoto('e1', 'Sundarbans', '');
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
});

describe('GET /albums/carousel?name=@favourites', () => {
  it('lists the favourites oldest first across albums: dated, then undated, then empty-dated', async () => {
    for (const id of ['k1', 'n1', 's1', 'e1', 'k2']) await favour(OWNER, id);
    const res = await page();
    expect(res.photos.map((p) => p.id)).toEqual(['s1', 'k2', 'k1', 'n1', 'e1']);
    expect(res.photos[0].hash).toBe('h-s1');
    expect(res.total).toBe(5);
    expect(res.next).toBeNull();
  });

  it('gives an empty page and status 200 for a user with no favourites', async () => {
    expect(await page()).toEqual({ total: 0, photos: [], next: null });
  });

  it('never uses the favourites of another user', async () => {
    await favour(OWNER, 'k1');
    expect(await page(undefined, VIEWER)).toEqual({ total: 0, photos: [], next: null });
  });

  it('drops a photo when the viewer loses its album, and counts only what they can see', async () => {
    await favour(VIEWER, 'k1');
    await favour(VIEWER, 's1'); // never shared with the viewer: an orphan row
    const seen = await page(undefined, VIEWER);
    expect(seen.photos.map((p) => p.id)).toEqual(['k1']);
    expect(seen.total).toBe(1);
    await run(`UPDATE albums SET shared_with = NULL WHERE name = 'Kanha'`);
    expect(await page(undefined, VIEWER)).toEqual({ total: 0, photos: [], next: null });
  });

  it('ignores a favourite row whose photo no longer exists', async () => {
    await favour(OWNER, 'k1');
    await favour(OWNER, 'gone');
    const res = await page();
    expect(res.photos.map((p) => p.id)).toEqual(['k1']);
    expect(res.total).toBe(1);
  });

  it('pages through more than one page with no gap and no repeat', async () => {
    const count = CAROUSEL_PAGE * 2 + 100;
    await run(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ?1)
       INSERT INTO photos (id, content_hash, source, filename, album, date_time, subjects, model_provider, model_name, last_indexed)
       SELECT 'p' || printf('%06d', i), 'h-p' || printf('%06d', i), 'local', 'a.jpg', 'Sundarbans',
         strftime('%Y-%m-%dT%H:%M:%SZ', 1577836800 + (i / 3) * 3600, 'unixepoch'), '[]', 'ollama', 'm', '2026-01-01T00:00:00.000Z'
       FROM n`,
      count
    );
    await run(
      "INSERT INTO favorites (user_email, photo_id, created_at) SELECT ?, id, '2026-01-01T00:00:00.000Z' FROM photos WHERE id LIKE 'p%'",
      OWNER
    );
    for (const id of ['n1', 'e1']) await favour(OWNER, id);
    const pages = await walk();
    expect(pages.map((p) => p.photos.length)).toEqual([CAROUSEL_PAGE, CAROUSEL_PAGE, 100 + 2]);
    const all = pages.flatMap((p) => p.photos.map((x) => x.id));
    expect(new Set(all).size).toBe(count + 2);
    expect(all.slice(0, count)).toEqual(Array.from({ length: count }, (_, i) => `p${String(i).padStart(6, '0')}`));
    expect(all.slice(count)).toEqual(['n1', 'e1']);
    expect(pages[0].total).toBe(count + 2);
  });
});
