import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameSource } from '../capture';
import { makeVideo } from '../video';

const library = vi.hoisted(() => ({
  log: [] as string[],
  add: vi.fn(),
  tracks: [] as unknown[][],
  audio: [] as number[],
  canAudio: vi.fn(),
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

const choice = { size: 2160, fps: 60, bitrate: 24_000_000, codec: 'avc1.640034' };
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

  it('draws and sends the frame rate of the choice', async () => {
    const sound = async () => ({ left: new Float32Array(2.5 * 44100), right: new Float32Array(2.5 * 44100) });
    await make({ faces: 1, holds: 3000, sound, choice: { ...choice, size: 1080, fps: 30 } });
    expect(drawn).toHaveLength(165);
    expect(drawn[30]).toBe(1000);
    expect(library.add.mock.calls[30]).toEqual([1, 1 / 30]);
    expect(library.log[0]).toBe('track 30');
    expect(library.audio).toEqual([44100, 44100, 22050]);
  });
});
