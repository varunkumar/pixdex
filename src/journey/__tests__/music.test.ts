import { describe, expect, it, vi } from 'vitest';
import type { SpanComposer } from '../../mosaic/music/composer';
import type { Sound } from '../../mosaic/music/synth';
import { createSoundCache } from '../music';

const sound = (n: number): Sound => ({ left: new Float32Array(n), right: new Float32Array(n) });
const fake = () => {
  const composer = { spans: vi.fn(async () => sound(4)), part: vi.fn(), show: vi.fn(), close: vi.fn() };
  return composer as unknown as SpanComposer & { spans: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
};
const spans = [{ start: 0, ms: 1000 }];

describe('createSoundCache', () => {
  it('composes ahead, and the video gets that sound without a second composition', async () => {
    const own = fake();
    const cache = createSoundCache(() => own);
    cache.prepare('serenity', spans, 1000);
    const later = fake();
    await expect(cache.get('serenity', spans, 1000, later)).resolves.toEqual(sound(4));
    expect(own.spans).toHaveBeenCalledTimes(1);
    expect(later.spans).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(own.close).toHaveBeenCalled());
  });

  it('composes again for other parts or another track', async () => {
    const cache = createSoundCache(fake);
    cache.prepare('serenity', spans, 1000);
    const later = fake();
    await cache.get('serenity', [{ start: 0, ms: 2000 }], 2000, later);
    expect(later.spans).toHaveBeenCalledWith('serenity', [{ start: 0, ms: 2000 }], 2000);
  });

  it('composes with the given composer when the early one failed', async () => {
    const broken = fake();
    broken.spans.mockRejectedValueOnce(new Error('no'));
    const cache = createSoundCache(() => broken);
    cache.prepare('serenity', spans, 1000);
    const later = fake();
    await expect(cache.get('serenity', spans, 1000, later)).resolves.toEqual(sound(4));
    expect(later.spans).toHaveBeenCalledTimes(1);
  });

  it('does not compose the same sound twice', () => {
    const own = fake();
    const cache = createSoundCache(() => own);
    cache.prepare('serenity', spans, 1000);
    cache.prepare('serenity', spans, 1000);
    expect(own.spans).toHaveBeenCalledTimes(1);
  });

  it('a browser that cannot start the worker composes at download time', async () => {
    const cache = createSoundCache(() => {
      throw new ReferenceError('Worker is not defined');
    });
    expect(() => cache.prepare('serenity', spans, 1000)).not.toThrow();
    const later = fake();
    await expect(cache.get('serenity', spans, 1000, later)).resolves.toEqual(sound(4));
    expect(later.spans).toHaveBeenCalledTimes(1);
  });
});
