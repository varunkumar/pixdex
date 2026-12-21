import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const FAV = encodeURIComponent('@favourites');

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (method: string, path: string, as: string) =>
  SELF.fetch(`https://example.com${path}`, { method, headers: readHeaders(as) });
const contents = (as: string) => SELF.fetch(`https://example.com/albums/contents?name=${FAV}`, { headers: readHeaders(as) });

async function insertPhoto(id: string, album: string, species = '[]') {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed, species)
     VALUES (?, ?, 'local', 'a.jpg', ?, '2026-03-05T10:00:00', 'ollama', 'm', '2026-01-01T00:00:00.000Z', ?)`,
    id,
    `hash-${id}-0123456789`,
    album,
    species
  );
}

async function insertFace(id: string, photoId: string, person: string | null, known: string | null = null) {
  await run(
    `INSERT INTO faces (id, photo_id, bbox_x, bbox_y, bbox_w, bbox_h, det_score, embedding, embedding_model, crop_key, person_id, assign_status, known_id, known_score, created_at)
     VALUES (?, ?, 0, 0, 1, 1, 0.9, x'00', 'm', NULL, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z')`,
    id,
    photoId,
    person,
    person ? 'confirmed' : 'unassigned',
    known,
    known ? 0.9 : null
  );
}

const sp = (common: string, scientific: string, score: number) => ({ common, scientific, score });

beforeEach(async () => {
  await run('DELETE FROM favorites');
  await run('DELETE FROM person_labels');
  await run('DELETE FROM faces');
  await run('DELETE FROM persons');
  await run('DELETE FROM photos');
  await run('DELETE FROM known_people');
  await insertPhoto('k1', 'Kanha', JSON.stringify([sp('Tiger', 'Panthera tigris', 0.92)]));
  await insertPhoto('k2', 'Kanha', JSON.stringify([sp('Chital', 'Axis axis', 0.91)]));
  await insertPhoto('s1', 'Sundarbans', JSON.stringify([sp('Tiger', 'Panthera tigris', 0.9)]));
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
  await run(`INSERT INTO persons (id, name, owner_email, created_at) VALUES ('p1', 'Mina', 'owner@example.com', 'x')`);
  await run(`INSERT INTO known_people (id, name, aliases, created_at) VALUES ('Q1', 'Alpha', '[]', 'x')`);
  await insertFace('f1', 'k1', 'p1', 'Q1');
  await insertFace('f2', 's1', 'p1');
  await insertFace('f3', 'k2', 'p1');
});

describe('GET /albums/contents?name=@favourites', () => {
  it('counts only the favourite photos, across albums', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    await send('PUT', '/favorites/s1', OWNER);
    const body = await (await contents(OWNER)).json<any>();
    expect(body.people.map((p: any) => [p.id, p.photoCount])).toEqual([['p1', 2]]);
    expect(body.known.map((k: any) => [k.id, k.photoCount])).toEqual([['Q1', 1]]);
    expect(body.species.map((s: any) => [s.scientific, s.photoCount])).toEqual([['Panthera tigris', 2]]);
    expect(body.people[0].cover.id).toBeTruthy();
  });

  it('gives empty lists and status 200 for a user with no favourites', async () => {
    const res = await contents(OWNER);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ people: [], known: [], species: [], hasGps: false });
  });

  it('leaves out a favourite of an album the viewer cannot see, and a person name stays private', async () => {
    await send('PUT', '/favorites/k1', VIEWER);
    await run(`UPDATE albums SET shared_with = NULL WHERE name = 'Kanha'`);
    const body = await (await contents(VIEWER)).json<any>();
    expect(body).toEqual({ people: [], known: [], species: [], hasGps: false });
    await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'Kanha'`);
    const back = await (await contents(VIEWER)).json<any>();
    // The viewer does not own person p1, so the owner's private name never shows (PERSON_NAME_SQL).
    expect(back.people.map((p: any) => [p.id, p.name, p.canEdit])).toEqual([['p1', null, false]]);
  });

  it('does not use the favourites of another user', async () => {
    await send('PUT', '/favorites/k1', OWNER);
    const body = await (await contents(VIEWER)).json<any>();
    expect(body).toEqual({ people: [], known: [], species: [], hasGps: false });
  });
});
