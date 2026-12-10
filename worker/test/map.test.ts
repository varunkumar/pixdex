import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { readHeaders } from './helpers';
import { toPointsResponse } from '../src/routes/map';

type Seed = { lat: number | null; lon: number | null; score?: number | null; album?: string };
let n = 0;

async function seed(s: Seed): Promise<string> {
  const id = `m${++n}`;
  await env.DB.prepare(
    `INSERT INTO photos (id, content_hash, source, filename, subjects, album, date_time, aesthetic_score, user_rating, latitude, longitude, model_provider, model_name, search_text, search_primary, last_indexed)
     VALUES (?,?,'local',?,'[]',?,'2025-05-01T10:00:00',?,NULL,?,?, 'ollama', 'm', '', '', '2026-09-18T00:00:00.000Z')`
  )
    .bind(id, `h-${id}`, `${id}.jpg`, s.album ?? 'A', s.score ?? null, s.lat, s.lon)
    .run();
  return id;
}

async function get(path: string): Promise<{ status: number; body: any }> {
  const r = await SELF.fetch(`https://example.com${path}`, { headers: readHeaders() });
  return { status: r.status, body: await r.json() };
}

const ids = (body: any) => body.points.map((p: [string, number, number]) => p[0]);

describe('GET /map/points', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM faces').run();
    await env.DB.prepare('DELETE FROM favorites').run();
    await env.DB.prepare('DELETE FROM photos').run();
  });

  it('returns the GPS photos, best score first', async () => {
    const a = await seed({ lat: 1, lon: 1, score: 2 });
    const b = await seed({ lat: 2, lon: 2, score: 9 });
    const c = await seed({ lat: 3, lon: 3, score: 5 });
    const { status, body } = await get('/map/points');
    expect(status).toBe(200);
    expect(ids(body)).toEqual([b, c, a]);
    expect(body.truncated).toBe(false);
  });

  it('skips photos with no GPS and GPS 0,0', async () => {
    const ok = await seed({ lat: 10, lon: 20 });
    await seed({ lat: null, lon: 20 });
    await seed({ lat: 10, lon: null });
    await seed({ lat: 0, lon: 0 });
    const { body } = await get('/map/points');
    expect(ids(body)).toEqual([ok]);
  });

  it('rounds to 5 decimals', async () => {
    const id = await seed({ lat: 12.3456789, lon: 77.1234567 });
    const { body } = await get('/map/points');
    expect(body.points).toEqual([[id, 12.34568, 77.12346]]);
  });

  it('filters by album', async () => {
    await seed({ lat: 1, lon: 1, album: 'A' });
    const b = await seed({ lat: 1, lon: 1, album: 'B' });
    const { body } = await get('/map/points?album=B');
    expect(ids(body)).toEqual([b]);
  });

  it('filters by people', async () => {
    const a = await seed({ lat: 1, lon: 1 });
    await seed({ lat: 1, lon: 1 });
    await env.DB.prepare(
      `INSERT INTO faces (id, photo_id, bbox_x, bbox_y, bbox_w, bbox_h, det_score, embedding, embedding_model, person_id, assign_status, created_at)
       VALUES ('mf1',?,0,0,0.1,0.1,0.9,x'00','m','x','confirmed','t')`
    )
      .bind(a)
      .run();
    const { body } = await get('/map/points?people=x');
    expect(ids(body)).toEqual([a]);
  });

  it("gives the viewer's favourites for album=@favourites", async () => {
    const fav = await seed({ lat: 1, lon: 1 });
    await seed({ lat: 1, lon: 1 });
    await env.DB.prepare("INSERT INTO favorites (user_email, photo_id, created_at) VALUES ('owner@example.com', ?, '2026-01-01T00:00:00.000Z')")
      .bind(fav)
      .run();
    const { body } = await get('/map/points?album=%40favourites');
    expect(ids(body)).toEqual([fav]);
  });

  it('hides albums the viewer cannot see', async () => {
    const a = await seed({ lat: 1, lon: 1, album: 'A' });
    await seed({ lat: 1, lon: 1, album: 'B' });
    await env.DB.prepare("UPDATE albums SET owner_email = 'other@example.com' WHERE name = 'B'").run();
    expect(ids((await get('/map/points')).body)).toEqual([a]);
    expect((await get('/map/points?album=B')).body.points).toEqual([]);
  });

  it('toPointsResponse caps and flags', () => {
    const rows = [1, 2, 3].map((i) => ({ id: `r${i}`, latitude: i, longitude: i }));
    expect(toPointsResponse(rows, 2)).toEqual({ points: [['r1', 1, 1], ['r2', 2, 2]], truncated: true });
    expect(toPointsResponse(rows.slice(0, 2), 2).truncated).toBe(false);
  });
});

describe('GET /map/photos', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
  });

  it('returns photos in the order of the ids', async () => {
    const a = await seed({ lat: 1, lon: 1 });
    await seed({ lat: 1, lon: 1 });
    const c = await seed({ lat: 1, lon: 1 });
    const { status, body } = await get(`/map/photos?ids=${c},${a}`);
    expect(status).toBe(200);
    expect(body.photos.map((p: any) => p.id)).toEqual([c, a]);
    expect(body.photos[0].thumbnailUrl).toBe(`/thumbnails/h-${c}`);
  });

  it('drops ids the viewer cannot see', async () => {
    const a = await seed({ lat: 1, lon: 1, album: 'A' });
    const b = await seed({ lat: 1, lon: 1, album: 'B' });
    await env.DB.prepare("UPDATE albums SET owner_email = 'other@example.com' WHERE name = 'B'").run();
    const { status, body } = await get(`/map/photos?ids=${a},${b}`);
    expect(status).toBe(200);
    expect(body.photos.map((p: any) => p.id)).toEqual([a]);
  });

  it('drops unknown ids', async () => {
    const a = await seed({ lat: 1, lon: 1 });
    const { body } = await get(`/map/photos?ids=nope,${a}`);
    expect(body.photos.map((p: any) => p.id)).toEqual([a]);
  });

  it('rejects more than 60 ids or none', async () => {
    const many = Array.from({ length: 61 }, (_, i) => `x${i}`).join(',');
    expect((await get(`/map/photos?ids=${many}`)).status).toBe(400);
    expect((await get('/map/photos?ids=')).status).toBe(400);
    expect((await get('/map/photos')).status).toBe(400);
  });

  it('sets canEdit for the owner', async () => {
    const a = await seed({ lat: 1, lon: 1 });
    const { body } = await get(`/map/photos?ids=${a}`);
    expect(body.photos[0].canEdit).toBe(true);
  });
});
