import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createJourneyFrames, TilesFailed, type VideoMap } from '../frames';
import { DEFAULT_LOOK } from '../stops';
import type { JourneyData } from '../types';

const order: string[] = [];
vi.mock('../overlay', async (original) => ({
  ...(await original<typeof import('../overlay')>()),
  drawOverlay: vi.fn(() => order.push('overlay')),
}));

const data: JourneyData = {
  version: 1,
  stops: [
    { id: 'a', kind: 'manual', name: 'Monterey, CA', lat: 0, lon: 0, album: null, picks: [{ photoId: 'p1', album: 'x' }], seconds: null },
    { id: 'b', kind: 'manual', name: 'Carmel', lat: 0, lon: 0.1, album: null, picks: [], seconds: null },
  ],
  legs: [{ mode: 'car', seconds: null, km: 11.1, approx: false, line: [[0, 0], [0.1, 0]] }],
  look: DEFAULT_LOOK,
  pace: 1,
};
const text = { title: 'Coast', sub: '2026', stats: '2 stops', closeStats: '2 stops', credit: null };

/** A map whose tiles load when the test says so. */
function fakeMap() {
  const handlers = new Set<() => void>();
  const map = {
    tiles: false,
    calls: [] as string[],
    jumpTo: vi.fn(() => map.calls.push('jump')),
    redraw: vi.fn(() => map.calls.push(map.tiles ? 'redraw-ready' : 'redraw')),
    loaded: () => map.tiles,
    areTilesLoaded: () => map.tiles,
    on: (_: string, fn: () => void) => handlers.add(fn),
    off: (_: string, fn: () => void) => handlers.delete(fn),
    getCanvas: () => ({ width: 1080, height: 1920 }) as HTMLCanvasElement,
    project: () => ({ x: 0, y: 0 }),
    remove: vi.fn(),
    /** Loads the tiles and sends the data event. */
    finish() {
      map.tiles = true;
      handlers.forEach((fn) => fn());
    },
  };
  return map;
}

function fakeCanvas() {
  const context = {
    drawImage: vi.fn(() => order.push('map')),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
  };
  return { width: 1080, height: 1920, getContext: () => context } as unknown as OffscreenCanvas;
}

const make = (map: ReturnType<typeof fakeMap>, tileMs = 15_000) =>
  createJourneyFrames(data, { width: 1080, height: 1920 }, {
    text,
    images: new Map(),
    style: Promise.resolve({ version: 8, sources: {}, layers: [] }),
    makeMap: () => map as unknown as VideoMap,
    makeCanvas: fakeCanvas,
    loadOriginal: async () => null,
    tileMs,
  });

beforeEach(() => {
  order.length = 0;
  vi.useRealTimers();
});

describe('createJourneyFrames', () => {
  it('prepare waits for tiles then redraws', async () => {
    const map = fakeMap();
    const source = make(map);
    let done = false;
    const ready = source.prepare!(1000).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toBe(false);
    expect(map.jumpTo).toHaveBeenCalled();
    map.finish();
    await ready;
    expect(done).toBe(true);
    expect(map.calls[map.calls.length - 1]).toBe('redraw-ready');
  });

  it('tile timeout throws TilesFailed', async () => {
    vi.useFakeTimers();
    const map = fakeMap();
    const source = make(map, 15_000);
    const ready = source.prepare!(0);
    const check = expect(ready).rejects.toBeInstanceOf(TilesFailed);
    await vi.advanceTimersByTimeAsync(15_001);
    await check;
  });

  it('draw calls drawOverlay after the map copy', async () => {
    const map = fakeMap();
    map.tiles = true;
    const source = make(map);
    await source.prepare!(500);
    source.draw(500);
    expect(order).toEqual(['map', 'overlay']);
    source.destroy();
    expect(map.remove).toHaveBeenCalled();
  });
});
