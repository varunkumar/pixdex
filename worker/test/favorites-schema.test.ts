import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { FAVOURITES_ALBUM, MAX_FAVORITES, isFavouritesAlbum } from '../src/db/favorites';

const columns = async (table: string) =>
  (await env.DB.prepare(`SELECT name FROM pragma_table_info('${table}') ORDER BY cid`).all<{ name: string }>()).results.map((r) => r.name);

describe('favourites schema', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM favorites').run();
  });

  it('creates favorites with its columns', async () => {
    expect(await columns('favorites')).toEqual(['user_email', 'photo_id', 'created_at']);
  });

  it('creates favorite_prefs with its columns', async () => {
    expect(await columns('favorite_prefs')).toEqual(['user_email', 'cover_photo_id', 'cover_framing']);
  });

  it('keeps one row for the same user and photo', async () => {
    const insert = () =>
      env.DB.prepare("INSERT OR IGNORE INTO favorites (user_email, photo_id, created_at) VALUES ('a@example.com', 'p1', '2026-01-01T00:00:00.000Z')").run();
    await insert();
    await insert();
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM favorites').first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it('names the reserved album and the cap', () => {
    expect(FAVOURITES_ALBUM).toBe('@favourites');
    expect(MAX_FAVORITES).toBe(2000);
    expect(isFavouritesAlbum('@favourites')).toBe(true);
    expect(isFavouritesAlbum('Kanha')).toBe(false);
    expect(isFavouritesAlbum(null)).toBe(false);
  });
});
