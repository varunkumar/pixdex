import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const OTHER = 'other@example.com';
const TIGER = 'Panthera tigris';

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (path: string, body: unknown, as = OWNER) =>
  SELF.fetch(`https://example.com${path}`, {
    method: 'PUT',
    headers: { ...readHeaders(as), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const putFraming = (body: unknown, as = OWNER, name = TIGER) => send(`/species/${encodeURIComponent(name)}/cover/framing`, body, as);
const putCover = (photoId: string, as = OWNER) => send(`/species/${encodeURIComponent(TIGER)}/cover`, { photoId }, as);
type Cover = { photoId: string; framing: { x: number; y: number; zoom: number } | null };
const detail = async (as = OWNER) =>
  ((await (await SELF.fetch(`https://example.com/species/${encodeURIComponent(TIGER)}`, { headers: readHeaders(as) })).json()) as { cover: Cover }).cover;
const listed = async (as = OWNER) => {
  const body = (await (await SELF.fetch('https://example.com/species', { headers: readHeaders(as) })).json()) as { species: { scientific: string; cover: Cover }[] };
  return body.species.find((s) => s.scientific === TIGER)!.cover;
};
const rows = async () => ((await env.DB.prepare('SELECT COUNT(*) AS n FROM species_covers').first()) as { n: number }).n;

async function insert(id: string, album: string, species: unknown[], rating = 5) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, species, aesthetic_score, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', ?, ?, ?, ?, 'ollama', 'm', '2026-09-18T00:00:00.000Z')`,
    id, 'hash-' + id, id + '.jpg', album, JSON.stringify(species), rating
  );
}
const sp = (common: string, scientific: string) => [{ common, scientific, score: 0.98 }];

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM albums');
  await run('DELETE FROM species_covers');
  await run('DELETE FROM insights_cache');
  await insert('t1', 'Kanha', sp('Tiger', TIGER), 6);
  await insert('t2', 'Kanha', sp('Tiger', TIGER), 9);
  await insert('o1', 'Kanha', sp('Oriole', 'Oriolus kundoo'), 5);
  await insert('h2', 'Hidden', sp('Tiger', TIGER), 10);
  await run(`UPDATE albums SET shared_with = ? WHERE name = 'Kanha'`, JSON.stringify([VIEWER]));
  await run(`UPDATE albums SET owner_email = ?, shared_with = '[]' WHERE name = 'Hidden'`, OTHER);
});

describe('PUT /species/:name/cover/framing', () => {
  it('saves the framing and returns it in the detail and the list', async () => {
    const res = await putFraming({ photoId: 't1', x: 20, y: 70, zoom: 1.5 });
    expect(res.status).toBe(200);
    const framing = { x: 20, y: 70, zoom: 1.5 };
    expect(await detail()).toMatchObject({ photoId: 't1', framing });
    expect(await listed()).toMatchObject({ photoId: 't1', framing });
  });

  it('creates the row for a viewer who has the default cover', async () => {
    expect(await rows()).toBe(0);
    await putFraming({ photoId: 't1', x: 20, y: 70, zoom: 1.5 });
    expect(await rows()).toBe(1);
  });

  it('stores the centre at 1x as NULL', async () => {
    await putFraming({ photoId: 't1', x: 20, y: 70, zoom: 1.5 });
    await putFraming({ photoId: 't1', x: 50, y: 50, zoom: 1 });
    expect((await detail()).framing).toBeNull();
    expect(((await env.DB.prepare('SELECT framing FROM species_covers').first()) as { framing: string | null }).framing).toBeNull();
  });

  it('is cleared by a new cover', async () => {
    await putFraming({ photoId: 't1', x: 20, y: 70, zoom: 1.5 });
    await putCover('t2');
    expect(await detail()).toMatchObject({ photoId: 't2', framing: null });
  });

  it('is kept when the same cover is set again', async () => {
    await putFraming({ photoId: 't1', x: 20, y: 70, zoom: 1.5 });
    await putCover('t1');
    expect((await detail()).framing).toEqual({ x: 20, y: 70, zoom: 1.5 });
  });

  it('is per viewer', async () => {
    await putFraming({ photoId: 't1', x: 20, y: 70, zoom: 1.5 });
    expect((await detail(VIEWER)).framing).toBeNull();
  });

  it('gives 404 for a photo the viewer cannot see', async () => {
    const res = await putFraming({ photoId: 'h2', x: 20, y: 70, zoom: 1.5 }, VIEWER);
    expect(res.status).toBe(404);
    expect(await rows()).toBe(0);
  });

  it('gives 404 for a photo without this species', async () => {
    expect((await putFraming({ photoId: 'o1', x: 20, y: 70, zoom: 1.5 })).status).toBe(404);
    expect(await rows()).toBe(0);
  });

  it.each([
    { photoId: 't1', x: 20, y: 70, zoom: 3.5 },
    { photoId: 't1', x: 20, y: 70, zoom: 0.9 },
    { photoId: 't1', x: 101, y: 70, zoom: 1.5 },
    { photoId: 't1', x: 20, y: -1, zoom: 1.5 },
    { x: 20, y: 70, zoom: 1.5 },
  ])('gives 400 for a bad body %#', async (body) => {
    expect((await putFraming(body)).status).toBe(400);
    expect(await rows()).toBe(0);
  });
});
