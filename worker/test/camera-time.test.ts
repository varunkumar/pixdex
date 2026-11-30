import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { CAMERA_LOCAL_TIME_STATEMENTS } from '../migrations/index';
import { cameraTime } from '../src/db/cameraTime';
import { clearInsights, getJson, seedPhoto } from './insights-helpers';

const CAM = '123e4567-e89b-12d3-a456-4266141740aa';
const dateOf = async (id: string) =>
  (await env.DB.prepare('SELECT date_time FROM photos WHERE id = ?').bind(id).first<{ date_time: string | null }>())?.date_time;
const latestOf = async (album: string) =>
  (await env.DB.prepare('SELECT latest_date FROM albums WHERE name = ?').bind(album).first<{ latest_date: string }>())?.latest_date;

describe('cameraTime', () => {
  it('turns the UTC value of an older agent into the camera time', () => {
    expect(cameraTime('2020-09-26T18:30:00.000Z')).toBe('2020-09-27T00:00:00');
    expect(cameraTime('2020-12-31T20:00:05Z')).toBe('2021-01-01T01:30:05');
  });

  it('keeps a camera time and other text as they are', () => {
    expect(cameraTime('2020-09-27T00:00:00')).toBe('2020-09-27T00:00:00');
    expect(cameraTime('2025:06:02 10:00:00')).toBe('2025:06:02 10:00:00');
    expect(cameraTime('2020-13-45T99:00:00Z')).toBe('2020-13-45T99:00:00Z');
  });
});

describe('POST /ingest/photo date', () => {
  beforeEach(clearInsights);

  it.each([
    ['2026-01-04T20:00:00.000Z', '2026-01-05T01:30:00'],
    ['2026-01-05T01:30:00', '2026-01-05T01:30:00'],
  ])('stores %s as %s', async (sent, stored) => {
    const response = await SELF.fetch('https://example.com/ingest/photo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: CAM, contentHash: 'cam-hash', source: 'local', filename: 'a.jpg', dateTime: sent, album: 'Cam',
        description: 'd', suggestedCaption: 'c', modelProvider: 'ollama', modelName: 'm', ownerEmail: 'owner@example.com',
      }),
    });
    expect(response.status).toBe(201);
    expect(await dateOf(CAM)).toBe(stored);
  });
});

describe('migration 0026: camera local time', () => {
  beforeEach(clearInsights);
  const run = async () => {
    for (const statement of CAMERA_LOCAL_TIME_STATEMENTS) await env.DB.prepare(statement).run();
  };

  it('converts UTC values once, keeps other values and refreshes the album dates', async () => {
    await seedPhoto({ id: 'z', album: 'A', dt: '2020-09-26T18:30:00.000Z' });
    await seedPhoto({ id: 'late', album: 'A', dt: '2020-09-27T15:09:01.000Z' });
    await seedPhoto({ id: 'local', album: 'B', dt: '2021-01-01T00:00:00' });
    await seedPhoto({ id: 'junk', album: 'B', dt: '2025:03:30 05:00:00' });
    await seedPhoto({ id: 'none', album: 'C', dt: null });
    await run();
    await run();
    expect(await dateOf('z')).toBe('2020-09-27T00:00:00');
    expect(await dateOf('late')).toBe('2020-09-27T20:39:01');
    expect(await dateOf('local')).toBe('2021-01-01T00:00:00');
    expect(await dateOf('junk')).toBe('2025:03:30 05:00:00');
    expect(await dateOf('none')).toBeNull();
    expect(await latestOf('A')).toBe('2020-09-27T20:39:01');
    expect(await latestOf('C')).toBeNull();
  });

  it('keeps the album trigger', async () => {
    await seedPhoto({ id: 't', album: 'T', dt: '2020-01-01T00:00:00' });
    await run();
    await env.DB.prepare("UPDATE photos SET date_time = '2022-02-02T10:00:00' WHERE id = 't'").run();
    expect(await latestOf('T')).toBe('2022-02-02T10:00:00');
  });
});

describe('a photo just after camera midnight', () => {
  beforeEach(clearInsights);

  it('is on that day in the timeline and in date search', async () => {
    await seedPhoto({ id: 'm', album: 'Cam', dt: '2020-09-27T00:00:00' });
    const timeline = await getJson('/timeline?zoom=day');
    expect(timeline.body.groups.map((g: any) => g.key)).toEqual(['2020-09-27']);
    const found = await getJson('/search?from=2020-09-27&to=2020-09-27');
    expect(found.body.results.map((p: any) => p.id)).toEqual(['m']);
  });
});
