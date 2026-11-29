import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayer } from '../../player';
import { holdStart, INTRO_MS } from '../../timeline';
import type { Composer } from '../composer';
import type { Part } from '../score';
import { createSoundtrack, SYNC_MS } from '../soundtrack';
import type { TrackId } from '../tracks';

interface Source {
  buffer: { name: string } | null;
  started: [number, number] | null;
  stopped: boolean;
}
let sources: Source[];
let context: { currentTime: number; state: string; resume: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> } | null;
let requests: [TrackId, Part][];

function makeContext() {
  context = {
    currentTime: 0,
    state: 'running',
    destination: {},
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createBuffer: () => ({ name: '', copyToChannel() {} }),
    createBufferSource() {
      const source = {
        buffer: null as Source['buffer'],
        started: null as Source['started'],
        stopped: false,
        connect: (to: unknown) => to,
        start: (when: number, offset: number) => void (source.started = [when, offset]),
        stop: () => void (source.stopped = true),
      };
      sources.push(source);
      return source;
    },
    createGain: () => ({ gain: { setTargetAtTime() {} }, connect: (to: unknown) => to }),
  } as never;
  return context as unknown as AudioContext;
}
const composer: Composer = {
  part: async (id, part) => {
    requests.push([id, part]);
    return { left: new Float32Array(1), right: new Float32Array(1) };
  },
  show: async () => ({ left: new Float32Array(1), right: new Float32Array(1) }),
  close: vi.fn(),
};

/** Moves the clock of the show and of the audio together. */
async function run(ms: number) {
  for (let at = 0; at < ms; at += SYNC_MS) {
    if (context) context.currentTime += SYNC_MS / 1000;
    player.tick(Date.now() + SYNC_MS);
    await vi.advanceTimersByTimeAsync(SYNC_MS);
  }
}
let player: ReturnType<typeof createPlayer>;
let soundtrack: ReturnType<typeof createSoundtrack>;
const playing = () => sources.filter((s) => s.started && !s.stopped);
const phrases = () => requests.filter(([, p]) => p.kind === 'phrase').map(([, p]) => (p as { index: number }).index);

function mount(o: { faces?: number; t?: number } = {}) {
  player = createPlayer({ faces: o.faces ?? 2, t: o.t ?? 0, paused: false, reduced: false });
  soundtrack = createSoundtrack(player, { composer: () => composer, context: makeContext });
  player.start(Date.now());
}

beforeEach(() => {
  vi.useFakeTimers();
  sources = [];
  requests = [];
  context = null;
});
afterEach(() => {
  soundtrack.destroy();
  vi.useRealTimers();
});

describe('mosaic soundtrack', () => {
  it('is silent and makes no audio objects while it is off', async () => {
    mount();
    await run(500);
    expect(context).toBeNull();
    expect(requests).toEqual([]);
  });

  it('plays the intro and schedules the first face after it', async () => {
    mount();
    soundtrack.setTrack('sunshine');
    await run(300);
    expect(requests[0]).toEqual(['sunshine', { kind: 'intro' }]);
    expect(requests[1]).toEqual(['sunshine', { kind: 'phrase', index: 0, ms: 7000, last: false }]);
    expect(playing()).toHaveLength(2);
    const [intro, first] = playing();
    expect(first.started![0] - (intro.started![0] - intro.started![1])).toBeCloseTo(INTRO_MS / 1000, 1);
  });

  it('starts inside a phrase after a seek, and stops in pause', async () => {
    mount();
    soundtrack.setTrack('forever');
    player.seek(holdStart(1) + 3000, Date.now());
    await run(300);
    expect(playing()[0].started![1]).toBeCloseTo(3.1, 0);
    player.toggle(Date.now());
    expect(playing()).toEqual([]);
    player.toggle(Date.now());
    await run(100);
    expect(playing().length).toBeGreaterThan(0);
  });

  it('goes on with new phrases when the show loops', async () => {
    mount({ t: holdStart(0) });
    soundtrack.setTrack('sunshine');
    await run(22000);
    expect(phrases()).toEqual([0, 1, 2, 3]);
    // No restart: one source for each part, and the fifth one waits.
    expect(sources).toHaveLength(5);
  });

  it('ends the music of one person with the final chord, and lets it ring', async () => {
    mount({ faces: 1, t: holdStart(0) });
    soundtrack.setTrack('sunshine');
    await run(6000);
    expect(requests).toEqual([['sunshine', { kind: 'phrase', index: 0, ms: 5000, last: true }]]);
    expect(player.get().paused).toBe(true);
    expect(sources[0].stopped).toBe(false);
  });

  it('composes again for a new time or track', async () => {
    mount({ t: holdStart(0) });
    soundtrack.setTrack('sunshine');
    await run(200);
    player.setHolds([9000, 9000], Date.now());
    await run(600);
    expect(requests[requests.length - 1][1]).toMatchObject({ ms: 11000 });
    soundtrack.setTrack('forever');
    await run(200);
    expect(requests[requests.length - 1][0]).toBe('forever');
    soundtrack.setTrack(null);
    expect(playing()).toEqual([]);
  });

  it('gives each person a phrase of their own length', async () => {
    mount({ t: holdStart(0) });
    player.setHolds([3000, 6000], Date.now());
    soundtrack.setTrack('sunshine');
    await run(6000);
    expect(requests.map(([, p]) => (p as { ms: number }).ms)).toEqual([5000, 8000, 5000]);
    const starts = sources.map((s) => s.started![0] - s.started![1]);
    expect(starts[1] - starts[0]).toBeCloseTo(5, 1);
    expect(starts[2] - starts[1]).toBeCloseTo(8, 1);
  });

  it('wakes blocked audio at the first tap', async () => {
    mount();
    soundtrack.setTrack('sunshine');
    context!.state = 'suspended';
    context!.resume.mockClear();
    window.dispatchEvent(new Event('pointerdown'));
    expect(context!.resume).toHaveBeenCalled();
  });

  it('frees the audio at the end', async () => {
    mount();
    soundtrack.setTrack('sunshine');
    await run(100);
    soundtrack.destroy();
    expect(context!.close).toHaveBeenCalled();
    expect(composer.close).toHaveBeenCalled();
  });
});

describe('soundtrack with own parts', () => {
  const spans = () => [{ start: INTRO_MS, ms: 4000 }, { start: INTRO_MS + 4000, ms: 4000 }];
  const parts = () => requests.map(([, p]) => p).filter((p) => p.kind === 'phrase');

  it('plays the given parts of one long face, ends with the final chord and does not loop', async () => {
    player = createPlayer({ faces: 1, t: 0, paused: false, reduced: false, holds: [8000] });
    soundtrack = createSoundtrack(player, { composer: () => composer, context: makeContext, spans });
    player.start(Date.now());
    soundtrack.setTrack('sunshine');
    await run(INTRO_MS + 8500);
    expect(parts()).toEqual([
      { kind: 'phrase', index: 0, ms: 4000, last: false },
      { kind: 'phrase', index: 1, ms: 4000, last: true },
    ]);
    expect(sources).toHaveLength(3);
  });
});
