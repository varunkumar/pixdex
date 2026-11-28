import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { embeddingToBytes } from '../src/people/embedding';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const OTHER = 'other@example.com';

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
// The test pool provides a real ratelimit binding, so requests run without it unless a test passes a fake one.
const get = (path: string, as: string = OWNER, limiter?: object) =>
  app.request(path, { headers: readHeaders(as) }, { ...env, MOSAIC_LIMITER: limiter });
const got = async (q: string, as: string = OWNER) => {
  const res = await get(`/people/mosaic?ids=${q}`, as);
  expect(res.status).toBe(200);
  return (await res.json<{ photos: { id: string; thumbnailUrl: string }[] }>()).photos;
};
const ids = async (q: string, as: string = OWNER) => (await got(q, as)).map((p) => p.id);

const vector = new Float32Array(512);
vector[0] = 1;
const embedding = embeddingToBytes(vector).buffer;

const addFace = (id: string, photo: string, person: string | null, status = 'auto', ignored: string | null = null) =>
  run(
    `INSERT INTO faces (id, photo_id, bbox_x, bbox_y, bbox_w, bbox_h, det_score, embedding, embedding_model,
       person_id, assign_status, match_score, created_at, ignored_at)
     VALUES (?, ?, 0.1, 0.1, 0.2, 0.2, 0.9, ?, 'buffalo_l', ?, ?, 0.6, '2026-01-01T00:00:00.000Z', ?)`,
    id, photo, embedding, person, status, ignored
  );

const addPhoto = (id: string, album: string, date: string) =>
  run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, subjects, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', 'a.jpg', ?, ?, '[]', 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id, `hash-mo-${id}`, album, `${date}T10:00:00`
  );

const addPerson = (id: string, name: string) =>
  run("INSERT INTO persons (id, name, owner_email, created_at) VALUES (?, ?, ?, 'x')", id, name, OWNER);

beforeEach(async () => {
  for (const t of ['person_labels', 'face_rejections', 'faces', 'persons', 'photos']) await run(`DELETE FROM ${t}`);
  await addPhoto('ph1', 'Kanha', '2026-03-01');
  await addPhoto('ph2', 'Sundarbans', '2026-03-02');
  await addPhoto('ph3', 'Kanha', '2026-03-03');
  await addPhoto('ph4', 'Kanha', '2026-03-04');
  await addPhoto('ph5', 'Kanha', '2026-03-05');
  await addPhoto('ph6', 'Kanha', '2026-03-06');
  await run("UPDATE albums SET owner_email = ?, shared_with = ? WHERE name = 'Kanha'", OWNER, JSON.stringify([VIEWER]));
  await run("UPDATE albums SET owner_email = ?, shared_with = NULL WHERE name = 'Sundarbans'", OWNER);
  await addPerson('p1', 'Asha');
  await addPerson('p2', 'Bina');
  await addPerson('p3', 'Chitra');
  await addFace('f1', 'ph1', 'p1', 'confirmed');
  await addFace('f2', 'ph1', 'p2');
  await addFace('f3', 'ph2', 'p1');
  await addFace('f4', 'ph3', 'p1');
  await addFace('f5', 'ph4', 'p2', 'confirmed');
  await addFace('ignored', 'ph5', 'p1', 'auto', '2026-01-02T00:00:00.000Z');
  await addFace('unassigned', 'ph5', 'p1', 'unassigned');
  await addFace('f6', 'ph6', 'p3');
});

describe('GET /people/mosaic', () => {
  it('puts shared photos first, then takes turns by person, newest first', async () => {
    expect(await ids('p1,p2')).toEqual(['ph1', 'ph3', 'ph4', 'ph2']);
  });

  it('returns only the id and the thumbnail address', async () => {
    expect(await got('p3')).toEqual([{ id: 'ph6', thumbnailUrl: '/thumbnails/hash-mo-ph6' }]);
  });

  it('leaves out photos the caller cannot see', async () => {
    expect(await ids('p1', VIEWER)).toEqual(['ph3', 'ph1']);
    expect(await ids('p1', OTHER)).toEqual([]);
  });

  it('matches nothing for an unknown person, and skips ignored and unassigned faces', async () => {
    expect(await ids('nobody')).toEqual([]);
    expect(await ids('p1,p2,p3')).not.toContain('ph5');
  });

  it('checks the id list', async () => {
    for (const path of ['/people/mosaic', '/people/mosaic?ids=,%20', '/people/mosaic?ids=a,b,c,d,e']) {
      expect((await get(path)).status, path).toBe(400);
    }
    expect((await get('/people/mosaic?ids=a,b,c,d,a')).status).toBe(200);
  });

  it('returns at most 400 photos', async () => {
    await addPerson('p4', 'Dev');
    for (let i = 0; i < 405; i++) {
      await addPhoto(`many${i}`, 'Kanha', '2026-04-01');
      await addFace(`manyface${i}`, `many${i}`, 'p4');
    }
    expect(await got('p4')).toHaveLength(400);
  });

  it('answers 429 when the limiter refuses, keyed by the viewer', async () => {
    const keys: string[] = [];
    const limiter = { limit: async ({ key }: { key: string }) => (keys.push(key), { success: false }) };
    const res = await get('/people/mosaic?ids=p1', VIEWER, limiter);
    expect(res.status).toBe(429);
    expect(keys).toEqual([VIEWER]);
  });

  it('answers when the limiter allows, and does not count an invalid request', async () => {
    const keys: string[] = [];
    const limiter = { limit: async ({ key }: { key: string }) => (keys.push(key), { success: true }) };
    expect((await get('/people/mosaic?ids=', OWNER, limiter)).status).toBe(400);
    expect((await get('/people/mosaic?ids=p3', OWNER, limiter)).status).toBe(200);
    expect(keys).toEqual([OWNER]);
  });

  it('needs a viewer', async () => {
    const res = await SELF.fetch('https://example.com/people/mosaic?ids=p1', { headers: { Authorization: `Bearer ${env.READ_TOKEN}` } });
    expect(res.status).toBe(401);
  });
});
