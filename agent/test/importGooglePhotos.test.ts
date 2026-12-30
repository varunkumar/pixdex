import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mobileUploadsAlbum, importGooglePhotos, type ImportDeps } from '../src/google/importGooglePhotos';
import type { PickedItem } from '../src/google/picker';

const photo = (id: string, type = 'PHOTO'): PickedItem => ({
  id,
  type,
  filename: `IMG_${id}.HEIC`,
  baseUrl: `https://lh3.example/${id}`,
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'gphotos-test-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** The fake download writes the URL as the file bytes, so each URL has its own hash. */
function setup(items: PickedItem[], overrides: Partial<ImportDeps> = {}) {
  const picker = {
    listItems: vi.fn().mockResolvedValue(items),
    download: vi.fn(async (baseUrl: string, destination: string) => writeFile(destination, baseUrl)),
  };
  const processed = vi.fn().mockResolvedValue({});
  const checkHashes = vi.fn().mockResolvedValue(new Set<string>());
  const messages: string[] = [];
  const deps = {
    picker,
    cloudflareClient: { checkHashes },
    ollamaClient: {},
    config: {},
    stagingDir: dir,
    maxBytes: 1000,
    onProgress: (message: string) => messages.push(message),
    process: processed,
    readExif: vi.fn().mockResolvedValue({ dateTime: '2019-03-02T10:00:00' }),
    ...overrides,
  } as unknown as ImportDeps;
  return { deps, picker, processed, checkHashes, messages };
}

describe('mobileUploadsAlbum', () => {
  it('uses the capture year, else the current year', () => {
    expect(mobileUploadsAlbum('2019-03-02T10:00:00', new Date('2026-12-07'))).toBe('Mobile Uploads 2019');
    expect(mobileUploadsAlbum(undefined, new Date('2026-12-07'))).toBe('Mobile Uploads 2026');
  });
});

describe('importGooglePhotos', () => {
  it('indexes a photo and removes the staged file', async () => {
    const { deps, processed } = setup([photo('1')]);
    const staged = new Set<string>();
    const add = vi.spyOn(staged, 'add');
    deps.staged = staged;

    const result = await importGooglePhotos('s1', deps);

    expect(result).toEqual({ total: 1, indexed: 1, skipped: 0, failed: 0 });
    const [input] = processed.mock.calls[0];
    expect(input).toMatchObject({
      source: 'google_photos',
      sourcePath: 'gphotos://1',
      filename: 'IMG_1.HEIC',
      album: 'Mobile Uploads 2019',
    });
    expect(input.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(path.dirname(input.localPath)).toBe(dir);
    expect(path.basename(input.localPath)).toMatch(/^pixdex-drive-gphotos-[0-9a-f-]+\.jpg$/);
    expect(add).toHaveBeenCalledWith(input.localPath);
    expect(staged.size).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it('puts a photo without a date in the current year album', async () => {
    const { deps, processed } = setup([photo('1')], {
      readExif: vi.fn().mockResolvedValue({}),
      now: () => Date.UTC(2026, 5, 1),
    } as unknown as Partial<ImportDeps>);

    await importGooglePhotos('s1', deps);

    expect(processed.mock.calls[0][0].album).toBe('Mobile Uploads 2026');
  });

  it('uses the date of Google Photos, in local time, when the file has no date', async () => {
    const { deps, processed } = setup([{ ...photo('1'), createTime: '2015-07-01T08:30:15.500Z' }], {
      readExif: vi.fn().mockResolvedValue({}),
    } as unknown as Partial<ImportDeps>);

    await importGooglePhotos('s1', deps);

    const local = new Date('2015-07-01T08:30:15Z');
    const pad = (n: number) => String(n).padStart(2, '0');
    const expected = `2015-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}:15`;
    expect(processed.mock.calls[0][0]).toMatchObject({ album: 'Mobile Uploads 2015', fallbackDateTime: expected });
  });

  it('repairs a truncated JPEG before it indexes it, and keeps the hash of the downloaded bytes', async () => {
    const noise = Buffer.from(Array.from({ length: 200 * 200 * 3 }, (_, i) => (i * 7919) % 251));
    const whole = await sharp(noise, { raw: { width: 200, height: 200, channels: 3 } })
      .jpeg()
      .withExif({ IFD0: { Model: 'Test Camera' } })
      .toBuffer();
    const truncated = whole.subarray(0, Math.floor(whole.length * 0.8));
    const seen: { stats?: unknown; exif?: Buffer; hash?: string } = {};
    const { deps, picker, messages } = setup([photo('1')], {
      maxBytes: whole.length,
      process: vi.fn(async (input: { localPath: string; contentHash: string }) => {
        seen.stats = await sharp(input.localPath).stats();
        seen.exif = (await sharp(input.localPath).metadata()).exif;
        seen.hash = input.contentHash;
        return {};
      }),
    } as unknown as Partial<ImportDeps>);
    picker.download.mockImplementation(async (_url: string, destination: string) => writeFile(destination, truncated));

    expect(await importGooglePhotos('s1', deps)).toMatchObject({ indexed: 1, failed: 0 });
    expect(seen.stats).toBeDefined();
    expect(seen.exif?.includes('Test Camera')).toBe(true);
    expect(seen.hash).toBe(createHash('sha256').update(truncated).digest('hex'));
    expect(messages).toContain('Repaired a damaged JPEG: IMG_1.HEIC');
    expect(await readdir(dir)).toEqual([]);
  });

  // Noon UTC: the local date is the same in all time zones that this can run in.
  const taken = (id: string, day: string, type = 'PHOTO'): PickedItem => ({ ...photo(id, type), createTime: `${day}T11:00:00Z` });

  it('reports the newest capture date of the photos it handled', async () => {
    const { deps } = setup([taken('1', '2026-12-07'), taken('2', '2019-03-02'), taken('3', '2026-12-09', 'VIDEO')]);

    expect((await importGooglePhotos('s1', deps)).indexedThrough).toBe('2026-12-09');
  });

  it('reports no date at or after the oldest failed photo', async () => {
    const { deps, picker } = setup([taken('1', '2026-03-01'), taken('2', '2026-05-29'), taken('3', '2026-12-07')]);
    picker.download.mockImplementation(async (url: string, destination: string) => {
      if (url.endsWith('/2')) throw new Error('status 429');
      await writeFile(destination, url);
    });

    expect((await importGooglePhotos('s1', deps)).indexedThrough).toBe('2026-03-01');
  });

  it('skips a video without a download', async () => {
    const { deps, picker } = setup([photo('1', 'VIDEO')]);

    expect(await importGooglePhotos('s1', deps)).toEqual({ total: 1, indexed: 0, skipped: 1, failed: 0 });
    expect(picker.download).not.toHaveBeenCalled();
  });

  it('skips a known hash', async () => {
    const { deps, processed, checkHashes } = setup([photo('1')]);
    checkHashes.mockImplementation(async (hashes: string[]) => new Set(hashes));

    expect(await importGooglePhotos('s1', deps)).toEqual({ total: 1, indexed: 0, skipped: 1, failed: 0 });
    expect(processed).not.toHaveBeenCalled();
    expect(await readdir(dir)).toEqual([]);
  });

  it('skips the same bytes twice in one run', async () => {
    const { deps, processed } = setup([photo('1'), { ...photo('2'), baseUrl: 'https://lh3.example/1' }]);

    expect(await importGooglePhotos('s1', deps)).toEqual({ total: 2, indexed: 1, skipped: 1, failed: 0 });
    expect(processed).toHaveBeenCalledTimes(1);
  });

  it('counts a failed download and continues', async () => {
    const { deps, picker, messages } = setup([photo('1'), photo('2')]);
    picker.download.mockRejectedValueOnce(new Error('Google Photos download failed with status 403'));

    expect(await importGooglePhotos('s1', deps)).toEqual({ total: 2, indexed: 1, skipped: 0, failed: 1 });
    expect(messages.join('\n')).toMatch(/IMG_1\.HEIC.*403/);
    expect(await readdir(dir)).toEqual([]);
  });

  it('gives the capture time of a failed photo, on one line', async () => {
    const { deps, processed, messages } = setup([{ ...photo('1'), createTime: '2026-05-29T10:02:11.5Z' }]);
    processed.mockRejectedValue(new Error('premature end of JPEG image\nload error\n'));
    deps.now = () => Date.UTC(2026, 0, 1);

    await importGooglePhotos('s1', deps);

    expect(messages[0]).toBe(
      'Failed: IMG_1.HEIC | taken 2026-05-29 10:02 UTC (premature end of JPEG image load error) after 0s | 1/1 done (100%)'
    );
  });

  it('removes the file when indexing throws', async () => {
    const { deps, processed } = setup([photo('1')]);
    processed.mockRejectedValue(new Error('Ollama is down'));

    expect(await importGooglePhotos('s1', deps)).toEqual({ total: 1, indexed: 0, skipped: 0, failed: 1 });
    expect(await readdir(dir)).toEqual([]);
  });

  it('lists the session again after 45 minutes and uses the new URL', async () => {
    let time = Date.UTC(2026, 0, 1);
    const { deps, picker, processed } = setup([photo('1'), photo('2')]);
    picker.listItems
      .mockResolvedValueOnce([photo('1'), photo('2')])
      .mockResolvedValueOnce([photo('1'), { ...photo('2'), baseUrl: 'https://lh3.example/2-new' }]);
    processed.mockImplementation(async () => {
      time += 46 * 60 * 1000;
      return {};
    });
    deps.now = () => time;

    await importGooglePhotos('s1', deps);

    expect(picker.listItems).toHaveBeenCalledTimes(2);
    expect(picker.download.mock.calls.map((call) => call[0])).toEqual([
      'https://lh3.example/1',
      'https://lh3.example/2-new',
    ]);
  });

  it('indexes INDEX_PARALLEL photos at a time and tracks each file on disk', async () => {
    const staged = new Set<string>();
    const { deps, processed } = setup([photo('1'), photo('2'), photo('3')], {
      config: { INDEX_PARALLEL: 2 },
      staged,
    } as unknown as Partial<ImportDeps>);
    const waiting: Array<() => void> = [];
    processed.mockImplementation(() => new Promise((resolve) => waiting.push(() => resolve({}))));

    const run = importGooglePhotos('s1', deps);

    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    expect(staged.size).toBe(2);
    expect(await readdir(dir)).toHaveLength(2);
    waiting[0]();
    await vi.waitFor(() => expect(waiting).toHaveLength(3));
    waiting[1]();
    waiting[2]();
    expect(await run).toEqual({ total: 3, indexed: 3, skipped: 0, failed: 0 });
    expect(staged.size).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it('lists the session again once when two photos need new URLs together', async () => {
    let time = Date.UTC(2026, 0, 1);
    const items = [photo('1'), photo('2')];
    const fresh = items.map((item) => ({ ...item, baseUrl: `${item.baseUrl}-new` }));
    const { deps, picker } = setup(items, { config: { INDEX_PARALLEL: 2 } } as unknown as Partial<ImportDeps>);
    picker.listItems
      .mockImplementationOnce(async () => {
        time += 46 * 60 * 1000;
        return items;
      })
      .mockResolvedValue(fresh);
    deps.now = () => time;

    await importGooglePhotos('s1', deps);

    expect(picker.listItems).toHaveBeenCalledTimes(2);
    expect(picker.download.mock.calls.map((call) => call[0]).sort()).toEqual(fresh.map((item) => item.baseUrl));
  });

  it('logs each photo like the Drive indexer, with the count, rate and ETA', async () => {
    let time = Date.UTC(2026, 0, 1);
    const { deps, processed, messages } = setup([photo('1'), photo('2'), photo('3', 'VIDEO'), photo('4')]);
    processed.mockImplementation(async () => {
      time += 30_000;
      return { exif: 0, analyze: 21_000, faces: 500 };
    });
    deps.now = () => time;

    await importGooglePhotos('s1', deps);

    expect(messages).toEqual([
      'Indexed: IMG_1.HEIC | album Mobile Uploads 2019 | 0.0 MB | download 0s, index 30s, total 30s | analyze 21.0s faces 0.5s | #1 | 1/4 done (25%), 2.0 photos/min, ETA <= 1m30s',
      'Indexed: IMG_2.HEIC | album Mobile Uploads 2019 | 0.0 MB | download 0s, index 30s, total 30s | analyze 21.0s faces 0.5s | #2 | 2/4 done (50%), 2.0 photos/min, ETA <= 1m00s',
      'Skipping video: IMG_3.HEIC | 3/4 done (75%)',
      'Indexed: IMG_4.HEIC | album Mobile Uploads 2019 | 0.0 MB | download 0s, index 30s, total 30s | analyze 21.0s faces 0.5s | #3 | 4/4 done (100%), 2.0 photos/min',
      'Summary: 3 indexed, 1 skipped, 0 failed | 2.0 photos/min overall, 2.0 last 3 | 0 queued of 4 found | elapsed 1m30s',
    ]);
  });

  it('gives the reason for each skipped photo', async () => {
    const { deps, checkHashes, messages } = setup([photo('1'), { ...photo('2'), baseUrl: 'https://lh3.example/1' }]);
    checkHashes.mockImplementation(async (hashes: string[]) => new Set(hashes));

    await importGooglePhotos('s1', deps);

    expect(messages[0]).toBe('Skipping already-indexed: IMG_1.HEIC | 1/2 done (50%)');
    expect(messages[1]).toBe('Skipping duplicate content in this run: IMG_2.HEIC | 2/2 done (100%)');
  });

  it('writes a Progress line every 5 minutes', async () => {
    let time = Date.UTC(2026, 0, 1);
    const { deps, processed, messages } = setup([photo('1'), photo('2')]);
    processed.mockImplementation(async () => {
      time += 6 * 60 * 1000;
      return {};
    });
    deps.now = () => time;

    await importGooglePhotos('s1', deps);

    expect(messages).toContain(
      'Progress: 1 indexed, 0 skipped, 0 failed | 0.2 photos/min overall, 0.2 last 1 | 1 queued of 2 found | elapsed 6m00s | ETA <= 6m00s'
    );
  });
});
