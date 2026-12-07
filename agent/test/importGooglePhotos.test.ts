import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { googlePhotosAlbum, importGooglePhotos, type ImportDeps } from '../src/google/importGooglePhotos';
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

describe('googlePhotosAlbum', () => {
  it('uses the capture year, else the current year', () => {
    expect(googlePhotosAlbum('2019-03-02T10:00:00', new Date('2026-12-07'))).toBe('Google Photos 2019');
    expect(googlePhotosAlbum(undefined, new Date('2026-12-07'))).toBe('Google Photos 2026');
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
      album: 'Google Photos 2019',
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

    expect(processed.mock.calls[0][0].album).toBe('Google Photos 2026');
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
    processed.mockImplementation(() => new Promise<void>((resolve) => waiting.push(resolve)));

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
});
