import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { effectiveSpecies, speciesFilterSql } from '../src/db/species';
import { readHeaders } from './helpers';

const read = readHeaders();
const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const oriole = { common: 'Indian Golden Oriole', scientific: 'Oriolus kundoo', score: 0.98 };
const myna = { common: 'Jungle Myna', scientific: 'Acridotheres fuscus', score: 0.97 };
const tiger = { common: 'Tiger', scientific: 'Panthera tigris', score: 0.99 };

async function insert(id: string, species: unknown[], album = 'A') {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, species, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', ?, ?, ?, 'ollama', 'm', '2026-09-18T00:00:00.000Z')`,
    id, 'h-' + id, id + '.jpg', album, JSON.stringify(species)
  );
}
const rows = async (id: string) =>
  (await env.DB.prepare('SELECT scientific, common, score FROM species_photos WHERE photo_id = ? ORDER BY scientific').bind(id).all()).results;

describe('species_photos', () => {
  beforeEach(async () => {
    await run('DELETE FROM photos');
  });

  it('fills the table when a photo is inserted', async () => {
    await insert('p1', [oriole, myna]);
    expect(await rows('p1')).toEqual([
      { scientific: 'Acridotheres fuscus', common: 'Jungle Myna', score: 0.97 },
      { scientific: 'Oriolus kundoo', common: 'Indian Golden Oriole', score: 0.98 },
    ]);
  });

  it('follows an update of species', async () => {
    await insert('p1', [oriole]);
    await run('UPDATE photos SET species = ? WHERE id = ?', JSON.stringify([tiger]), 'p1');
    expect((await rows('p1')).map((r) => r.scientific)).toEqual(['Panthera tigris']);
  });

  it('lets the override replace the model species with score 1', async () => {
    await insert('p1', [oriole]);
    await run('UPDATE photos SET user_species = ? WHERE id = ?', JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]), 'p1');
    expect(await rows('p1')).toEqual([{ scientific: 'Panthera tigris', common: 'Tiger', score: 1 }]);
  });

  it('removes the photo when the override is an empty list', async () => {
    await insert('p1', [oriole]);
    await run("UPDATE photos SET user_species = '[]' WHERE id = ?", 'p1');
    expect(await rows('p1')).toEqual([]);
  });

  it('restores the model species when the override is cleared', async () => {
    await insert('p1', [oriole]);
    await run("UPDATE photos SET user_species = '[]' WHERE id = ?", 'p1');
    await run('UPDATE photos SET user_species = NULL WHERE id = ?', 'p1');
    expect((await rows('p1')).map((r) => r.scientific)).toEqual(['Oriolus kundoo']);
  });

  it('removes the rows when the photo is deleted', async () => {
    await insert('p1', [oriole]);
    await run('DELETE FROM photos WHERE id = ?', 'p1');
    expect(await rows('p1')).toEqual([]);
  });

  it('survives a re-index that sends new species', async () => {
    await insert('p1', [oriole]);
    await run("UPDATE photos SET user_species = ? WHERE id = ?", JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]), 'p1');
    const res = await SELF.fetch('https://example.com/ingest/species', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'bioclip-2', photos: [{ contentHash: 'h-p1', species: [myna] }] }),
    });
    expect(res.status).toBe(200);
    expect(await rows('p1')).toEqual([{ scientific: 'Panthera tigris', common: 'Tiger', score: 1 }]);
  });

  it('indexes the override words for search and not the model words', async () => {
    await insert('p1', [oriole]);
    await run("UPDATE photos SET user_species = ?, search_text = 'x' WHERE id = ?", JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]), 'p1');
    const res = await SELF.fetch('https://example.com/ingest/species', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'bioclip-2', photos: [{ contentHash: 'h-p1', species: [oriole] }] }),
    });
    expect(res.status).toBe(200);
    const find = async (q: string) =>
      ((await (await SELF.fetch(`https://example.com/search?q=${encodeURIComponent(q)}`, { headers: read })).json()) as { results: { id: string }[] }).results.map((r) => r.id);
    expect(await find('Panthera tigris')).toContain('p1');
    expect(await find('Oriolus kundoo')).not.toContain('p1');
  });

  it('keeps the override on a photo re-index and ignores a userSpecies in the body', async () => {
    const id = '123e4567-e89b-12d3-a456-426614174000';
    await insert(id, [oriole]);
    await run('UPDATE photos SET user_species = ? WHERE id = ?', JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]), id);
    const res = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id, contentHash: 'h-' + id, source: 'local', path: '/x/p1.jpg', filename: 'p1.jpg', width: 10, height: 10, format: 'jpeg',
        fileSize: 1, subjects: ['bird'], colors: [], patterns: [], tags: [], album: 'A', description: 'A bird.',
        suggestedCaption: '', suggestedHashtags: [], modelProvider: 'ollama', modelName: 'm', ownerEmail: 'owner@example.com',
        species: [myna], userSpecies: '[]',
      }),
    });
    expect(res.status).toBeLessThan(300);
    const row = await env.DB.prepare('SELECT user_species, species FROM photos WHERE id = ?').bind(id).first<{ user_species: string; species: string }>();
    expect(JSON.parse(row!.user_species)).toEqual([{ common: 'Tiger', scientific: 'Panthera tigris' }]);
    expect(JSON.parse(row!.species)).toEqual([myna]);
    expect(await rows(id)).toEqual([{ scientific: 'Panthera tigris', common: 'Tiger', score: 1 }]);
  });

  it('serializes the effective species and the override', async () => {
    await insert('p1', [oriole]);
    await run("UPDATE photos SET user_species = ? WHERE id = ?", JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]), 'p1');
    const res = await SELF.fetch('https://example.com/search?species=' + encodeURIComponent('Panthera tigris'), { headers: read });
    const body = (await res.json()) as { results: { id: string; species: unknown[]; overrides: { species: unknown } }[] };
    expect(body.results.map((r) => r.id)).toEqual(['p1']);
    expect(body.results[0].species).toEqual([{ common: 'Tiger', scientific: 'Panthera tigris', score: 1 }]);
    expect(body.results[0].overrides.species).toEqual([{ common: 'Tiger', scientific: 'Panthera tigris' }]);
  });

  it('finds photos by scientific name through the new filter and leaves removed photos out', async () => {
    await insert('p1', [oriole]);
    await insert('p2', [oriole]);
    await run("UPDATE photos SET user_species = '[]' WHERE id = ?", 'p2');
    const f = speciesFilterSql('Oriolus kundoo');
    const { results } = await env.DB.prepare(`SELECT id FROM photos WHERE 1=1${f.sql}`).bind(...f.params).all();
    expect(results.map((r) => r.id)).toEqual(['p1']);
  });

  it('leaves out low-score matches, like the species list count', async () => {
    await insert('p1', [oriole]);
    await insert('p2', [{ ...oriole, score: 0.5 }]);
    const f = speciesFilterSql('Oriolus kundoo');
    const { results } = await env.DB.prepare(`SELECT id FROM photos WHERE 1=1${f.sql}`).bind(...f.params).all();
    expect(results.map((r) => r.id)).toEqual(['p1']);
  });

  it('uses the species index for the filter, not a scan of photos', async () => {
    const f = speciesFilterSql('Oriolus kundoo');
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN SELECT id FROM photos WHERE 1=1${f.sql}`).bind(...f.params).all();
    const plan = results.map((r) => String(r.detail)).join('\n');
    expect(plan).toContain('idx_species_photos');
  });
});

describe('effectiveSpecies', () => {
  it('prefers the override and gives it score 1', () => {
    expect(effectiveSpecies({ species: JSON.stringify([oriole]), user_species: JSON.stringify([{ common: 'Tiger', scientific: 'Panthera tigris' }]) })).toEqual([
      { common: 'Tiger', scientific: 'Panthera tigris', score: 1 },
    ]);
  });
  it('treats an empty override as none and a missing one as the model list', () => {
    expect(effectiveSpecies({ species: JSON.stringify([oriole]), user_species: '[]' })).toEqual([]);
    expect(effectiveSpecies({ species: JSON.stringify([oriole]), user_species: null })).toEqual([oriole]);
  });
  it('survives malformed JSON', () => {
    expect(effectiveSpecies({ species: 'nope', user_species: null })).toEqual([]);
  });
});
