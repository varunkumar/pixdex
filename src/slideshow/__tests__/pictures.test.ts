import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPhotoStore } from '../pictures';

let asked: string[];
beforeEach(() => {
  asked = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    return url.endsWith('bad')
      ? new Response('no', { status: 404 })
      : new Response(new Blob(['x'], { type: 'image/jpeg' }));
  });
  vi.stubGlobal('createImageBitmap', async () => ({ width: 400, height: 200, close: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

describe('createPhotoStore', () => {
  it('loads each picture once and knows its shape', async () => {
    const store = createPhotoStore(['/thumbnails/a', '/thumbnails/b']);
    expect(store.aspect(0)).toBeNull();
    await Promise.all([store.load(0), store.load(0)]);
    expect(asked).toEqual(['/api/thumbnails/a']);
    expect(store.aspect(0)).toBe(2);
    expect(store.failed(0)).toBe(false);
    await expect(store.bitmap(0)).resolves.toMatchObject({ width: 400 });
  });

  it('goes on after a failure, 12 at a time', async () => {
    const urls = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? '/thumbnails/bad' : `/thumbnails/${i}`));
    const store = createPhotoStore(urls);
    await Promise.all(urls.map((_, i) => store.load(i)));
    expect(urls.filter((_, i) => store.failed(i))).toHaveLength(10);
    expect(asked).toHaveLength(30);
  });
});
