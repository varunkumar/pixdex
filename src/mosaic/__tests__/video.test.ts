import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameSource } from '../capture';
import { makeVideo, VIDEO_FPS } from '../video';

const library = vi.hoisted(() => ({
  log: [] as string[],
  add: vi.fn(),
  tracks: [] as unknown[][],
  buffer: new ArrayBuffer(8) as ArrayBuffer,
}));
vi.mock('mediabunny', () => ({
  Quality: class {
    constructor(public options: unknown) {}
  },
  Mp4OutputFormat: class {
    constructor(public options: unknown) {}
  },
  BufferTarget: class {
    buffer = library.buffer;
  },
  CanvasSource: class {
    constructor(...args: unknown[]) {
      library.tracks.push(args);
    }
    add = library.add;
  },
  Output: class {
    addVideoTrack = (_track: unknown, metadata: { frameRate: number }) => void library.log.push(`track ${metadata.frameRate}`);
    start = async () => void library.log.push('start');
    finalize = async () => void library.log.push('finalize');
    cancel = async () => void library.log.push('cancel');
  },
}));

const choice = { size: 2160, bitrate: 24_000_000, codec: 'avc1.640034' };
let drawn: number[];
let destroyed: number;
const source: FrameSource = {
  canvas: {} as OffscreenCanvas,
  draw: (t) => void drawn.push(t),
  destroy: () => void destroyed++,
};
const make = (o: { faces?: number; signal?: AbortSignal; onProgress?: (share: number) => void } = {}) =>
  makeVideo({ source, faces: 3, choice, signal: new AbortController().signal, onProgress: () => {}, ...o });

beforeEach(() => {
  library.log = [];
  library.tracks = [];
  library.add.mockReset().mockResolvedValue(undefined);
  drawn = [];
  destroyed = 0;
});

describe('mosaic video', () => {
  it('encodes H.264 at 60 frames each second', async () => {
    const blob = await make();
    expect(VIDEO_FPS).toBe(60);
    expect(blob.type).toBe('video/mp4');
    expect(blob.size).toBe(8);
    expect(library.tracks[0][0]).toBe(source.canvas);
    expect(library.tracks[0][1]).toMatchObject({
      codec: 'avc',
      fullCodecString: 'avc1.640034',
      quality: { options: { bitrate: 24_000_000 } },
    });
    expect(library.log).toEqual(['track 60', 'start', 'finalize']);
    expect(destroyed).toBe(1);
  });

  it('draws the intro and each face once, one frame at a time', async () => {
    const shares: number[] = [];
    await make({ onProgress: (share) => shares.push(share) });
    expect(drawn).toHaveLength(1290);
    expect(drawn[0]).toBe(0);
    expect(drawn[600]).toBe(10000);
    expect(drawn[1289]).toBeLessThan(21500);
    expect(library.add.mock.calls[600]).toEqual([10, 1 / 60]);
    expect(shares[shares.length - 1]).toBe(1);
  });

  it('waits for the encoder before the next frame', async () => {
    library.add.mockReturnValue(new Promise(() => {}));
    void make();
    await new Promise((done) => setTimeout(done, 10));
    expect(drawn).toEqual([0]);
  });

  it('stops on cancel, with no file', async () => {
    const abort = new AbortController();
    library.add.mockImplementation(async () => {
      if (drawn.length === 10) abort.abort();
    });
    await expect(make({ signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(drawn).toHaveLength(10);
    expect(library.log).toContain('cancel');
    expect(library.log).not.toContain('finalize');
    expect(destroyed).toBe(1);
  });

  it('cancels the output when the encoder fails', async () => {
    library.add.mockRejectedValue(new Error('encoder'));
    await expect(make()).rejects.toThrow('encoder');
    expect(library.log).toContain('cancel');
    expect(destroyed).toBe(1);
  });
});
