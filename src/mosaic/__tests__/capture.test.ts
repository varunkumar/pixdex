import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileName, PICTURE_PX, saveBlob, takePicture, type FrameSource } from '../capture';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const source = (convert: () => Promise<Blob>) => {
  const order: string[] = [];
  const made: FrameSource = {
    canvas: {
      convertToBlob: vi.fn((options) => {
        order.push(`convert ${options.type}`);
        return convert();
      }),
    } as unknown as OffscreenCanvas,
    draw: (t) => void order.push(`draw ${t}`),
    destroy: () => void order.push('destroy'),
  };
  return { made, order };
};

describe('mosaic capture', () => {
  it('uses the picture size of the design', () => {
    expect(PICTURE_PX).toBe(4000);
  });

  it('names a file by the local date and time', () => {
    expect(fileName('png', new Date(2026, 10, 29, 4, 5, 6))).toBe('pixdex-mosaic-2026-11-29-040506.png');
    expect(fileName('mp4', new Date(2026, 0, 2, 23, 59, 0))).toBe('pixdex-mosaic-2026-01-02-235900.mp4');
  });

  it('saves a file through a link, and frees its address later', () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:1');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(`${this.getAttribute('href')} ${this.download}`);
    });
    const blob = new Blob(['x']);
    saveBlob(blob, 'a.png');
    expect(create).toHaveBeenCalledWith(blob);
    expect(clicked).toEqual(['blob:1 a.png']);
    vi.advanceTimersByTime(60_000);
    expect(revoke).toHaveBeenCalledWith('blob:1');
  });

  it('draws the moment, then reads a PNG, then frees the source', async () => {
    const blob = new Blob(['x']);
    const { made, order } = source(() => Promise.resolve(blob));
    await expect(takePicture(made, 8100)).resolves.toBe(blob);
    expect(order).toEqual(['draw 8100', 'convert image/png', 'destroy']);
  });

  it('frees the source also when the picture fails', async () => {
    const { made, order } = source(() => Promise.reject(new Error('no memory')));
    await expect(takePicture(made, 0)).rejects.toThrow('no memory');
    expect(order[order.length - 1]).toBe('destroy');
  });
});

describe('fileName with a prefix', () => {
  it('names the file after the show', () => {
    expect(fileName('mp4', new Date(2026, 0, 2, 3, 4, 5), 'pixdex-galaxy')).toBe('pixdex-galaxy-2026-01-02-030405.mp4');
  });
});
