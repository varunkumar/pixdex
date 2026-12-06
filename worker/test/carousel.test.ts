import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { scopeFor } from '../src/db/visibility';
import app from '../src/index';
import { CAROUSEL_PAGE, carouselSql } from '../src/routes/carousel';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const OTHER = 'other@example.com';

interface Page {
  total: number;
  photos: { id: string; hash: string }[];
  next: string | null;
}

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const get = (name: string, after?: string, as: string = OWNER) =>
  app.request(
    `/albums/carousel?name=${encodeURIComponent(name)}${after === undefined ? '' : `&after=${encodeURIComponent(after)}`}`,
    { headers: readHeaders(as) },
    env
  );
const page = async (after?: string, name = 'Kanha', as = OWNER) => {
  const res = await get(name, after, as);
  expect(res.status).toBe(200);
  return res.json<Page>();
};
/** All pages, one after another. */
const walk = async () => {
  const pages: Page[] = [];
  let after: string | undefined;
  do {
    const next = await page(after);
    pages.push(next);
    after = next.next ?? undefined;
  } while (after !== undefined && pages.length < 20);
  return pages;
};

/** `count` photos in one statement. `date` is an SQL expression of the photo number `i`. */
const fill = (count: number, prefix: string, date: string, album = 'Kanha') =>
  run(
    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ?1)
     INSERT INTO photos (id, content_hash, source, filename, album, date_time, subjects, model_provider, model_name,
       last_indexed)
     SELECT ?2 || printf('%06d', i), 'h-' || ?2 || printf('%06d', i), 'local', 'a.jpg', ?3, ${date},
       '[]', 'ollama', 'm', '2026-01-01T00:00:00.000Z'
     FROM n`,
    count, prefix, album
  );
/** Three photos share each date, so a page can end between two photos of one date. */
const SHARED_DATES = "strftime('%Y-%m-%dT%H:%M:%SZ', 1577836800 + (i / 3) * 3600, 'unixepoch')";
const ids = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${String(i).padStart(6, '0')}`);
const share = async (album: string, owner = OWNER, viewers: string[] = []) =>
  run('UPDATE albums SET owner_email = ?, shared_with = ? WHERE name = ?', owner, JSON.stringify(viewers), album);

beforeEach(async () => {
  for (const t of ['photos', 'albums']) await run(`DELETE FROM ${t}`);
});

describe('GET /albums/carousel', () => {
  it('lists the dated photos oldest first, then the undated ones', async () => {
    await fill(2, 'e', "''");
    await fill(2, 'n', 'NULL');
    await fill(1, 'late', "'2024-05-02T00:00:00Z'");
    await fill(1, 'old', "'2020-05-02T00:00:00Z'");
    await share('Kanha');
    const data = await page();
    expect(data.total).toBe(6);
    expect(data.photos.map((p) => p.id)).toEqual(['old000000', 'late000000', 'n000000', 'n000001', 'e000000', 'e000001']);
    expect(data.photos[0]).toEqual({ id: 'old000000', hash: 'h-old000000' });
    expect(data.next).toBeNull();
  });

  it.each([
    { name: 'shared dates and undated photos', dated: 700, undated: 500 },
    { name: 'a page that ends at the last dated photo', dated: 500, undated: 3 },
    { name: 'exactly one page', dated: 500, undated: 0 },
    { name: 'undated photos that end at a page edge', dated: 200, undated: 800 },
    { name: 'no date at all', dated: 0, undated: 501 },
  ])('walks every photo once: $name', async ({ dated, undated }) => {
    if (dated) await fill(dated, 'd', SHARED_DATES);
    if (undated) await fill(undated, 'u', 'NULL');
    await share('Kanha');
    const pages = await walk();
    expect(pages.flatMap((p) => p.photos.map((x) => x.id))).toEqual([...ids('d', dated), ...ids('u', undated)]);
    for (const p of pages) expect(p.photos.length).toBeLessThanOrEqual(CAROUSEL_PAGE);
    expect(pages[pages.length - 1].next).toBeNull();
  });

  it('gives the owner and a shared viewer the photos, and 404 to others', async () => {
    await fill(2, 'p', SHARED_DATES);
    await share('Kanha', OWNER, [VIEWER]);
    expect((await page(undefined, 'Kanha', VIEWER)).photos).toHaveLength(2);
    expect((await get('Kanha', undefined, OTHER)).status).toBe(404);
    expect((await get('Nowhere')).status).toBe(404);
    expect((await get(' Kanha ')).status).toBe(404);
  });

  it('never gives a photo of another album, also with a cursor', async () => {
    await fill(2, 'p', SHARED_DATES);
    await fill(2, 'q', SHARED_DATES, 'Private');
    await share('Kanha');
    await share('Private', OTHER);
    expect((await page('0|2000-01-01T00:00:00Z|a')).photos.map((p) => p.id)).toEqual(ids('p', 2));
    expect((await get('Private', '0|2000-01-01T00:00:00Z|a')).status).toBe(404);
  });

  it('asks for a name and a good cursor', async () => {
    await fill(1, 'p', SHARED_DATES);
    await share('Kanha');
    expect((await get('')).status).toBe(400);
    for (const bad of ['', 'x', '0||a', '0|2020|', '1|2020|a', '3||a']) expect((await get('Kanha', bad)).status).toBe(400);
  });

  it('reads one page of rows, not the album', async () => {
    await fill(15_000, 'd', SHARED_DATES);
    await fill(1_000, 'u', 'NULL');
    await share('Kanha');
    const scope = scopeFor({ email: OWNER } as never, 'ph.album');
    const result = await env.DB.prepare(carouselSql(0, scope.sql))
      .bind('Kanha', '2020-03-01T00:00:00Z', 'd', ...scope.params, CAROUSEL_PAGE + 1, CAROUSEL_PAGE, CAROUSEL_PAGE, CAROUSEL_PAGE)
      .all();
    console.log(`carousel page: ${result.meta.rows_read} rows read`);
    expect(result.meta.rows_read).toBeLessThan(1_600);
  }, 60_000);
});
