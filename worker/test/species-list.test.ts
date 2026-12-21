import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const OTHER = 'other@example.com';

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const get = (path: string, as = OWNER) => SELF.fetch(`https://example.com${path}`, { headers: readHeaders(as) });
interface Summary { scientific: string; common: string; photoCount: number; albumCount: number; cover: { photoId: string; thumbnailUrl: string; framing: unknown } }
const list = async (query = '', as = OWNER) => (await (await get('/species' + query, as)).json()) as { species: Summary[]; total: number };
const putCover = (as: string, name: string, photoId: string) =>
  SELF.fetch(`https://example.com/species/${encodeURIComponent(name)}/cover`, {
    method: 'PUT',
    headers: { ...readHeaders(as), 'Content-Type': 'application/json' },
    body: JSON.stringify({ photoId }),
  });
const detail = (name: string, as = OWNER) => get(`/species/${encodeURIComponent(name)}`, as);

const sp = (common: string, scientific: string, score = 0.98) => [{ common, scientific, score }];

async function insert(id: string, album: string, species: unknown[], rating = 5) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, species, aesthetic_score, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', ?, ?, ?, ?, 'ollama', 'm', '2026-09-18T00:00:00.000Z')`,
    id, 'hash-' + id, id + '.jpg', album, JSON.stringify(species), rating
  );
}

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM albums');
  await run('DELETE FROM species_covers');
  await run('DELETE FROM insights_cache');
  await insert('t1', 'Kanha', sp('Tiger', 'Panthera tigris'), 6);
  await insert('t2', 'Kanha', sp('Tiger', 'Panthera tigris'), 9);
  await insert('t3', 'Ranthambore', sp('Tiger', 'Panthera tigris'), 7);
  await insert('o1', 'Kanha', sp('Indian Golden Oriole', 'Oriolus kundoo'), 5);
  await insert('l1', 'Kanha', sp('Low guess', 'Lowus guessus', 0.5));
  await insert('h1', 'Hidden', sp('Secret Owl', 'Strix occulta'), 9);
  await insert('h2', 'Hidden', sp('Tiger', 'Panthera tigris'), 10);
  await insert('s1', 'Kanha', sp('Sambar', 'Rusa unicolor'), 5);
  await insert('x1', 'Kanha', sp('Spotted/Deer', 'Axis axis / chital'), 5);
  await insert('u1', 'Kanha', sp('Zorro Ñandú', 'Rhea ñandú'), 5);
  await run(`UPDATE albums SET shared_with = ? WHERE name = 'Kanha'`, JSON.stringify([VIEWER]));
  await run(`UPDATE albums SET owner_email = ?, shared_with = '[]' WHERE name = 'Hidden'`, OTHER);
});

describe('GET /species', () => {
  it('lists species by name with counts, leaving out low-confidence ones', async () => {
    const body = await list();
    expect(body.species.map((s) => s.scientific)).toEqual(['Rhea ñandú', 'Axis axis / chital', 'Oriolus kundoo', 'Rusa unicolor', 'Panthera tigris'].sort((a, b) => {
      const names: Record<string, string> = { 'Rhea ñandú': 'Zorro Ñandú', 'Axis axis / chital': 'Spotted/Deer', 'Oriolus kundoo': 'Indian Golden Oriole', 'Rusa unicolor': 'Sambar', 'Panthera tigris': 'Tiger' };
      return names[a].localeCompare(names[b]);
    }));
    expect(body.species.find((s) => s.scientific === 'Lowus guessus')).toBeUndefined();
    expect(body.total).toBe(5);
  });

  it('sorts by count', async () => {
    const body = await list('?sort=count');
    expect(body.species[0]).toMatchObject({ scientific: 'Panthera tigris', photoCount: 3, albumCount: 2 });
  });

  it('counts exclude hidden albums', async () => {
    const body = await list();
    expect(body.species.find((s) => s.scientific === 'Strix occulta')).toBeUndefined();
    expect(body.species.find((s) => s.scientific === 'Panthera tigris')!.photoCount).toBe(3);
    expect((await list('', 'stranger@example.com')).species).toEqual([]);
  });

  it('filters with q and pages with limit and offset', async () => {
    expect((await list('?q=oriol')).species.map((s) => s.scientific)).toEqual(['Oriolus kundoo']);
    expect((await list('?q=PANTHERA')).total).toBe(1);
    const first = await list('?limit=2&offset=0');
    const second = await list('?limit=2&offset=2');
    expect(first.species.length).toBe(2);
    expect(second.species.length).toBe(2);
    expect(first.total).toBe(5);
    expect(new Set([...first.species, ...second.species].map((s) => s.scientific)).size).toBe(4);
  });

  it('uses the best photo as the cover', async () => {
    const tiger = (await list()).species.find((s) => s.scientific === 'Panthera tigris')!;
    expect(tiger.cover).toEqual({ photoId: 't2', thumbnailUrl: '/thumbnails/hash-t2', framing: null });
    expect(tiger.common).toBe('Tiger');
  });

  it('shows a photo with an override under its new species and not under the old one', async () => {
    await run(`UPDATE photos SET user_species = ? WHERE id = 'o1'`, JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]));
    await run('DELETE FROM insights_cache');
    const body = await list();
    expect(body.species.find((s) => s.scientific === 'Oriolus kundoo')).toBeUndefined();
    expect(body.species.find((s) => s.scientific === 'Panthera tigris')!.photoCount).toBe(4);
  });

  it('keeps a viewer cover per viewer', async () => {
    expect((await putCover(OWNER, 'Panthera tigris', 't1')).status).toBe(200);
    expect((await list()).species.find((s) => s.scientific === 'Panthera tigris')!.cover.photoId).toBe('t1');
    expect((await list('', VIEWER)).species.find((s) => s.scientific === 'Panthera tigris')!.cover.photoId).toBe('t2');
  });

  it('falls back when the cover photo loses the species', async () => {
    await putCover(OWNER, 'Panthera tigris', 't1');
    await run(`UPDATE photos SET user_species = '[]' WHERE id = 't1'`);
    const tiger = (await list()).species.find((s) => s.scientific === 'Panthera tigris')!;
    expect(tiger.cover.photoId).not.toBe('t1');
  });

  it('reads the species index, not the whole photos table', async () => {
    const { results } = await env.DB.prepare(
      `EXPLAIN QUERY PLAN SELECT sp.scientific, COUNT(*) FROM species_photos sp JOIN photos p ON p.id = sp.photo_id
       WHERE sp.score >= 0.9 AND p.content_hash > '' GROUP BY sp.scientific`
    ).all();
    const plan = results.map((r) => String(r.detail)).join('\n');
    expect(plan).toContain('species_photos');
    expect(plan).not.toMatch(/SCAN p\b/);
  });
});

describe('GET /species/:name', () => {
  it('returns the summary and canEdit for an owner', async () => {
    const body = (await (await detail('Panthera tigris')).json()) as Summary & { canEdit: boolean };
    expect(body).toMatchObject({ scientific: 'Panthera tigris', common: 'Tiger', photoCount: 3, albumCount: 2, canEdit: true });
    expect(body.cover.photoId).toBe('t2');
  });

  it('gives canEdit false to a viewer and 404 for a species the viewer cannot see', async () => {
    const body = (await (await detail('Oriolus kundoo', VIEWER)).json()) as { canEdit: boolean };
    expect(body.canEdit).toBe(false);
    expect((await detail('Strix occulta')).status).toBe(404);
    expect((await detail('Nothing here')).status).toBe(404);
    expect((await detail('Lowus guessus')).status).toBe(404);
  });

  it('round-trips names with a slash, a space and non-ASCII letters', async () => {
    expect(((await (await detail('Axis axis / chital')).json()) as Summary).scientific).toBe('Axis axis / chital');
    expect(((await (await detail('Rhea ñandú')).json()) as Summary).common).toBe('Zorro Ñandú');
  });
});

describe('PUT /species/:name/cover', () => {
  it('needs a visible photo that has the species', async () => {
    expect((await putCover(OWNER, 'Panthera tigris', 'h2')).status).toBe(404);
    expect((await putCover(OWNER, 'Panthera tigris', 'o1')).status).toBe(404);
    expect((await putCover(OWNER, 'Panthera tigris', 'nope')).status).toBe(404);
    expect((await putCover(OWNER, 'Panthera tigris', 't3')).status).toBe(200);
    expect(((await (await detail('Panthera tigris')).json()) as Summary).cover.photoId).toBe('t3');
  });

  it('rejects a body without a photo id', async () => {
    const res = await SELF.fetch('https://example.com/species/Panthera%20tigris/cover', {
      method: 'PUT',
      headers: { ...readHeaders(OWNER), 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(400);
  });
});
