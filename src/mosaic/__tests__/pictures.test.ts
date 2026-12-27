import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SerializedFace } from '../../types/api';
import { inParallel, loadFaceBitmap, loadPortrait, loadTile, PARALLEL, TILE_PX } from '../pictures';

const never = () => new AbortController().signal;
const later = () => new Promise((resolve) => setTimeout(resolve, 1));

describe('inParallel', () => {
  it('runs every item, at most the limit at once', async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await inParallel([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3, never(), async (item) => {
      most = Math.max(most, ++running);
      await later();
      running--;
      done.push(item);
    });
    expect(most).toBe(3);
    expect(done.sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('goes on after a failed item', async () => {
    const done: number[] = [];
    await inParallel([0, 1, 2, 3], 1, never(), async (item) => {
      if (item === 1) throw new Error('no picture');
      done.push(item);
    });
    expect(done).toEqual([0, 2, 3]);
  });

  it('starts no new item after an abort', async () => {
    const abort = new AbortController();
    const started: number[] = [];
    await inParallel([0, 1, 2, 3], 1, abort.signal, async (item) => {
      started.push(item);
      if (item === 1) abort.abort();
    });
    expect(started).toEqual([0, 1]);
  });
});

describe('picture loading', () => {
  const drawn: unknown[][] = [];
  const sources: string[] = [];
  const bitmaps: unknown[][] = [];

  beforeEach(() => {
    drawn.length = sources.length = bitmaps.length = 0;
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 400;
        naturalHeight = 300;
        set src(value: string) {
          if (value) sources.push(value);
        }
        decode = () => (sources[sources.length - 1].includes('broken') ? Promise.reject(new Error('decode')) : Promise.resolve());
      }
    );
    vi.stubGlobal('createImageBitmap', async (...args: unknown[]) => {
      bitmaps.push(args.slice(1));
      return { close: vi.fn() };
    });
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(readonly width: number, readonly height: number) {}
        getContext = () => ({
          drawImage: (...args: unknown[]) => drawn.push(args.slice(1)),
          getImageData: () => {
            const data = new Uint8ClampedArray(this.width * this.height * 4);
            for (let i = 0; i < data.length; i += 4) data.set([10, 20, 30, 255], i);
            return { data };
          },
        });
      }
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('uses the limits of the design', () => {
    expect([TILE_PX, PARALLEL]).toEqual([128, 12]);
  });

  it('cuts the square centre of a thumbnail to 128 px, with its average colour', async () => {
    const tile = await loadTile('/thumbnails/h1', never());
    expect(sources).toEqual(['/api/thumbnails/h1']);
    expect(bitmaps).toEqual([[50, 0, 300, 300, { resizeWidth: 128, resizeHeight: 128, resizeQuality: 'high' }]]);
    expect(tile.color).toEqual({ mean: [10, 20, 30], main: [{ rgb: [10, 20, 30], share: 1 }] });
  });

  it('fails for a broken picture and for an aborted load', async () => {
    await expect(loadTile('/thumbnails/broken', never())).rejects.toThrow();
    const abort = new AbortController();
    abort.abort();
    await expect(loadTile('/thumbnails/h1', abort.signal)).rejects.toThrow();
    expect(bitmaps).toEqual([]);
  });

  const cover = {
    thumbnailUrl: '/thumbnails/cover',
    cropUrl: '/faces/f1/crop',
    bbox: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 },
  } as SerializedFace;

  it('reads the portrait from the whole face crop', async () => {
    const colors = await loadPortrait(cover, 40, never());
    expect(sources).toEqual(['/api/faces/f1/crop']);
    expect(drawn).toEqual([[0, 0, 400, 300, 0, 0, 40, 40]]);
    expect(colors).toHaveLength(1600);
  });

  it('cuts the portrait from the thumbnail without a face crop', async () => {
    await loadPortrait({ ...cover, cropUrl: null }, 40, never());
    expect(sources).toEqual(['/api/thumbnails/cover']);
    expect(drawn).toEqual([[136, 86, 128, 128, 0, 0, 40, 40]]);
  });
});

describe('loadFaceBitmap', () => {
  const cuts: unknown[][] = [];
  beforeEach(() => {
    cuts.length = 0;
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 400;
        naturalHeight = 300;
        src = '';
        decode = async () => {};
      }
    );
    vi.stubGlobal('createImageBitmap', async (_image: unknown, ...rest: unknown[]) => {
      cuts.push(rest);
      return { close: vi.fn() };
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const resize = { resizeWidth: TILE_PX, resizeHeight: TILE_PX, resizeQuality: 'high' };
  const cover = { bbox: { x: 0.4, y: 0.3, w: 0.2, h: 0.2 }, thumbnailUrl: '/thumbnails/h' } as SerializedFace;

  it('takes the centre of the face crop', async () => {
    await loadFaceBitmap({ ...cover, cropUrl: '/faces/f/crop' }, never());
    expect(cuts[0]).toEqual([50, 0, 300, 300, resize]);
  });

  it('cuts the face out of the thumbnail without a crop', async () => {
    await loadFaceBitmap(cover, never());
    const [x, y, width, height] = cuts[0] as number[];
    expect(width).toBe(height);
    expect(width).toBeLessThan(300);
    expect(x + width / 2).toBeCloseTo(200, -1);
    expect(y + height / 2).toBeCloseTo(120, -1);
  });
});
