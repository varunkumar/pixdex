import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const STRANGER = 'stranger@example.com';
const OTHER = 'other@example.com';
const oriole = [{ common: 'Indian Golden Oriole', scientific: 'Oriolus kundoo', score: 0.98 }];
const TIGER = { common: 'Tiger', scientific: 'Panthera tigris' };

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (method: 'PUT' | 'DELETE', as: string, body: unknown) =>
  SELF.fetch('https://example.com/photos/species', {
    method,
    headers: { ...readHeaders(as), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const get = (path: string, as = OWNER) => SELF.fetch(`https://example.com${path}`, { headers: readHeaders(as) });
const ids = async (q: string, as = OWNER) =>
  ((await (await get(`/search?${q}`, as)).json()) as { results: { id: string }[] }).results.map((r) => r.id).sort();
const userSpecies = async (id: string) =>
  (await env.DB.prepare('SELECT user_species FROM photos WHERE id = ?').bind(id).first<{ user_species: string | null }>())!.user_species;

async function insert(id: string, album: string) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, species, subjects, search_text, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', ?, ?, ?, '["bird"]', 'bird Indian Golden Oriole Oriolus kundoo', 'ollama', 'm', '2026-09-18T00:00:00.000Z')`,
    id, 'hash-' + id, id + '.jpg', album, JSON.stringify(oriole)
  );
}

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM albums');
  await insert('p1', 'Mine');
  await insert('p2', 'Mine');
  await insert('p3', 'Theirs');
  await insert('p4', 'Secret');
  await run(`UPDATE albums SET shared_with = ? WHERE name = 'Mine'`, JSON.stringify([VIEWER]));
  await run(`UPDATE albums SET owner_email = ?, shared_with = ? WHERE name = 'Theirs'`, OTHER, JSON.stringify([OWNER]));
  await run(`UPDATE albums SET owner_email = ?, shared_with = '[]' WHERE name = 'Secret'`, OTHER);
});

describe('PUT /photos/species', () => {
  it('owner sets a list of species, one entry for each, and [] means "not an animal"', async () => {
    const lion = { common: 'Lion', scientific: 'Panthera leo' };
    expect((await send('PUT', OWNER, { photoIds: ['p1'], species: [TIGER, lion, TIGER] })).status).toBe(200);
    expect(JSON.parse((await userSpecies('p1'))!)).toEqual([TIGER, lion]);
    expect((await send('PUT', OWNER, { photoIds: ['p1'], species: [] })).status).toBe(200);
    expect(await userSpecies('p1')).toBe('[]');
  });

  it('with `replace`, changes or removes that one species and keeps the other shown ones', async () => {
    const lion = { common: 'Lion', scientific: 'Panthera leo' };
    const unsure = { common: 'Cat', scientific: 'Felis catus', score: 0.6 };
    await run('UPDATE photos SET species = ? WHERE id = ?', JSON.stringify([...oriole, unsure]), 'p1');
    await send('PUT', OWNER, { photoIds: ['p1', 'p2'], species: TIGER, replace: 'Oriolus kundoo' });
    expect(JSON.parse((await userSpecies('p1'))!)).toEqual([TIGER]);
    await send('PUT', OWNER, { photoIds: ['p1'], species: [TIGER, lion] });
    await send('PUT', OWNER, { photoIds: ['p1'], species: null, replace: TIGER.scientific });
    expect(JSON.parse((await userSpecies('p1'))!)).toEqual([lion]);
  });

  it('the photo shows only species with a score of 0.9 or more', async () => {
    const low = { common: 'Lion', scientific: 'Panthera leo', score: 0.77 };
    await run('UPDATE photos SET species = ? WHERE id = ?', JSON.stringify([...oriole, low]), 'p1');
    expect(((await (await get('/photos/p1')).json()) as { species: unknown[] }).species).toEqual(oriole);
  });

  it('owner sets a species', async () => {
    const res = await send('PUT', OWNER, { photoIds: ['p1', 'p2'], species: TIGER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: 2 });
    expect(JSON.parse((await userSpecies('p1'))!)).toEqual([TIGER]);
  });

  it('owner sets "not an animal" with null', async () => {
    expect((await send('PUT', OWNER, { photoIds: ['p1'], species: null })).status).toBe(200);
    expect(await userSpecies('p1')).toBe('[]');
    expect(await ids('species=' + encodeURIComponent('Oriolus kundoo'))).toEqual(['p2', 'p3']);
  });

  it('search finds the new name and not the old one', async () => {
    await send('PUT', OWNER, { photoIds: ['p1'], species: TIGER });
    expect(await ids('q=Panthera')).toEqual(['p1']);
    expect(await ids('q=Oriolus')).toEqual(['p2', 'p3']);
  });

  it('indexes the override words even when the subjects are overridden', async () => {
    await run(`UPDATE photos SET user_subjects = '["bird"]' WHERE id = 'p1'`);
    await send('PUT', OWNER, { photoIds: ['p1'], species: TIGER });
    expect(await ids('q=Panthera')).toEqual(['p1']);
  });

  it('viewer gets 403 and nothing changes', async () => {
    expect((await send('PUT', VIEWER, { photoIds: ['p1'], species: TIGER })).status).toBe(403);
    expect(await userSpecies('p1')).toBeNull();
  });

  it('a hidden photo gives 404', async () => {
    expect((await send('PUT', OWNER, { photoIds: ['p1', 'p4'], species: TIGER })).status).toBe(404);
    expect((await send('PUT', STRANGER, { photoIds: ['p1'], species: TIGER })).status).toBe(404);
    expect((await send('PUT', OWNER, { photoIds: ['nope'], species: TIGER })).status).toBe(404);
    expect(await userSpecies('p1')).toBeNull();
  });

  it('one foreign photo changes nothing (403)', async () => {
    expect((await send('PUT', OWNER, { photoIds: ['p1', 'p3'], species: TIGER })).status).toBe(403);
    expect(await userSpecies('p1')).toBeNull();
    expect(await userSpecies('p3')).toBeNull();
  });

  it('rejects bad bodies with 400', async () => {
    const ok = Array.from({ length: 200 }, (_, i) => 'x' + i);
    const many = Array.from({ length: 201 }, (_, i) => 'x' + i);
    expect((await send('PUT', OWNER, { photoIds: many, species: TIGER })).status).toBe(400);
    expect((await send('PUT', OWNER, { photoIds: [], species: TIGER })).status).toBe(400);
    expect((await send('PUT', OWNER, { photoIds: ['p1'], species: { common: '', scientific: 'x' } })).status).toBe(400);
    expect((await send('PUT', OWNER, { photoIds: ['p1'], species: { common: 'x', scientific: 'y'.repeat(201) } })).status).toBe(400);
    expect((await send('PUT', OWNER, { photoIds: ok.slice(0, 1) })).status).toBe(400);
  });

  it('a duplicate id counts once', async () => {
    const res = await send('PUT', OWNER, { photoIds: ['p1', 'p1'], species: TIGER });
    expect(await res.json()).toEqual({ updated: 1 });
  });
});

describe('DELETE /photos/species', () => {
  it('reset restores the model species', async () => {
    await send('PUT', OWNER, { photoIds: ['p1'], species: null });
    const res = await send('DELETE', OWNER, { photoIds: ['p1'] });
    expect(res.status).toBe(200);
    expect(await userSpecies('p1')).toBeNull();
    expect(await ids('species=' + encodeURIComponent('Oriolus kundoo'))).toEqual(['p1', 'p2', 'p3']);
    expect(await ids('q=Oriolus')).toEqual(['p1', 'p2', 'p3']);
  });

  it('viewer gets 403, hidden gets 404', async () => {
    expect((await send('DELETE', VIEWER, { photoIds: ['p1'] })).status).toBe(403);
    expect((await send('DELETE', OWNER, { photoIds: ['p4'] })).status).toBe(404);
  });
});

describe('GET /species/suggest', () => {
  it('matches common and scientific names by prefix or substring, visible photos only', async () => {
    await run(`UPDATE photos SET species = ? WHERE id = 'p4'`, JSON.stringify([{ common: 'Secret Owl', scientific: 'Strix occulta', score: 0.99 }]));
    await run(`UPDATE photos SET species = ? WHERE id = 'p3'`, JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris', score: 0.99 }]));
    const body = async (q: string, as = OWNER) =>
      ((await (await get('/species/suggest?q=' + encodeURIComponent(q), as)).json()) as { species: { common: string; scientific: string }[] }).species;
    expect((await body('orio')).map((s) => s.scientific)).toEqual(['Oriolus kundoo']);
    expect((await body('golden')).map((s) => s.scientific)).toEqual(['Oriolus kundoo']);
    expect((await body('panth')).map((s) => s.scientific)).toEqual(['Panthera tigris']);
    expect(await body('secret')).toEqual([]);
    expect(await body('strix')).toEqual([]);
    expect(await body('orio', STRANGER)).toEqual([]);
  });

  it('needs 1 to 80 characters and returns at most 10', async () => {
    expect((await get('/species/suggest?q=')).status).toBe(400);
    expect((await get('/species/suggest?q=' + 'x'.repeat(81))).status).toBe(400);
    for (let i = 0; i < 12; i++) {
      await run(`INSERT OR IGNORE INTO species_photos (photo_id, scientific, common, score) VALUES ('p1', ?, ?, 0.99)`, `Genus sp${i}`, `Bird ${i}`);
    }
    const body = (await (await get('/species/suggest?q=genus')).json()) as { species: unknown[] };
    expect(body.species.length).toBe(10);
  });
});

describe('DELETE /species/:name', () => {
  const remove = (name: string, as = OWNER) =>
    SELF.fetch(`https://example.com/species/${encodeURIComponent(name)}`, {
      method: 'DELETE',
      headers: { ...readHeaders(as), 'Content-Type': 'application/json' },
      body: '{}',
    });

  it('marks the photos of the owner "not an animal" and keeps the photos of other owners', async () => {
    const res = await remove('Oriolus kundoo');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: 2, remaining: false });
    expect(await userSpecies('p1')).toBe('[]');
    expect(await userSpecies('p2')).toBe('[]');
    expect(await userSpecies('p3')).toBeNull();
    expect(await ids('species=' + encodeURIComponent('Oriolus kundoo'))).toEqual(['p3']);
  });

  it('keeps the other species of a photo', async () => {
    await run('UPDATE photos SET species = ? WHERE id = ?', JSON.stringify([...oriole, { common: 'Tiger', scientific: 'Panthera tigris', score: 0.99 }]), 'p1');
    await remove('Oriolus kundoo');
    expect(JSON.parse((await userSpecies('p1'))!)).toEqual([TIGER]);
  });

  it('gives 403 to a viewer who owns no album with the species', async () => {
    expect((await remove('Oriolus kundoo', VIEWER)).status).toBe(403);
    expect(await userSpecies('p1')).toBeNull();
  });

  it('gives 404 to a viewer who sees no photo with the species', async () => {
    expect((await remove('Oriolus kundoo', STRANGER)).status).toBe(404);
  });
});
