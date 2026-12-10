import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { readHeaders } from './helpers';

const ID = '123e4567-e89b-12d3-a456-426614174099';
const payload = {
  id: ID,
  contentHash: 'hash-palette-0123456789',
  source: 'local' as const,
  path: '/p/a.jpg',
  filename: 'a.jpg',
  album: 'Colors',
  modelProvider: 'ollama',
  modelName: 'm',
  ownerEmail: 'owner@example.com',
};
const red = { version: 1, colors: [{ name: 'beige', hex: '#d7be96', share: 28 }, { name: 'red', hex: '#C81E28', share: 72 }] };

const ingest = (body: object) =>
  SELF.fetch('https://example.com/ingest/photo', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const detail = async () => (await SELF.fetch(`https://example.com/photos/${ID}`, { headers: readHeaders() })).json<any>();

describe('palette on POST /ingest/photo and GET /photos/:id', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photo_colors').run();
    await env.DB.prepare('DELETE FROM photos').run();
  });

  it('a photo without colors is pending: palette null', async () => {
    expect((await ingest(payload)).status).toBe(201);
    expect((await detail()).palette).toBeNull();
  });

  it('stores the colors and the version, and gives them biggest first', async () => {
    expect((await ingest({ ...payload, palette: red })).status).toBe(201);
    expect((await detail()).palette).toEqual([
      { name: 'red', hex: '#C81E28', share: 72 },
      { name: 'beige', hex: '#D7BE96', share: 28 },
    ]);
    const row = await env.DB.prepare('SELECT palette_version FROM photos WHERE id = ?').bind(ID).first();
    expect(row).toEqual({ palette_version: 1 });
  });

  it('a new palette replaces the old rows; none sent keeps them', async () => {
    await ingest({ ...payload, palette: red });
    await ingest({ ...payload, palette: { version: 1, colors: [{ name: 'blue', hex: '#285ADC', share: 100 }] } });
    expect((await detail()).palette).toEqual([{ name: 'blue', hex: '#285ADC', share: 100 }]);
    await ingest(payload);
    expect((await detail()).palette).toEqual([{ name: 'blue', hex: '#285ADC', share: 100 }]);
  });

  it('an empty list stamps the version: palette []', async () => {
    await ingest({ ...payload, palette: { version: 1, colors: [] } });
    expect((await detail()).palette).toEqual([]);
  });

  it('rejects unknown names, bad hex and more than 3 colors', async () => {
    const bad = (colors: object[]) => ingest({ ...payload, palette: { version: 1, colors } });
    expect((await bad([{ name: 'mauve', hex: '#112233', share: 50 }])).status).toBe(400);
    expect((await bad([{ name: 'red', hex: 'red', share: 50 }])).status).toBe(400);
    const four = ['red', 'blue', 'green', 'teal'].map((name) => ({ name, hex: '#112233', share: 20 }));
    expect((await bad(four)).status).toBe(400);
  });
});
