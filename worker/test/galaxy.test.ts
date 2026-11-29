import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { scopeFor } from '../src/db/visibility';
import app from '../src/index';
import { embeddingToBytes } from '../src/people/embedding';
import { galaxySql, spreadByYear, togetherSql } from '../src/routes/galaxy';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const OTHER = 'other@example.com';

interface Galaxy {
  people: { id: string; photos: number; years: [number, number][] }[];
  links: { a: string; b: string; photos: number; years: [number, number][] }[];
}

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
// The test pool provides real ratelimit bindings, so requests run without them unless a test passes a fake one.
const get = (path: string, as: string = OWNER, limits: object = {}) =>
  app.request(path, { headers: readHeaders(as) }, { ...env, GALAXY_LIMITER: undefined, TOGETHER_LIMITER: undefined, ...limits });
const galaxy = async (as: string = OWNER) => {
  const res = await get('/people/galaxy', as);
  expect(res.status).toBe(200);
  const data = await res.json<Galaxy>();
  // The order inside the answer is not part of the contract.
  for (const item of [...data.people, ...data.links]) item.years.sort((x, y) => x[0] - y[0]);
  return data;
};
const person = (data: Galaxy, id: string) => data.people.find((p) => p.id === id);
const link = (data: Galaxy, a: string, b: string) => data.links.find((l) => l.a === a && l.b === b);

const vector = new Float32Array(512);
vector[0] = 1;
const embedding = embeddingToBytes(vector).buffer;
let n = 0;

const addPhoto = async (date: string | null = '2020-05-01T10:00:00.000Z', album = 'Kanha') => {
  const id = `gx${++n}`;
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, subjects, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', 'a.jpg', ?, ?, '[]', 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id, `hash-${id}`, album, date
  );
  return id;
};
const addPerson = (id: string) =>
  run("INSERT OR IGNORE INTO persons (id, name, owner_email, created_at) VALUES (?, ?, ?, 'x')", id, `Name ${id}`, OWNER);
const addFace = async (photo: string, who: string | null, status = 'auto', ignored: string | null = null) => {
  if (who) await addPerson(who);
  await run(
    `INSERT INTO faces (id, photo_id, bbox_x, bbox_y, bbox_w, bbox_h, det_score, embedding, embedding_model,
       person_id, assign_status, match_score, created_at, ignored_at)
     VALUES (?, ?, 0.1, 0.1, 0.2, 0.2, 0.9, ?, 'buffalo_l', ?, ?, 0.6, '2026-01-01T00:00:00.000Z', ?)`,
    `fx${++n}`, photo, embedding, who, status, ignored
  );
};
/** `count` photos that each show all of `people`. */
const together = async (people: string[], count: number, date?: string | null, album?: string) => {
  for (let i = 0; i < count; i++) {
    const id = await addPhoto(date, album);
    for (const who of people) await addFace(id, who);
  }
};

beforeEach(async () => {
  for (const t of ['insights_cache', 'person_labels', 'face_rejections', 'faces', 'persons', 'photos', 'albums'])
    await run(`DELETE FROM ${t}`);
  await addPhoto(null, 'Kanha');
  await addPhoto(null, 'Private');
  await run("UPDATE albums SET owner_email = ?, shared_with = ? WHERE name = 'Kanha'", OWNER, JSON.stringify([VIEWER]));
  await run("UPDATE albums SET owner_email = ?, shared_with = NULL WHERE name = 'Private'", OWNER);
});

describe('GET /people/galaxy', () => {
  it('counts each person once for each photo, with years in camera time', async () => {
    await together(['a', 'b'], 4, '2019-12-31T20:00:00.000Z'); // 2020 on the camera clock
    const double = await addPhoto('2021-06-01T10:00:00.000Z');
    await addFace(double, 'a');
    await addFace(double, 'a');
    await addFace(double, 'b');
    const data = await galaxy();
    expect(person(data, 'a')).toEqual({ id: 'a', photos: 5, years: [[2020, 4], [2021, 1]] });
    expect(link(data, 'a', 'b')).toEqual({ a: 'a', b: 'b', photos: 5, years: [[2020, 4], [2021, 1]] });
  });

  it('counts an undated photo in photos and not in years', async () => {
    await together(['a', 'b'], 3, '2020-05-01T10:00:00.000Z');
    await together(['a', 'b'], 1, null);
    await together(['a', 'b'], 1, '1970-01-01T00:00:00.000Z');
    const data = await galaxy();
    expect(person(data, 'a')).toEqual({ id: 'a', photos: 5, years: [[2020, 3]] });
    expect(link(data, 'a', 'b')).toEqual({ a: 'a', b: 'b', photos: 5, years: [[2020, 3]] });
  });

  it('drops ignored and unassigned faces', async () => {
    await together(['a'], 5);
    const photo = await addPhoto();
    await addFace(photo, 'a');
    await addFace(photo, 'b', 'auto', '2026-01-02T00:00:00.000Z');
    await addFace(photo, 'c', 'unassigned');
    await together(['b', 'c'], 4);
    const data = await galaxy();
    expect(data.people.map((p) => p.id)).toEqual(['a']);
    expect(data.links).toEqual([]);
  });

  it('needs 5 photos for a person and 2 shared photos for a link', async () => {
    await together(['a'], 5);
    await together(['b'], 5);
    await together(['four'], 4);
    await together(['a', 'b'], 1);
    await together(['a', 'four'], 0);
    const data = await galaxy();
    expect(data.people.map((p) => p.id).sort()).toEqual(['a', 'b']);
    expect(data.links).toEqual([]);
  });

  it('keeps a link only if it is one of the 6 strongest of either person', async () => {
    // Each of h1 and h2 has 6 partners that are stronger than the link between them.
    for (let i = 0; i < 6; i++) {
      await together(['h1', `x${i}`], 5);
      await together(['h2', `y${i}`], 5);
    }
    await together(['h1', 'h2'], 2);
    // A weak link of a person with few partners stays.
    await together(['x0', 'y0'], 2);
    const data = await galaxy();
    expect(link(data, 'h1', 'h2')).toBeUndefined();
    expect(link(data, 'x0', 'y0')?.photos).toBe(2);
  });

  it('shows the 100 people with the most photos', async () => {
    const crowd = Array.from({ length: 101 }, (_, i) => `p${String(i).padStart(3, '0')}`);
    await together(crowd, 5);
    await together(['p100'], 1);
    const data = await galaxy();
    expect(data.people).toHaveLength(100);
    expect(person(data, 'p100')).toBeDefined();
    expect(person(data, 'p099')).toBeUndefined();
    expect(data.links.length).toBeLessThanOrEqual(600);
  });

  it('gives correct pair counts for a photo with 30 people', async () => {
    const crowd = Array.from({ length: 30 }, (_, i) => `c${String(i).padStart(2, '0')}`);
    await together(crowd, 5);
    const data = await galaxy();
    expect(data.people).toHaveLength(30);
    expect(data.links.every((l) => l.photos === 5)).toBe(true);
    for (const who of crowd) {
      const own = data.links.filter((l) => l.a === who || l.b === who);
      expect(own.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('shows a viewer only the visible albums', async () => {
    await together(['a', 'b'], 5, undefined, 'Kanha');
    await together(['a', 'c'], 5, undefined, 'Private');
    const shared = await galaxy(VIEWER);
    expect(shared.people.map((p) => p.id).sort()).toEqual(['a', 'b']);
    expect(person(shared, 'a')?.photos).toBe(5);
    expect(await galaxy(OTHER)).toEqual({ people: [], links: [] });
  });

  it('returns no names', async () => {
    await together(['a', 'b'], 5);
    expect(await (await get('/people/galaxy')).text()).not.toContain('Name');
  });

  it('serves the cache for the day, and calculates again after a share changes', async () => {
    await together(['a'], 5);
    expect(person(await galaxy(VIEWER), 'a')?.photos).toBe(5);
    await together(['a'], 1);
    expect(person(await galaxy(VIEWER), 'a')?.photos).toBe(5);
    await run("UPDATE albums SET shared_with = ? WHERE name = 'Private'", JSON.stringify([VIEWER]));
    expect(person(await galaxy(VIEWER), 'a')?.photos).toBe(6);
    await run('UPDATE albums SET shared_with = NULL');
    expect(await galaxy(VIEWER)).toEqual({ people: [], links: [] });
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM insights_cache WHERE email = ?').bind(VIEWER).first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });

  it('limits calculations and not cached answers', async () => {
    await together(['a'], 5);
    const keys: string[] = [];
    const refuse = { GALAXY_LIMITER: { limit: async ({ key }: { key: string }) => (keys.push(key), { success: false }) } };
    expect((await get('/people/galaxy', OWNER, refuse)).status).toBe(429);
    await galaxy();
    expect((await get('/people/galaxy', OWNER, refuse)).status).toBe(200);
    expect(keys).toEqual([OWNER]);
  });

  it('needs the read token', async () => {
    expect((await app.request('/people/galaxy', {}, env)).status).toBe(401);
  });

  it('reads a bounded number of rows, and nothing of other albums', async () => {
    await run("INSERT INTO persons (id, name, owner_email, created_at) VALUES ('z', 'z', ?, 'x')", OTHER);
    for (let i = 0; i < 300; i++) {
      const id = await addPhoto(`20${10 + (i % 10)}-05-01T10:00:00.000Z`);
      await addFace(id, `r${i % 20}`);
      await addFace(id, `r${(i + 1) % 20}`);
    }
    const reads = async () => {
      const s = scopeFor({ email: VIEWER } as never, 'ph.album');
      const result = await env.DB.prepare(galaxySql(s.sql))
        .bind('2026-11-29', ...s.params)
        .all();
      return result.meta.rows_read;
    };
    const before = await reads();
    expect(before).toBeLessThan(6 * (300 + 600));
    await run("INSERT INTO photos (id, content_hash, source, filename, album, subjects, model_provider, model_name, last_indexed) VALUES ('seed-o', 'h-o', 'local', 'a.jpg', 'Other', '[]', 'ollama', 'm', 'x')");
    await run("UPDATE albums SET owner_email = ? WHERE name = 'Other'", OTHER);
    for (let i = 0; i < 100; i++) await addFace(await addPhoto(undefined, 'Other'), 'z');
    // The one extra album row is the only new read.
    expect(await reads()).toBeLessThanOrEqual(before + 5);
  }, 60_000);
});

describe('spreadByYear', () => {
  const row = (year: number | null, rank: number) => ({ year, rank });

  it('takes turns by year, best first, and returns the oldest first with undated rows last', () => {
    const rows = [row(null, 1), row(null, 2), ...[2022, 2020, 2021].flatMap((y) => [1, 2, 3, 4, 5].map((r) => row(y, r)))];
    const out = spreadByYear(rows, 7);
    expect(out.map((r) => `${r.year}:${r.rank}`)).toEqual(['2020:1', '2020:2', '2021:1', '2021:2', '2022:1', '2022:2', 'null:1']);
  });

  it('takes the best of 12 evenly spaced years, with the first and the last', () => {
    const years = Array.from({ length: 20 }, (_, i) => 2000 + i);
    const out = spreadByYear(years.flatMap((y) => [row(y, 1), row(y, 2)]));
    expect(out).toHaveLength(12);
    expect(out.every((r) => r.rank === 1)).toBe(true);
    expect(out[0].year).toBe(2000);
    expect(out[11].year).toBe(2019);
    expect(new Set(out.map((r) => r.year)).size).toBe(12);
  });

  it('returns fewer rows when there are fewer', () => {
    expect(spreadByYear([row(2020, 1)])).toEqual([row(2020, 1)]);
    expect(spreadByYear([])).toEqual([]);
  });
});

describe('GET /people/together', () => {
  interface Together {
    total: number;
    photos: { id: string; thumbnailUrl: string; year: number | null }[];
  }
  const ask = async (q: string, as: string = OWNER) => {
    const res = await get(`/people/together?${q}`, as);
    expect(res.status).toBe(200);
    return res.json<Together>();
  };

  it('needs two different ids', async () => {
    for (const q of ['a=x', 'b=x', 'a=x&b=x', ''])
      expect((await get(`/people/together?${q}`)).status).toBe(400);
  });

  it('returns only photos with both people that the viewer can see', async () => {
    const both = await addPhoto('2019-05-01T10:00:00.000Z');
    await addFace(both, 'a');
    await addFace(both, 'b');
    await addFace(both, 'b');
    await together(['a'], 2);
    const ignored = await addPhoto();
    await addFace(ignored, 'a');
    await addFace(ignored, 'b', 'auto', '2026-01-02T00:00:00.000Z');
    await together(['a', 'b'], 1, '2021-05-01T10:00:00.000Z', 'Private');
    expect(await ask('a=a&b=b', VIEWER)).toEqual({
      total: 1,
      photos: [{ id: both, thumbnailUrl: `/thumbnails/hash-${both}`, year: 2019 }],
    });
    expect((await ask('a=a&b=b')).total).toBe(2);
    expect(await ask('a=a&b=nobody')).toEqual({ total: 0, photos: [] });
    expect(await ask('a=a&b=b', OTHER)).toEqual({ total: 0, photos: [] });
  });

  it('counts all shared photos, and picks the best of each year', async () => {
    await together(['a', 'b'], 20, '2020-05-01T10:00:00.000Z');
    const best = await addPhoto('2020-06-01T10:00:00.000Z');
    await run('UPDATE photos SET aesthetic_score = 9 WHERE id = ?', best);
    await addFace(best, 'a');
    await addFace(best, 'b');
    const out = await ask('a=a&b=b');
    expect(out.total).toBe(21);
    expect(out.photos).toHaveLength(12);
    expect(out.photos.map((p) => p.id)).toContain(best);
  });

  it('is limited for each viewer', async () => {
    const refuse = { TOGETHER_LIMITER: { limit: async () => ({ success: false }) } };
    expect((await get('/people/together?a=a&b=b', OWNER, refuse)).status).toBe(429);
  });

  it('reads rows for the faces of the first person only', async () => {
    await together(['a', 'b'], 100);
    await together(['b'], 1900);
    const s = scopeFor({ email: OWNER } as never, 'ph.album');
    const result = await env.DB.prepare(togetherSql(s.sql)).bind('2026-11-29', 'a', 'b', ...s.params).all();
    expect(result.meta.rows_read).toBeLessThan(10 * 100);
    expect(result.meta.rows_written).toBe(0);
  }, 60_000); // 2,000 photos take a long time to insert when all suites run at once.
});
