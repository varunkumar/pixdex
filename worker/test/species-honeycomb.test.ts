import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const OTHER = 'other@example.com';
const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
interface Round { photo: { id: string; album: string; source: string; thumbnailUrl: string; rating: number | null }; answer: string; choices: string[] }
const rounds = async (query = '', as = OWNER) => {
  const res = await SELF.fetch('https://example.com/species/honeycomb' + query, { headers: readHeaders(as) });
  expect(res.status).toBe(200);
  return ((await res.json()) as { rounds: Round[] }).rounds;
};

const SPECIES = ['Tiger|Panthera tigris', 'Leopard|Panthera pardus', 'Sambar|Rusa unicolor', 'Chital|Axis axis', 'Jackal|Canis aureus', 'Oriole|Oriolus kundoo', 'Myna|Acridotheres fuscus', 'Barbet|Psilopogon haemacephalus', 'Kingfisher|Alcedo atthis', 'Hornbill|Anthracoceros albirostris', 'Gaur|Bos gaurus', 'Dhole|Cuon alpinus'];
async function insert(id: string, album: string, species: unknown[]) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, species, aesthetic_score, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', ?, ?, ?, 6, 'ollama', 'm', '2026-09-18T00:00:00.000Z')`,
    id, 'hash-' + id, id + '.jpg', album, JSON.stringify(species)
  );
}
const one = (name: string, score = 0.99) => {
  const [common, scientific] = name.split('|');
  return [{ common, scientific, score }];
};

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM albums');
  for (let i = 0; i < SPECIES.length; i++) for (let k = 0; k < 4; k++) await insert(`s${i}-${k}`, `Album ${(i + k) % 5}`, one(SPECIES[i]));
});

describe('GET /species/honeycomb (random)', () => {
  it('returns up to 10 rounds of unique species whose choices hold the answer and four names', async () => {
    const r = await rounds();
    expect(r.length).toBeGreaterThan(3);
    expect(r.length).toBeLessThanOrEqual(10);
    expect(new Set(r.map((x) => x.answer)).size).toBe(r.length);
    for (const round of r) {
      expect(round.choices.length).toBe(4);
      expect(new Set(round.choices).size).toBe(4);
      expect(round.choices).toContain(round.answer);
      expect(round.photo.thumbnailUrl).toBe('/thumbnails/hash-' + round.photo.id);
    }
  });

  it('honors visibility', async () => {
    await run(`UPDATE albums SET owner_email = ?, shared_with = '[]'`, OTHER);
    expect(await rounds()).toEqual([]);
    expect((await rounds('', OTHER)).length).toBeGreaterThan(3);
  });

  it('leaves out low-confidence photos and photos with two species', async () => {
    await run('DELETE FROM photos');
    await insert('lo', 'A', one(SPECIES[0], 0.9));
    await insert('two', 'A', [...one(SPECIES[1]), ...one(SPECIES[2])]);
    for (let i = 3; i < 8; i++) await insert('ok' + i, 'A', one(SPECIES[i]));
    for (let n = 0; n < 5; n++) {
      const answers = (await rounds()).map((x) => x.answer);
      expect(answers).not.toContain('Tiger');
      expect(answers).not.toContain('Leopard');
      expect(answers).not.toContain('Sambar');
    }
  });

  it('never shows a photo that the owner marked "Not an animal"', async () => {
    await run(`UPDATE photos SET user_species = '[]' WHERE id LIKE 's0-%'`);
    for (let n = 0; n < 5; n++) expect((await rounds()).map((x) => x.answer)).not.toContain('Tiger');
  });

  it('shows an override species with its own name', async () => {
    await run('DELETE FROM photos');
    for (let i = 0; i < 6; i++) await insert('m' + i, 'A', one(SPECIES[i], 0.5));
    await run(`UPDATE photos SET user_species = ? WHERE id = 'm0'`, JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]));
    const answers = new Set<string>();
    for (let n = 0; n < 12; n++) for (const r of await rounds()) answers.add(r.answer);
    expect([...answers]).toEqual(['Tiger']);
  });

  it('gives an empty list for an empty library and for fewer than four species', async () => {
    await run('DELETE FROM photos');
    expect(await rounds()).toEqual([]);
    await insert('a', 'A', one(SPECIES[0]));
    await insert('b', 'A', one(SPECIES[1]));
    expect(await rounds()).toEqual([]);
  });
});

describe('GET /species/honeycomb?species= (guess the album)', () => {
  it('asks for the album, with the answer among four album names', async () => {
    const r = await rounds('?species=' + encodeURIComponent('Panthera tigris'));
    expect(r.length).toBeGreaterThan(0);
    for (const round of r) {
      expect(round.answer).toBe(round.photo.album);
      expect(round.choices).toContain(round.answer);
      expect(round.choices.length).toBe(4);
      expect(new Set(round.choices).size).toBe(4);
      expect(round.photo.id.startsWith('s0-')).toBe(true);
    }
    expect(new Set(r.map((x) => x.photo.id)).size).toBe(r.length);
  });

  it('pads the choices with other visible albums when the species has one album', async () => {
    await run(`UPDATE photos SET album = 'Only' WHERE id LIKE 's0-%'`);
    const r = await rounds('?species=' + encodeURIComponent('Panthera tigris'));
    expect(r.length).toBeGreaterThan(0);
    for (const round of r) {
      expect(round.answer).toBe('Only');
      expect(round.choices.length).toBe(4);
    }
  });

  it('returns no rounds for a species the viewer cannot see, and honors removed photos', async () => {
    expect(await rounds('?species=' + encodeURIComponent('Nothing here'))).toEqual([]);
    await run(`UPDATE albums SET owner_email = ?, shared_with = '[]'`, OTHER);
    expect(await rounds('?species=' + encodeURIComponent('Panthera tigris'))).toEqual([]);
    await run(`UPDATE albums SET owner_email = ?`, OWNER);
    await run(`UPDATE photos SET user_species = '[]' WHERE id LIKE 's0-%'`);
    expect(await rounds('?species=' + encodeURIComponent('Panthera tigris'))).toEqual([]);
  });
});

it('GET /wildlife is gone', async () => {
  const res = await SELF.fetch('https://example.com/wildlife', { headers: readHeaders() });
  expect(res.status).toBe(404);
});
