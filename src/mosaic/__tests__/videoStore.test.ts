import { afterEach, describe, expect, it, vi } from 'vitest';
import { openVideoStore, removeVideoFiles } from '../videoStore';

afterEach(() => vi.unstubAllGlobals());

function storage(names: string[] = []) {
  const files = new Set(names);
  const writable = {};
  const root = {
    keys: async function* () {
      yield* [...files];
    },
    removeEntry: vi.fn(async (name: string) => void files.delete(name)),
    getFileHandle: vi.fn(async (name: string) => {
      files.add(name);
      return { createWritable: async () => writable, getFile: async () => new File(['abcd'], name) };
    }),
  };
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } });
  return { files, root, writable };
}

describe('video store', () => {
  it('writes a video to a new file of the browser storage, and removes older videos', async () => {
    const { files, writable } = storage(['pixdex-video-1.mp4', 'other.txt']);
    const store = (await openVideoStore())!;
    expect(store.writable).toBe(writable);
    expect([...files]).toEqual(['other.txt', expect.stringMatching(/^pixdex-video-\d+\.mp4$/)]);
    const blob = await store.read();
    expect([blob.type, blob.size]).toEqual(['video/mp4', 4]);
    await store.remove();
    expect([...files]).toEqual(['other.txt']);
  });

  it('removes the videos that it left', async () => {
    const { files } = storage(['pixdex-video-1.mp4', 'pixdex-video-2.mp4', 'other.txt']);
    await removeVideoFiles();
    expect([...files]).toEqual(['other.txt']);
  });

  it('gives nothing without a storage that it can write', async () => {
    vi.stubGlobal('navigator', {});
    await expect(openVideoStore()).resolves.toBeNull();
    await expect(removeVideoFiles()).resolves.toBeUndefined();
    const { root } = storage();
    root.getFileHandle.mockResolvedValue({} as never);
    await expect(openVideoStore()).resolves.toBeNull();
  });
});
