import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameSource } from '../capture';
import { makeVideo, VIDEO_FPS } from '../video';

const library = vi.hoisted(() => ({
  log: [] as string[],
  add: vi.fn(),
  tracks: [] as unknown[][],
  audio: [] as number[],
  canAudio: vi.fn(),
  format: [] as unknown[],
  openStore: vi.fn(),
  buffer: new ArrayBuffer(8) as ArrayBuffer,
}));
vi.mock('mediabunny', () => ({
  Quality: class {
    constructor(public options: unknown) {}
  },
  Mp4OutputFormat: class {
    constructor(options: unknown) {
      library.format.push(options);
    }
  },
  StreamTarget: class {
    constructor(
      public writable: unknown,
      public options: unknown
    ) {}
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
  canEncodeAudio: library.canAudio,
  AudioBufferSource: class {
    constructor(public config: unknown) {}
    add = async (buffer: { length: number }) => void library.audio.push(buffer.length);
  },
  Output: class {
    addAudioTrack = () => void library.log.push('audio track');
    addVideoTrack = (_track: unknown, metadata: { frameRate: number }) => void library.log.push(`track ${metadata.frameRate}`);
    start = async () => void library.log.push('start');
    finalize = async () => void library.log.push('finalize');
    cancel = async () => void library.log.push('cancel');
  },
}));

vi.mock('../videoStore', () => ({ openVideoStore: library.openStore }));

const choice = { width: 2160, height: 2160, bitrate: 24_000_000, codec: 'avc1.640034' };
let drawn: number[];
let destroyed: number;
const source: FrameSource = {
  canvas: {} as OffscreenCanvas,
  draw: (t) => void drawn.push(t),
  destroy: () => void destroyed++,
};
const make = (o: Partial<Parameters<typeof makeVideo>[0]> = {}) =>
  makeVideo({ source, faces: 3, holds: 5000, choice, signal: new AbortController().signal, onProgress: () => {}, ...o });

beforeEach(() => {
  library.log = [];
  library.tracks = [];
  library.add.mockReset().mockResolvedValue(undefined);
  library.audio = [];
  library.format = [];
  library.openStore.mockReset().mockResolvedValue(null);
  library.canAudio.mockReset().mockResolvedValue(true);
  vi.stubGlobal(
    'AudioBuffer',
    class {
      length: number;
      constructor(o: { length: number }) {
        this.length = o.length;
      }
      copyToChannel() {}
    }
  );
  drawn = [];
  destroyed = 0;
});

describe('mosaic video', () => {
  it('encodes H.264 at 60 frames each second', async () => {
    const { blob, silent } = await make();
    expect(silent).toBe(false);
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

  it('prepares each frame before it draws it', async () => {
    const log: string[] = [];
    await make({
      source: {
        canvas: {} as OffscreenCanvas,
        prepare: async (t) => void log.push(`p${Math.round(t)}`),
        draw: (t) => void log.push(`d${Math.round(t)}`),
        destroy: () => {},
      },
      faces: 1,
      holds: 0,
    });
    expect(log.slice(0, 4)).toEqual(['p0', 'd0', 'p17', 'd17']);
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

  it('takes the time for each person', async () => {
    await make({ faces: 1, holds: 3000 });
    expect(drawn).toHaveLength(330);
  });

  it('adds the whole sound in pieces of one second', async () => {
    const sound = async () => ({ left: new Float32Array(2.5 * 44100), right: new Float32Array(2.5 * 44100) });
    const result = await make({ faces: 1, holds: 3000, sound });
    expect(result.silent).toBe(false);
    expect(library.log).toEqual(['track 60', 'audio track', 'start', 'finalize']);
    expect(library.audio).toEqual([44100, 44100, 22050]);
  });

  it('makes a silent video if the browser cannot encode AAC', async () => {
    library.canAudio.mockResolvedValue(false);
    const sound = vi.fn();
    const result = await make({ faces: 1, holds: 3000, sound });
    expect(result.silent).toBe(true);
    expect(sound).not.toHaveBeenCalled();
    expect(library.log).not.toContain('audio track');
  });

  it('takes a different time for each person', async () => {
    await make({ faces: 2, holds: [3000, 4000] });
    expect(drawn).toHaveLength(690);
  });

  const newStore = () => ({ writable: {}, read: vi.fn(async () => new Blob(['file'])), remove: vi.fn(async () => {}) });

  it('writes the file to storage as it goes, and not to memory', async () => {
    const store = newStore();
    library.openStore.mockResolvedValue(store);
    const { blob } = await make({ faces: 1, holds: 3000 });
    expect(library.format).toEqual([{ fastStart: false }]);
    expect(blob.size).toBe(4);
    expect(store.remove).not.toHaveBeenCalled();
  });

  it('keeps the file in memory without storage', async () => {
    await make({ faces: 1, holds: 3000 });
    expect(library.format).toEqual([{ fastStart: 'in-memory' }]);
  });

  it('removes the stored file after a cancel or a fault', async () => {
    const store = newStore();
    library.openStore.mockResolvedValue(store);
    library.add.mockRejectedValue(new Error('encoder'));
    await expect(make()).rejects.toThrow('encoder');
    expect(store.remove).toHaveBeenCalled();
  });

  it('waits after each frame when a pause is given', async () => {
    const pause = vi.fn(() => new Promise<void>(() => {}));
    void make({ pause });
    await new Promise((done) => setTimeout(done, 10));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(drawn).toEqual([0]);
  });
});
