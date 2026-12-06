import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const mutableEnv = env as { INGEST_TOKEN_PHONE?: string; INGEST_TOKEN_PHONE_NEXT?: string };

function call(method: string, path: string, token: string, body: unknown = {}) {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
}

describe('phone ingest token', () => {
  beforeEach(() => {
    mutableEnv.INGEST_TOKEN_PHONE = 'phone-a';
    mutableEnv.INGEST_TOKEN_PHONE_NEXT = 'phone-b';
  });
  afterEach(() => {
    delete mutableEnv.INGEST_TOKEN_PHONE;
    delete mutableEnv.INGEST_TOKEN_PHONE_NEXT;
  });

  it('phone token works on check-hashes', async () => {
    const res = await call('POST', '/ingest/check-hashes', 'phone-a', { hashes: ['x'] });
    expect(res.status).toBe(200);
  });

  it('next phone token works on photo', async () => {
    const res = await call('POST', '/ingest/photo', 'phone-b');
    expect(res.status).not.toBe(401);
  });

  it('phone token works on the thumbnail route for any hash', async () => {
    const res = await call('PUT', '/ingest/thumbnail/abc123', 'phone-a');
    expect(res.status).not.toBe(401);
  });

  it('phone token gives 401 on /ingest/known-people and /ingest/faces/embeddings', async () => {
    expect((await call('POST', '/ingest/known-people', 'phone-a')).status).toBe(401);
    expect((await call('POST', '/ingest/faces/embeddings', 'phone-b')).status).toBe(401);
    expect((await call('GET', '/ingest/thumbnail/abc123', 'phone-a')).status).toBe(401);
  });

  it('empty phone secret never matches an empty bearer', async () => {
    delete mutableEnv.INGEST_TOKEN_PHONE;
    delete mutableEnv.INGEST_TOKEN_PHONE_NEXT;
    const res = await SELF.fetch('https://example.com/ingest/check-hashes', {
      method: 'POST',
      headers: { Authorization: 'Bearer ', 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes: [] }),
    });
    expect(res.status).toBe(401);
    expect((await call('POST', '/ingest/check-hashes', 'phone-a')).status).toBe(401);
  });

  it('agent token still works everywhere', async () => {
    expect((await call('POST', '/ingest/check-hashes', env.INGEST_TOKEN, { hashes: [] })).status).toBe(200);
    expect((await call('POST', '/ingest/known-people', env.INGEST_TOKEN)).status).not.toBe(401);
    expect((await call('POST', '/ingest/faces/embeddings', env.INGEST_TOKEN)).status).not.toBe(401);
  });
});

const LOCAL_ID = '123e4567-e89b-12d3-a456-426614174100';
const PHONE_ID = '123e4567-e89b-12d3-a456-426614174200';
const LOCAL_HASH = 'local-hash-000000001';
const PHONE_HASH = 'phone-hash-000000001';

const base = {
  filename: 'x.jpg',
  subjects: [],
  colors: [],
  patterns: [],
  tags: [],
  description: '',
  suggestedCaption: '',
  suggestedHashtags: [],
  modelProvider: 'none',
  modelName: 'none',
  ownerEmail: 'owner@example.com',
};
const localPhoto = { ...base, id: LOCAL_ID, contentHash: LOCAL_HASH, source: 'local', path: '/Users/me/a.jpg' };
const phonePhoto = { ...base, id: PHONE_ID, contentHash: PHONE_HASH, source: 'iphone', path: 'ph://ABC/L0/001' };

describe('phone token writes only iPhone photos', () => {
  beforeEach(async () => {
    mutableEnv.INGEST_TOKEN_PHONE = 'phone-a';
    await env.DB.prepare('DELETE FROM faces').run();
    await env.DB.prepare('DELETE FROM photos').run();
    expect((await call('POST', '/ingest/photo', env.INGEST_TOKEN, localPhoto)).status).toBe(201);
  });
  afterEach(() => {
    delete mutableEnv.INGEST_TOKEN_PHONE;
  });

  async function row(id: string) {
    return env.DB.prepare('SELECT source, path, drive_file_id FROM photos WHERE id = ?').bind(id).first<{
      source: string;
      path: string | null;
      drive_file_id: string | null;
    }>();
  }

  it('a valid iPhone photo is stored', async () => {
    expect((await call('POST', '/ingest/photo', 'phone-a', phonePhoto)).status).toBe(201);
    expect(await row(PHONE_ID)).toEqual({ source: 'iphone', path: 'ph://ABC/L0/001', drive_file_id: null });
    // A resend of the same iPhone photo updates it.
    expect((await call('POST', '/ingest/photo', 'phone-a', phonePhoto)).status).toBe(201);
  });

  it('source local with the phone token gives 400', async () => {
    const res = await call('POST', '/ingest/photo', 'phone-a', { ...phonePhoto, source: 'local', path: '/Users/me/.ssh/id_rsa' });
    expect(res.status).toBe(400);
    expect(await row(PHONE_ID)).toBeNull();
  });

  it('a path that is not ph:// gives 400', async () => {
    expect((await call('POST', '/ingest/photo', 'phone-a', { ...phonePhoto, path: '/etc/passwd' })).status).toBe(400);
    const { path: _path, ...noPath } = phonePhoto;
    expect((await call('POST', '/ingest/photo', 'phone-a', noPath)).status).toBe(400);
  });

  it('a driveFileId gives 400', async () => {
    expect((await call('POST', '/ingest/photo', 'phone-a', { ...phonePhoto, driveFileId: 'drive-1' })).status).toBe(400);
  });

  it('an update of a row from another source gives 409 and keeps the row', async () => {
    const res = await call('POST', '/ingest/photo', 'phone-a', { ...phonePhoto, id: LOCAL_ID, contentHash: LOCAL_HASH });
    expect(res.status).toBe(409);
    expect(await row(LOCAL_ID)).toEqual({ source: 'local', path: '/Users/me/a.jpg', drive_file_id: null });
  });

  it('the agent token keeps its behavior', async () => {
    const moved = { ...localPhoto, path: '/Users/me/b.jpg' };
    expect((await call('POST', '/ingest/photo', env.INGEST_TOKEN, moved)).status).toBe(201);
    expect((await row(LOCAL_ID))?.path).toBe('/Users/me/b.jpg');
  });

  it('the phone token cannot replace the thumbnail of another source', async () => {
    const put = (hash: string, token: string) =>
      SELF.fetch(`https://example.com/ingest/thumbnail/${hash}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
        body: new Uint8Array([1, 2, 3]),
      });
    expect((await put(LOCAL_HASH, 'phone-a')).status).toBe(409);
    expect((await put(PHONE_HASH, 'phone-a')).status).toBe(201);
    expect((await put(LOCAL_HASH, env.INGEST_TOKEN)).status).toBe(201);
  });

  it('the phone token cannot set faces, species or places of another source', async () => {
    expect((await call('POST', '/ingest/faces', 'phone-a', { contentHash: LOCAL_HASH, model: 'buffalo_l', faces: [] })).status).toBe(409);
    const species = { model: 'bioclip-2.5', photos: [{ contentHash: LOCAL_HASH, species: [] }] };
    expect((await call('POST', '/ingest/species', 'phone-a', species)).status).toBe(409);
    expect((await call('POST', '/ingest/places', 'phone-a', { photos: [{ contentHash: LOCAL_HASH, place: 'Pune, IN' }] })).status).toBe(409);
    const stored = await env.DB.prepare('SELECT faces_scanned_model, species_model, place FROM photos WHERE id = ?').bind(LOCAL_ID).first();
    expect(stored).toEqual({ faces_scanned_model: null, species_model: null, place: null });
  });

  it('the phone token sets faces, species and places of an iPhone photo', async () => {
    expect((await call('POST', '/ingest/photo', 'phone-a', phonePhoto)).status).toBe(201);
    expect((await call('POST', '/ingest/faces', 'phone-a', { contentHash: PHONE_HASH, model: 'buffalo_l', faces: [] })).status).toBe(200);
    const species = { model: 'bioclip-2.5', photos: [{ contentHash: PHONE_HASH, species: [] }] };
    expect((await call('POST', '/ingest/species', 'phone-a', species)).status).toBe(200);
    expect((await call('POST', '/ingest/places', 'phone-a', { photos: [{ contentHash: PHONE_HASH, place: 'Pune, IN' }] })).status).toBe(200);
  });

  it('the phone token stores the face crop of an iPhone photo only', async () => {
    expect((await call('POST', '/ingest/photo', 'phone-a', phonePhoto)).status).toBe(201);
    const embedding = btoa(String.fromCharCode(...new Uint8Array(512 * 4).fill(1)));
    const faces = [{ bbox: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, detScore: 0.9, embedding }];
    const ids = async (hash: string) =>
      ((await (await call('POST', '/ingest/faces', env.INGEST_TOKEN, { contentHash: hash, model: 'buffalo_l', faces })).json()) as { faceIds: string[] }).faceIds;
    const [phoneFace] = await ids(PHONE_HASH);
    const [localFace] = await ids(LOCAL_HASH);
    const put = (faceId: string, token: string) =>
      SELF.fetch(`https://example.com/ingest/faces/${faceId}/crop`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
        body: new Uint8Array([1, 2, 3]),
      });
    expect((await put(phoneFace, 'phone-a')).status).toBe(201);
    expect((await put(localFace, 'phone-a')).status).toBe(409);
    expect((await put('missing-face', 'phone-a')).status).toBe(404);
    expect((await put(localFace, env.INGEST_TOKEN)).status).toBe(201);
    const stored = await env.DB.prepare('SELECT crop_key FROM faces WHERE id = ?').bind(localFace).first<{ crop_key: string | null }>();
    expect(stored?.crop_key).toBe(`faces/${localFace}.jpg`);
  });

  it('the phone token gives 401 on the rating route; the agent token still uses it', async () => {
    expect((await call('POST', '/ingest/rating', 'phone-a', { contentHash: LOCAL_HASH, score: 5 })).status).toBe(401);
    expect((await call('POST', '/ingest/rating', env.INGEST_TOKEN, { contentHash: LOCAL_HASH, score: 5 })).status).toBe(200);
  });

  it('check-hashes with facesModel lists the iPhone photos that still need faces', async () => {
    expect((await call('POST', '/ingest/photo', 'phone-a', phonePhoto)).status).toBe(201);
    const ask = async () =>
      (await call('POST', '/ingest/check-hashes', 'phone-a', { hashes: [LOCAL_HASH, PHONE_HASH, 'none'], facesModel: 'buffalo_l' })).json<{
        known: string[];
        facesPending: string[];
      }>();
    let reply = await ask();
    expect(reply.known.sort()).toEqual([LOCAL_HASH, PHONE_HASH].sort());
    // A photo of another source is never pending: the phone may not send its faces.
    expect(reply.facesPending).toEqual([PHONE_HASH]);
    expect((await call('POST', '/ingest/faces', 'phone-a', { contentHash: PHONE_HASH, model: 'buffalo_l', faces: [] })).status).toBe(200);
    reply = await ask();
    expect(reply.facesPending).toEqual([]);
  });

  it('check-hashes without facesModel keeps its reply', async () => {
    const reply = await (await call('POST', '/ingest/check-hashes', env.INGEST_TOKEN, { hashes: [LOCAL_HASH] })).json();
    expect(reply).toEqual({ known: [LOCAL_HASH] });
  });
});
