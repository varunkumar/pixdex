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
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({ drawImage() {} });
      convertToBlob = async () => new Blob(['s'], { type: 'image/jpeg' });
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('createPhotoStore', () => {
  it('loads each picture once and knows its shape', async () => {
    const store = createPhotoStore(['/thumbnails/a', '/thumbnails/b'], ['a', 'b']);
    expect(store.aspect(0)).toBeNull();
    await Promise.all([store.load(0), store.load(0)]);
    expect(asked).toEqual(['/api/thumbnails/a']);
    expect(store.aspect(0)).toBe(2);
    expect(store.failed(0)).toBe(false);
    await expect(store.bitmap(0, 1024)).resolves.toMatchObject({ width: 400 });
  });

  it('goes on after a failure, 12 at a time', async () => {
    const urls = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? '/thumbnails/bad' : `/thumbnails/${i}`));
    const store = createPhotoStore(urls, urls);
    await Promise.all(urls.map((_, i) => store.load(i)));
    expect(urls.filter((_, i) => store.failed(i))).toHaveLength(10);
    expect(asked).toHaveLength(30);
  });

  it('gets an original once and then gives its picture', async () => {
    const store = createPhotoStore(['/thumbnails/a'], ['p 1']);
    await store.load(0);
    expect(store.sharp(0)).toBe(false);
    await expect(Promise.all([store.sharpen(0), store.sharpen(0)])).resolves.toEqual([true, true]);
    expect(asked).toEqual(['/api/thumbnails/a', '/api/originals/p%201']);
    expect(store.sharp(0)).toBe(true);
    expect(store.aspect(0)).toBe(2); // the shape stays, so no card jumps
  });

  it('keeps the thumbnail when an original fails, 2 originals at a time', async () => {
    let running = 0;
    let most = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      most = Math.max(most, ++running);
      await new Promise((next) => setTimeout(next, 1));
      running--;
      return url.endsWith('/originals/gone') ? new Response('no', { status: 502 }) : new Response(new Blob(['x'], { type: 'image/jpeg' }));
    });
    const ids = ['gone', 'b', 'c', 'd', 'e'];
    const store = createPhotoStore(ids.map((id) => `/thumbnails/${id}`), ids);
    await store.load(0);
    const got = await Promise.all(ids.map((_, i) => store.sharpen(i)));
    expect(got).toEqual([false, true, true, true, true]);
    expect(store.sharpFailed(0)).toBe(true);
    expect(store.failed(0)).toBe(false);
    expect(most).toBe(2);
  });
});
