import { describe, expect, it, vi } from 'vitest';
import type { DriveImageRef } from '../src/google/driveFiles';
import { relinkImages, parseRelinkArgs } from '../src/google/relinkDrive';

const img = (n: number, album: string, sha256: string | undefined = `h${n}`): DriveImageRef => ({
  id: `drive${n}`,
  name: `p${n}.jpg`,
  mimeType: 'image/jpeg',
  sha256,
  folderPath: ['Root', album, 'Processed'],
});

function setup(results?: (items: { hash: string; driveFileId: string }[]) => { matched: number; updated: number; alreadyDrive: number }) {
  const relinkPhotos = vi.fn(async (items: { hash: string; driveFileId: string }[], dryRun: boolean) => {
    const r = results ? results(items) : { matched: items.length, updated: dryRun ? 0 : items.length, alreadyDrive: 0 };
    return dryRun ? { ...r, updated: 0 } : r;
  });
  const saveRecord = vi.fn(async () => '/tmp/relink.json');
  return { relinkPhotos, saveRecord, deps: { cloudflareClient: { relinkPhotos }, saveRecord, onProgress: vi.fn() } };
}

describe('relinkImages', () => {
  it('sends hash and Drive file id in batches of 100', async () => {
    const images = Array.from({ length: 250 }, (_, i) => img(i, 'A'));
    const { relinkPhotos, deps } = setup();
    const result = await relinkImages(images, { ...deps, apply: true });
    expect(relinkPhotos.mock.calls.map((c) => c[0].length)).toEqual([100, 100, 50]);
    expect(relinkPhotos.mock.calls[0][0][0]).toEqual({ hash: 'h0', driveFileId: 'drive0' });
    expect(result).toMatchObject({ driveFiles: 250, matched: 250, updated: 250 });
  });

  it('is a dry run by default: sends dryRun true and writes no record', async () => {
    const { relinkPhotos, saveRecord, deps } = setup();
    const result = await relinkImages([img(1, 'A')], deps);
    expect(relinkPhotos).toHaveBeenCalledWith([{ hash: 'h1', driveFileId: 'drive1' }], true);
    expect(saveRecord).not.toHaveBeenCalled();
    expect(result).toMatchObject({ matched: 1, updated: 0 });
  });

  it('limits the run to the named albums', async () => {
    const { relinkPhotos, deps } = setup();
    const result = await relinkImages([img(1, 'A'), img(2, 'B'), img(3, 'C')], { ...deps, albums: ['A', 'C'] });
    expect(relinkPhotos.mock.calls[0][0].map((i) => i.hash)).toEqual(['h1', 'h3']);
    expect(result.driveFiles).toBe(2);
    expect(result.missingAlbums).toEqual([]);
  });

  it('reports a named album that has no Drive file', async () => {
    const { deps } = setup();
    const result = await relinkImages([img(1, 'A')], { ...deps, albums: ['A', 'Nope'] });
    expect(result.missingAlbums).toEqual(['Nope']);
  });

  it('skips files without a Drive checksum and counts them', async () => {
    const { relinkPhotos, deps } = setup();
    const result = await relinkImages([img(1, 'A'), { ...img(2, 'A'), sha256: undefined }], deps);
    expect(relinkPhotos.mock.calls[0][0]).toHaveLength(1);
    expect(result.noChecksum).toBe(1);
  });

  it('sends each hash once when a file is in Drive twice', async () => {
    const { relinkPhotos, deps } = setup();
    await relinkImages([img(1, 'A'), { ...img(2, 'A'), sha256: 'h1' }], deps);
    expect(relinkPhotos.mock.calls[0][0]).toEqual([{ hash: 'h1', driveFileId: 'drive1' }]);
  });

  it('writes the relink record before the first write', async () => {
    const order: string[] = [];
    const { relinkPhotos, saveRecord, deps } = setup();
    saveRecord.mockImplementation(async () => {
      order.push('record');
      return '/tmp/relink.json';
    });
    relinkPhotos.mockImplementation(async (items) => {
      order.push('write');
      return { matched: items.length, updated: items.length, alreadyDrive: 0 };
    });
    await relinkImages([img(1, 'A')], { ...deps, apply: true });
    expect(order).toEqual(['record', 'write']);
    expect(saveRecord).toHaveBeenCalledWith([{ hash: 'h1', driveFileId: 'drive1' }]);
  });

  it('counts photos that are not in the index and photos already from Drive', async () => {
    const { deps } = setup((items) => ({ matched: 1, updated: 1, alreadyDrive: 1 }));
    const result = await relinkImages([img(1, 'A'), img(2, 'A'), img(3, 'A')], { ...deps, apply: true });
    expect(result).toMatchObject({ matched: 1, updated: 1, alreadyDrive: 1, notInIndex: 1 });
  });
});

describe('parseRelinkArgs', () => {
  it('reads folder, exclude, album and apply', () => {
    expect(parseRelinkArgs(['--folder', 'abc1234567890', '--exclude', 'video', '--album', 'A', '--album', 'B', '--apply'])).toEqual({
      folder: 'abc1234567890',
      exclude: ['video'],
      albums: ['A', 'B'],
      apply: true,
    });
  });
  it('needs exactly one folder and rejects unknown flags', () => {
    expect(parseRelinkArgs([]).error).toMatch(/--folder/);
    expect(parseRelinkArgs(['--folder', 'abc1234567890', '--folder', 'def1234567890']).error).toMatch(/one --folder/i);
    expect(parseRelinkArgs(['--folder', 'abc1234567890', '--nope']).error).toMatch(/Unknown argument/);
  });
});
