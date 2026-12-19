import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

const post = (body: unknown, token: string | null = env.INGEST_TOKEN) =>
  SELF.fetch('https://example.com/ingest/relink', {
    method: 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const insert = (id: string, source: string, path: string | null, driveFileId: string | null = null) =>
  env.DB.prepare(
    `INSERT INTO photos (id, content_hash, source, path, drive_file_id, filename, album, user_caption, model_provider, model_name, last_indexed)
     VALUES (?, ?, ?, ?, ?, 'f.jpg', 'Trip', 'mine', 'ollama', 'm', '2026-09-18T00:00:00.000Z')`
  )
    .bind(id, `h-${id}`, source, path, driveFileId)
    .run();

const row = (id: string) =>
  env.DB.prepare('SELECT source, path, drive_file_id, album, user_caption, content_hash FROM photos WHERE id = ?')
    .bind(id)
    .first<Record<string, string | null>>();

describe('POST /ingest/relink', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
    await insert('a', 'local', '/Volumes/T9/a.jpg');
    await insert('b', 'local', '/Volumes/T9/b.jpg');
    await insert('c', 'google_drive', null, 'old-drive-id');
    await insert('d', 'iphone', 'ph://d');
  });

  it('relinks a local photo by hash and clears its path', async () => {
    const res = await post({ items: [{ hash: 'h-a', driveFileId: 'drive-a' }] });
    expect(await res.json()).toEqual({ matched: 1, updated: 1, alreadyDrive: 0 });
    expect(await row('a')).toEqual({
      source: 'google_drive',
      path: null,
      drive_file_id: 'drive-a',
      album: 'Trip',
      user_caption: 'mine',
      content_hash: 'h-a',
    });
    expect((await row('b'))?.source).toBe('local');
  });

  it('dry run counts matches and writes nothing', async () => {
    const res = await post({ items: [{ hash: 'h-a', driveFileId: 'drive-a' }], dryRun: true });
    expect(await res.json()).toEqual({ matched: 1, updated: 0, alreadyDrive: 0 });
    expect((await row('a'))?.source).toBe('local');
  });

  it('ignores hashes that are not in the index', async () => {
    const res = await post({ items: [{ hash: 'h-none', driveFileId: 'x' }] });
    expect(await res.json()).toEqual({ matched: 0, updated: 0, alreadyDrive: 0 });
  });

  it('does not touch iphone or drive rows and counts the drive rows', async () => {
    const res = await post({
      items: [
        { hash: 'h-c', driveFileId: 'new-id' },
        { hash: 'h-d', driveFileId: 'new-id' },
      ],
    });
    expect(await res.json()).toEqual({ matched: 0, updated: 0, alreadyDrive: 1 });
    expect((await row('c'))?.drive_file_id).toBe('old-drive-id');
    expect((await row('d'))?.source).toBe('iphone');
  });

  it('rejects more than 100 items, an empty list and an empty Drive id', async () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ hash: `h${i}`, driveFileId: 'x' }));
    expect((await post({ items: many })).status).toBe(400);
    expect((await post({ items: [] })).status).toBe(400);
    expect((await post({ items: [{ hash: 'h-a', driveFileId: '' }] })).status).toBe(400);
  });

  it('requires the ingest token', async () => {
    expect((await post({ items: [{ hash: 'h-a', driveFileId: 'x' }] }, null)).status).toBe(401);
    expect((await post({ items: [{ hash: 'h-a', driveFileId: 'x' }] }, 'wrong')).status).toBe(401);
  });
});
