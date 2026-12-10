import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const OWNER = OWNER_TEST_EMAIL;
const VIEWER = 'viewer@example.com';
const STRANGER = 'stranger@example.com';

const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const send = (method: string, path: string, as: string, body?: unknown) =>
  SELF.fetch(`https://example.com${path}`, {
    method,
    headers: { ...readHeaders(as), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

async function insertPhoto(id: string, album: string) {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed)
     VALUES (?, ?, 'local', 'a.jpg', ?, '2026-03-05T10:00:00', 'ollama', 'm', '2026-01-01T00:00:00.000Z')`,
    id,
    `hash-${id}-0123456789`,
    album
  );
}

const LOOK = { theme: 'light', car: 'sedan', colors: { car: '#d7262e', plane: '#1f5fd6', walk: '#1f9d55' } };
const stop = (id: string, album: string | null, picks: { photoId: string; album: string }[] = []) => ({
  id,
  kind: album ? 'album' : 'manual',
  name: id,
  lat: 40.7,
  lon: -74,
  album,
  picks,
  seconds: null,
});
const leg = { mode: 'car', seconds: null, km: 4.2, approx: false, line: [[-74, 40.7], [-73.9, 40.8]] };
const journey = (albums: string[], stops = albums.map((a, i) => stop(`s${i}`, a, [{ photoId: `${a}-1`, album: a }]))) => ({
  title: 'Trip',
  albums,
  data: { version: 1, stops, legs: stops.slice(1).map(() => leg), look: LOOK, pace: 1 },
});
const create = async (as: string, body: unknown) => {
  const res = await send('POST', '/journeys', as, body);
  return { res, id: res.status === 200 ? (await res.json<{ id: string }>()).id : '' };
};
const read = async (as: string, id: string) => send('GET', `/journeys/${id}`, as);

beforeEach(async () => {
  await run('DELETE FROM photos');
  await run('DELETE FROM journeys');
  await insertPhoto('a1', 'A');
  await insertPhoto('b1', 'B');
  await insertPhoto('c1', 'C');
  // The viewer sees A and B, not C.
  await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name IN ('A', 'B')`);
});

describe('journeys', () => {
  it('creates and lists own journeys only', async () => {
    const mine = await create(OWNER, journey(['A', 'B']));
    expect(mine.res.status).toBe(200);
    const theirs = await create(VIEWER, journey(['A']));
    expect(theirs.res.status).toBe(200);
    const list = await (await send('GET', '/journeys', OWNER)).json<{ journeys: { id: string; title: string; albums: string[] }[] }>();
    expect(list.journeys.map((j) => j.id)).toEqual([mine.id]);
    expect(list.journeys[0]).toMatchObject({ title: 'Trip', albums: ['A', 'B'] });
    expect(list.journeys[0]).not.toHaveProperty('data');
  });

  it('list has at most 50, newest first', async () => {
    for (let i = 0; i < 52; i++) {
      await run(
        `INSERT INTO journeys (id, owner_email, title, albums, data, created_at, updated_at) VALUES (?, ?, 't', '["A"]', '{}', ?, ?)`,
        `j${i}`,
        OWNER,
        i,
        i
      );
    }
    const list = await (await send('GET', '/journeys', OWNER)).json<{ journeys: { id: string }[] }>();
    expect(list.journeys).toHaveLength(50);
    expect(list.journeys[0].id).toBe('j51');
  });

  it('gets the full journey for its creator', async () => {
    const body = journey(['A', 'B']);
    const { id } = await create(OWNER, body);
    const res = await read(OWNER, id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, title: 'Trip', albums: ['A', 'B'], data: body.data, hiddenAlbums: [] });
  });

  it('other user gets 404 on get, put and delete', async () => {
    const { id } = await create(OWNER, journey(['A']));
    expect((await read(VIEWER, id)).status).toBe(404);
    expect((await send('PUT', `/journeys/${id}`, VIEWER, journey(['A']))).status).toBe(404);
    expect((await send('DELETE', `/journeys/${id}`, VIEWER)).status).toBe(404);
    expect((await read(OWNER, id)).status).toBe(200);
  });

  it('put saves and delete removes', async () => {
    const { id } = await create(OWNER, journey(['A']));
    const changed = { ...journey(['A', 'B']), title: 'New' };
    expect((await send('PUT', `/journeys/${id}`, OWNER, changed)).status).toBe(204);
    expect(await (await read(OWNER, id)).json()).toMatchObject({ title: 'New', albums: ['A', 'B'] });
    expect((await send('DELETE', `/journeys/${id}`, OWNER)).status).toBe(204);
    expect((await read(OWNER, id)).status).toBe(404);
  });

  it('keeps the opening and closing cards, and rejects a bad card time', async () => {
    const cards = {
      open: { on: true, text: 'Malaysia', sub: 'Summer 2012', stats: false, seconds: 2, photoId: 'A-1' },
      close: { on: false, text: null, stats: true, seconds: 3, photoId: null },
    };
    const body = journey(['A']);
    const { id } = await create(OWNER, { ...body, data: { ...body.data, cards } });
    expect(await (await read(OWNER, id)).json()).toMatchObject({ data: { cards } });
    const bad = { ...cards, close: { ...cards.close, seconds: 9 } };
    expect((await create(OWNER, { ...body, data: { ...body.data, cards: bad } })).res.status).toBe(400);
  });

  it('keeps a train leg and a train colour, and rejects an unknown mode', async () => {
    const body = journey(['A', 'B']);
    const look = { ...LOOK, colors: { ...LOOK.colors, train: '#f26b1d' } };
    const legs = [{ ...leg, mode: 'train' }];
    const { id } = await create(OWNER, { ...body, data: { ...body.data, legs, look } });
    expect(await (await read(OWNER, id)).json()).toMatchObject({ data: { legs: [{ mode: 'train' }], look } });
    expect((await create(OWNER, { ...body, data: { ...body.data, legs: [{ ...leg, mode: 'boat' }] } })).res.status).toBe(400);
  });

  it('post with an album the user cannot see gives 404', async () => {
    expect((await create(VIEWER, journey(['A', 'C']))).res.status).toBe(404);
    expect((await create(OWNER, journey(['Nope']))).res.status).toBe(404);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM journeys').first<{ n: number }>())!.n).toBe(0);
  });

  it('rejects big data', async () => {
    const big = journey(['A']);
    const huge = { ...big, data: { ...big.data, stops: [{ ...big.data.stops[0], name: 'x'.repeat(100) }] }, pad: 'x'.repeat(262_200) };
    expect((await create(OWNER, huge)).res.status).toBe(413);
  });

  it('rejects 11 albums and 21 stops', async () => {
    const names = Array.from({ length: 11 }, (_, i) => `N${i}`);
    for (const n of names) await insertPhoto(`${n}-p`, n);
    expect((await create(OWNER, journey(names))).res.status).toBe(400);
    const stops = Array.from({ length: 21 }, (_, i) => stop(`s${i}`, 'A'));
    expect((await create(OWNER, journey(['A'], stops))).res.status).toBe(400);
  });

  it('stores 20 stops (an album added at 10 stops); the video limit of 10 is in the editor', async () => {
    const stops = Array.from({ length: 20 }, (_, i) => stop(`s${i}`, 'A'));
    expect((await create(OWNER, journey(['A'], stops))).res.status).toBe(200);
  });

  it('rejects legs that are not stops - 1, and picks outside the albums', async () => {
    const body = journey(['A', 'B']);
    expect((await create(OWNER, { ...body, data: { ...body.data, legs: [] } })).res.status).toBe(400);
    const outside = journey(['A'], [stop('s0', 'A', [{ photoId: 'c1', album: 'C' }])]);
    expect((await create(OWNER, outside)).res.status).toBe(400);
    const third = journey(['A'], [stop('s0', 'A', [1, 2, 3].map((n) => ({ photoId: `p${n}`, album: 'A' })))]);
    expect((await create(OWNER, third)).res.status).toBe(400);
  });

  it('rejects the favourites album', async () => {
    expect((await create(OWNER, journey(['@favourites']))).res.status).toBe(400);
  });

  describe('an album that the viewer can no longer see', () => {
    const body = () =>
      journey(['A', 'B'], [stop('s0', 'A', [{ photoId: 'a1', album: 'A' }]), stop('s1', null, [{ photoId: 'a1', album: 'A' }, { photoId: 'b1', album: 'B' }])]);

    it('get strips its picks and lists it in hiddenAlbums', async () => {
      const { id } = await create(VIEWER, body());
      await run(`UPDATE albums SET shared_with = '[]' WHERE name = 'A'`);
      const got = await (await read(VIEWER, id)).json<{ hiddenAlbums: string[]; data: { stops: { picks: unknown[]; name: string }[] } }>();
      expect(got.hiddenAlbums).toEqual(['A']);
      expect(got.data.stops[0]).toMatchObject({ name: 's0', picks: [] });
      expect(got.data.stops[1].picks).toEqual([{ photoId: 'b1', album: 'B' }]);
    });

    it('keeps hidden picks on save', async () => {
      const { id } = await create(VIEWER, body());
      await run(`UPDATE albums SET shared_with = '[]' WHERE name = 'A'`);
      const got = await (await read(VIEWER, id)).json<{ title: string; albums: string[]; data: unknown }>();
      expect((await send('PUT', `/journeys/${id}`, VIEWER, { title: 'Again', albums: got.albums, data: got.data })).status).toBe(204);
      await run(`UPDATE albums SET shared_with = '["viewer@example.com"]' WHERE name = 'A'`);
      const back = await (await read(VIEWER, id)).json<{ title: string; data: { stops: { picks: unknown[] }[] } }>();
      expect(back.title).toBe('Again');
      expect(back.data.stops[0].picks).toEqual([{ photoId: 'a1', album: 'A' }]);
      expect(back.data.stops[1].picks).toEqual([{ photoId: 'b1', album: 'B' }, { photoId: 'a1', album: 'A' }]);
    });

    it('put may keep a hidden album but not add one', async () => {
      const { id } = await create(VIEWER, journey(['A']));
      await run(`UPDATE albums SET shared_with = '[]' WHERE name = 'A'`);
      expect((await send('PUT', `/journeys/${id}`, VIEWER, journey(['A', 'B']))).status).toBe(204);
      expect((await send('PUT', `/journeys/${id}`, VIEWER, journey(['A', 'B', 'C']))).status).toBe(404);
    });
  });
});

describe('GET /journeys/photos', () => {
  type Photo = { id: string; contentHash: string; dateTime: string | null; lat: number; lon: number; place: string | null; score: number | null };
  type Albums = { albums: { name: string; date: string | null; place: unknown; gps: Photo[]; top: Photo[] }[] };
  /** The albums go as repeated `albums=` params. For short tests, a comma list is split here. */
  const photos = (as: string, albums: string | string[]) =>
    send('GET', `/journeys/photos?${(typeof albums === 'string' ? albums.split(',') : albums).map((a) => `albums=${encodeURIComponent(a)}`).join('&')}`, as);
  const setPhoto = (id: string, cols: Record<string, unknown>) =>
    run(`UPDATE photos SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(cols), id);

  it('returns gps photos in time order', async () => {
    await insertPhoto('a2', 'A');
    await insertPhoto('a3', 'A');
    await setPhoto('a1', { latitude: 40.7, longitude: -74, date_time: '2026-03-05T12:00:00', place: 'NYC' });
    await setPhoto('a2', { latitude: 40.8, longitude: -73.9, date_time: '2026-03-05T09:00:00' });
    await run(`UPDATE albums SET place = ? WHERE name = 'A'`, JSON.stringify({ name: 'New York', lat: 40.7, lon: -74 }));
    const res = await photos(OWNER, 'A,B');
    expect(res.status).toBe(200);
    const body = await res.json<Albums>();
    expect(body.albums.map((a) => a.name)).toEqual(['A', 'B']);
    expect(body.albums[0].gps.map((p) => p.id)).toEqual(['a2', 'a1']);
    expect(body.albums[0].gps[1]).toMatchObject({ lat: 40.7, lon: -74, place: 'NYC', contentHash: 'hash-a1-0123456789' });
    expect(body.albums[0].place).toEqual({ name: 'New York', lat: 40.7, lon: -74 });
    expect(body.albums[1]).toMatchObject({ gps: [], place: null });
  });

  it('an album name with a comma is one album', async () => {
    await insertPhoto('r1', 'Rome, IT');
    const res = await photos(OWNER, ['Rome, IT']);
    expect(res.status).toBe(200);
    expect((await res.json<Albums>()).albums.map((a) => a.name)).toEqual(['Rome, IT']);
  });

  it('top is by combined score', async () => {
    await insertPhoto('a2', 'A');
    await setPhoto('a1', { aesthetic_score: 7 }); // a2: 0.7 x 10 + 0.3 x 2 = 7.6
    await setPhoto('a2', { aesthetic_score: 2, user_rating: 5 });
    const body = await (await photos(OWNER, 'A')).json<Albums>();
    expect(body.albums[0].top.map((p) => p.id)).toEqual(['a2', 'a1']);
  });

  it('hidden album gives 404', async () => {
    expect((await photos(VIEWER, 'A,C')).status).toBe(404);
    expect((await photos(VIEWER, 'A')).status).toBe(200);
  });

  it('11 albums gives 400', async () => {
    expect((await photos(OWNER, Array.from({ length: 11 }, (_, i) => `N${i}`).join(','))).status).toBe(400);
    expect((await photos(OWNER, '')).status).toBe(400);
  });

  it('caps gps at 2000', async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2500)
       INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed, latitude, longitude)
       SELECT 'g' || printf('%05d', i), 'hash-g-' || i || '-0123456789', 'local', 'g.jpg', 'G', '2026-04-01T00:00:00', 'ollama', 'm', '2026-01-01T00:00:00.000Z', 10, 20 FROM n`
    ).run();
    const body = await (await photos(OWNER, 'G')).json<Albums>();
    expect(body.albums[0].gps.length).toBeLessThanOrEqual(2000);
    expect(body.albums[0].gps.length).toBeGreaterThanOrEqual(1250);
    expect(body.albums[0].top).toHaveLength(10);
  });
});
