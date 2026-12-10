import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseColors } from '../src/db/colors';
import { OWNER_TEST_EMAIL, readHeaders } from './helpers';

const VIEWER = 'viewer@example.com';
const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const json = async (path: string, as: string = OWNER_TEST_EMAIL) =>
  (await SELF.fetch(`https://example.com${path}`, { headers: readHeaders(as) })).json<any>();
const ids = async (path: string, as?: string) => (await json(path, as)).results.map((p: { id: string }) => p.id);

async function insert(id: string, album: string, colors: [string, number][], description = '') {
  await run(
    `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, last_indexed, search_text, description, palette_version)
     VALUES (?, ?, 'local', 'a.jpg', ?, '2026-03-05T10:00:00', 'ollama', 'm', '2026-01-01T00:00:00.000Z', ?, ?, 1)`,
    id,
    `hash-${id}-0123456789`,
    album,
    description,
    description
  );
  for (const [color, share] of colors) {
    await run('INSERT INTO photo_colors (photo_id, color, hex, share) VALUES (?, ?, ?, ?)', id, color, '#112233', share);
  }
}

describe('parseColors', () => {
  it('keeps known names once, case ignored, at most 3', () => {
    expect(parseColors(undefined)).toEqual([]);
    expect(parseColors('RED,red,mauve, Blue')).toEqual(['red', 'blue']);
    expect(parseColors('red,blue,green,yellow')).toEqual(['red', 'blue', 'green']);
  });
});

describe('GET /search?colors=', () => {
  beforeEach(async () => {
    await run('DELETE FROM photo_colors');
    await run('DELETE FROM faces');
    await run('DELETE FROM photos');
    await insert('r30', 'A', [['red', 30], ['beige', 50]], 'beach');
    await insert('r70', 'A', [['red', 70], ['blue', 20]], 'saree');
    await insert('rb', 'A', [['red', 40], ['blue', 40]], 'beach');
    await insert('b', 'A', [['blue', 90]]);
    await insert('hidden', 'B', [['red', 95]]);
    await run(`UPDATE albums SET shared_with = '["${VIEWER}"]' WHERE name = 'A'`);
    await run(`UPDATE albums SET shared_with = '[]' WHERE name = 'B'`);
  });

  it('returns photos with that color, most of it first', async () => {
    expect(await ids('/search?colors=red')).toEqual(['hidden', 'r70', 'rb', 'r30']);
    expect((await json('/search?colors=red')).total).toBe(4);
  });

  it('needs every picked color (AND)', async () => {
    expect(await ids('/search?colors=red,blue')).toEqual(['r70', 'rb']);
    expect(await ids('/search?colors=blue,red')).toEqual(['rb', 'r70']);
  });

  it('drops unknown and repeated names, and ignores case', async () => {
    expect(await ids('/search?colors=RED,red,mauve')).toEqual(await ids('/search?colors=red'));
  });

  it('only shows photos of albums the viewer can see', async () => {
    expect(await ids('/search?colors=red', VIEWER)).toEqual(['r70', 'rb', 'r30']);
    expect((await json('/search?colors=red', VIEWER)).total).toBe(3);
  });

  it('combines with text and with an album', async () => {
    expect((await ids('/search?colors=red&q=beach')).sort()).toEqual(['r30', 'rb']);
    expect(await ids('/search?colors=red&album=B')).toEqual(['hidden']);
  });

  it('keeps the other sorts', async () => {
    expect(await ids('/search?colors=red&sort=name')).toHaveLength(4);
  });

  it('an empty or unknown value is no color filter', async () => {
    expect((await json('/search?colors=mauve')).total).toBe(5);
  });
});
