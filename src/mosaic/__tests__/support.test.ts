import { afterEach, describe, expect, it, vi } from 'vitest';
import { VIDEO_CHOICES, videoChoice, WIDE_CHOICES } from '../support';

afterEach(() => vi.unstubAllGlobals());

const encoder = (sizes: number[]) => {
  const isConfigSupported = vi.fn(async (config: { width: number }) => ({ supported: sizes.includes(config.width) }));
  vi.stubGlobal('VideoEncoder', { isConfigSupported });
  return isConfigSupported;
};

describe('video support', () => {
  it('uses the sizes of the design', () => {
    expect(VIDEO_CHOICES.map((c) => [c.width, c.height, c.bitrate, c.codec])).toEqual([
      [2160, 2160, 24_000_000, 'avc1.640034'],
      [1080, 1080, 10_000_000, 'avc1.64002a'],
    ]);
    expect(WIDE_CHOICES.map((c) => [c.width, c.height, c.bitrate, c.codec])).toEqual([
      [3840, 2160, 24_000_000, 'avc1.640034'],
      [1920, 1080, 10_000_000, 'avc1.64002a'],
    ]);
  });

  it('takes the largest size that the browser encodes at 60 frames each second', async () => {
    const asked = encoder([2160, 1080]);
    await expect(videoChoice()).resolves.toMatchObject({ width: 2160 });
    expect(asked).toHaveBeenCalledWith({ codec: 'avc1.640034', width: 2160, height: 2160, bitrate: 24_000_000, framerate: 60 });
    encoder([1080]);
    await expect(videoChoice()).resolves.toMatchObject({ width: 1080 });
    encoder([3840]);
    await expect(videoChoice(WIDE_CHOICES)).resolves.toMatchObject({ width: 3840, height: 2160 });
  });

  it('gives nothing without H.264 encoding', async () => {
    encoder([]);
    await expect(videoChoice()).resolves.toBeNull();
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: () => Promise.reject(new TypeError('bad')),
    });
    await expect(videoChoice()).resolves.toBeNull();
    vi.stubGlobal('VideoEncoder', undefined);
    await expect(videoChoice()).resolves.toBeNull();
  });
});
