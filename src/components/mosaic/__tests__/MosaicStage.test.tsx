import { act, fireEvent, render } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rgb } from '../../../mosaic/layout';
import { createPlayer, type Player } from '../../../mosaic/player';
import { holdStart } from '../../../mosaic/timeline';
import type { MosaicPhoto, PersonSummary, SerializedFace } from '../../../types/api';
import MosaicStage, { type StageHandle } from '../MosaicStage';
import { TILE_FLOATS } from '../../../mosaic/shader';

const mocks = vi.hoisted(() => ({
  createRenderer: vi.fn(),
  loadTile: vi.fn(),
  loadPortrait: vi.fn(),
}));
vi.mock('../../../mosaic/renderer', () => ({ createRenderer: mocks.createRenderer }));
vi.mock('../../../mosaic/pictures', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../mosaic/pictures')>()),
  loadTile: mocks.loadTile,
  loadPortrait: mocks.loadPortrait,
}));

const SIDE = 100;
/** The 1000 by 800 board starts at 188, 88 and each tile is 6.24 px. */
const CELL = 6.24;
const newRenderer = () => ({
  resize: vi.fn(),
  setPicture: vi.fn(),
  setMove: vi.fn(),
  draw: vi.fn(),
  setLens: vi.fn(),
  snapshot: vi.fn(),
  destroy: vi.fn(),
});
let renderer: ReturnType<typeof newRenderer>;
let lost: () => void;
/** Pictures wait until the test settles them. */
let pending: { url: string; signal: AbortSignal; ok: (close?: () => void) => void; fail: () => void }[];
let size = { width: 1000, height: 800 };

const person = (id: string) => ({ id, name: id, cover: { id: `c-${id}` } as SerializedFace }) as PersonSummary;
const photos = (prefix: string, n = 10): MosaicPhoto[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, thumbnailUrl: `/thumbnails/${prefix}${i}` }));
const portrait = (value: number): Rgb[] => Array.from({ length: SIDE * SIDE }, () => [value, value, value]);

/** One animation frame. */
const flush = () => act(() => vi.advanceTimersByTimeAsync(20));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function settle(count: number, how: 'ok' | 'fail' = 'ok') {
  await act(async () => {
    for (const p of pending.splice(0, count)) p[how]();
    await vi.advanceTimersByTimeAsync(20);
  });
}
const moves = () => renderer.setMove.mock.calls as [Float32Array, string][];
const kinds = () => moves().map(([, kind]) => kind);
const lastMove = () => moves()[moves().length - 1];
const tile = (data: Float32Array, i: number) => data.slice(i * TILE_FLOATS, (i + 1) * TILE_FLOATS);
/** The photo of the last movement that ends in a cell. */
function photoAt(cell: number) {
  const [data] = lastMove();
  for (let i = 0; i < SIDE * SIDE; i++) {
    const t = tile(data, i);
    if (t[3] * SIDE + t[2] === cell) return t[11];
  }
  throw new Error('no tile');
}
/** The red tint of the first tile at the end of the last movement, 0 to 255. */
const endTint = () => Math.round(lastMove()[0][7] * 255);
const usedPhotos = () => new Set(Array.from({ length: SIDE * SIDE }, (_, i) => tile(lastMove()[0], i)[11]));
const progress = () => renderer.draw.mock.lastCall![0] as number;
const state = () => player.get();
const seek = (t: number) => act(async () => (player.seek(t, Date.now()), void (await vi.advanceTimersByTimeAsync(20))));

const spies = { onPick: vi.fn(), onError: vi.fn(), onComplete: vi.fn() };
let handle: StageHandle;
let player: Player;
let control: {
  setPeople: (p: PersonSummary[]) => void;
  setPhotos: (p: MosaicPhoto[]) => void;
  setLocked: (v: boolean) => void;
  setFull: (v: boolean) => void;
  setQuiet: (v: boolean) => void;
};

function Harness({ initial }: { initial: MosaicPhoto[] }) {
  const [list, setPhotos] = useState(initial);
  const [locked, setLocked] = useState(false);
  const [people, setPeople] = useState(() => [person('a'), person('b')]);
  const [full, setFull] = useState(false);
  const [quiet, setQuiet] = useState(false);
  // Every render, so the test always reads the newest values.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    control = { setPhotos, setPeople, setLocked, setFull, setQuiet };
  });
  return (
    <MosaicStage
      people={people}
      photos={list}
      player={player}
      locked={locked}
      full={full}
      quiet={quiet}
      label="Mosaic of a"
      onPick={spies.onPick}
      onError={spies.onError}
      onComplete={spies.onComplete}
      ref={(made) => {
        if (made) handle = made;
      }}
    />
  );
}

async function mount({ list = photos('p'), reduced = false, t = 0, paused = false } = {}) {
  player = createPlayer({ faces: 2, t, paused, reduced });
  const view = render(<Harness initial={list} />);
  await flush();
  const canvas = view.container.querySelector('canvas')!;
  return { ...view, canvas, surface: canvas.parentElement! };
}
/** All pictures load and the show holds the first face. */
async function atRest(options?: Parameters<typeof mount>[0]) {
  const view = await mount(options);
  await settle(10);
  await seek(holdStart(0));
  renderer.setLens.mockClear();
  return view;
}

const at = (column: number, row: number) => ({ clientX: 188 + column * CELL + 3, clientY: 88 + row * CELL + 3 });
const move = (surface: Element, init: object) => fireEvent.pointerMove(surface, { pointerType: 'mouse', ...init });
function tap(surface: Element, init: object, pointerType = 'mouse') {
  fireEvent.pointerDown(surface, { pointerType, button: 0, ...init });
  fireEvent.pointerUp(surface, { pointerType, button: 0, ...init });
}

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom has no PointerEvent, so the pointer fields would be lost.
  vi.stubGlobal(
    'PointerEvent',
    class extends MouseEvent {
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerType = init.pointerType ?? 'mouse';
      }
    }
  );
  size = { width: 1000, height: 800 };
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 0, top: 0, ...size }) as DOMRect
  );
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  renderer = newRenderer();
  pending = [];
  Object.values(spies).forEach((spy) => spy.mockReset());
  mocks.createRenderer.mockReset().mockImplementation(async (_canvas, _side, onLost) => {
    lost = onLost;
    return renderer;
  });
  mocks.loadPortrait.mockReset().mockImplementation(async (cover: SerializedFace) => portrait(cover.id === 'c-a' ? 40 : 200));
  mocks.loadTile.mockReset().mockImplementation(
    (url: string, signal: AbortSignal) =>
      new Promise((resolve, reject) => {
        pending.push({
          url,
          signal,
          ok: (close = vi.fn()) => resolve({ bitmap: { url, close }, color: { mean: [100, 100, 100], main: [] } }),
          fail: () => reject(new Error('broken')),
        });
      })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MosaicStage', () => {
  it('sizes the renderer and names the canvas', async () => {
    const { canvas } = await mount();
    expect(mocks.createRenderer.mock.calls[0][1]).toBe(SIDE);
    expect(renderer.resize).toHaveBeenCalledWith(1000, 800, 1, { x: 188, y: 88, size: 624 });
    expect(canvas.getAttribute('aria-label')).toBe('Mosaic of a');
    expect(canvas.getAttribute('role')).toBe('img');
  });

  it('shows the finished face first, then starts at 60% of the pictures', async () => {
    await mount();
    expect(kinds()).toEqual(['morph']);
    expect(progress()).toBe(1);
    expect(endTint()).toBe(40);
    await settle(5);
    expect(renderer.setPicture).toHaveBeenCalledTimes(5);
    expect(state().started).toBe(false);
    await settle(1);
    expect(state().started).toBe(true);
    await flush();
    expect(lastMove()[1]).toBe('intro');
    expect(progress()).toBeLessThan(0.1);
    await settle(4);
    // The finished list changes the layout inside the intro, without a bridge.
    expect(lastMove()[1]).toBe('intro');
    expect(usedPhotos().size).toBe(10);
  });

  it('starts after 3 seconds with one picture', async () => {
    await mount();
    await settle(1);
    await wait(2900);
    expect(state().started).toBe(false);
    await wait(200);
    expect(state().started).toBe(true);
  });

  it('does not use a failed photo', async () => {
    await mount();
    await settle(1, 'fail');
    await settle(9);
    expect(usedPhotos().has(0)).toBe(false);
    expect(spies.onError).not.toHaveBeenCalled();
  });

  it('reports when no picture loads', async () => {
    await mount();
    await settle(10, 'fail');
    expect(spies.onError).toHaveBeenCalledExactlyOnceWith('pictures');
  });

  it('reports an empty photo list and a failed portrait', async () => {
    await mount({ list: [] });
    expect(spies.onError).toHaveBeenCalledExactlyOnceWith('pictures');
    spies.onError.mockClear();
    mocks.loadPortrait.mockRejectedValue(new Error('no cover'));
    await mount();
    expect(spies.onError).toHaveBeenCalledExactlyOnceWith('pictures');
  });

  it('reports a renderer that cannot start', async () => {
    mocks.createRenderer.mockRejectedValue(new Error('no adapter'));
    await mount();
    expect(spies.onError).toHaveBeenCalledWith('device');
  });

  it('reports a lost device', async () => {
    await mount();
    act(() => lost());
    expect(spies.onError).toHaveBeenCalledWith('device');
  });

  it('shows the finished face on a click in the intro', async () => {
    const { surface } = await mount();
    await settle(10);
    tap(surface, at(0, 0));
    expect(state().t).toBe(holdStart(0));
    expect(spies.onPick).not.toHaveBeenCalled();
  });

  it('sends one movement for each segment and only a progress between', async () => {
    await mount();
    await settle(10);
    renderer.setMove.mockClear();
    await seek(0);
    renderer.setMove.mockClear();
    await wait(8000);
    expect(kinds()).toEqual(['morph', 'morph']);
    expect(progress()).toBeGreaterThan(0);
    expect(progress()).toBeLessThan(1);
  });

  it('shows the exact moment after a seek', async () => {
    await atRest({ paused: true });
    await seek(8500);
    expect(progress()).toBe(0.5);
    expect(lastMove()[1]).toBe('morph');
    expect(endTint()).toBe(200);
  });

  it('cross-fades a jump with reduced motion', async () => {
    await mount({ reduced: true });
    await settle(10);
    await wait(1300);
    renderer.setMove.mockClear();
    await act(async () => player.goTo(1, Date.now()));
    await flush();
    expect(kinds()).toEqual(['fade']);
    expect(endTint()).toBe(200);
    await wait(600);
    expect(progress()).toBeLessThan(1);
    await wait(1500);
    expect(progress()).toBe(1);
  });

  it('opens the lens on the tile under the pointer and holds the time while it is open and 1 s after', async () => {
    const { surface } = await atRest();
    move(surface, at(2, 1));
    move(surface, at(3, 1));
    expect(renderer.setLens).toHaveBeenLastCalledWith({ x: at(3, 1).clientX, y: at(3, 1).clientY }, SIDE + 3);
    expect(state().busy).toBe(true);
    const held = state().t;
    await wait(2000);
    expect(state().t).toBe(held);
    fireEvent.pointerLeave(surface);
    expect(renderer.setLens).toHaveBeenLastCalledWith(null, null);
    expect(state().busy).toBe(false);
    await wait(900);
    expect(state().t).toBe(held);
    await wait(300);
    expect(state().t).toBeGreaterThan(held);
  });

  it('closes the lens when the show leaves the face', async () => {
    const { surface } = await atRest();
    move(surface, at(2, 1));
    await seek(8500);
    expect(renderer.setLens).toHaveBeenLastCalledWith(null, null);
    expect(state().busy).toBe(false);
  });

  it.each([
    ['the intro', 100],
    ['a movement', 8500],
  ])('has no lens in %s', async (_name, t) => {
    const { surface } = await atRest({ paused: true });
    await seek(t);
    renderer.setLens.mockClear();
    move(surface, at(2, 1));
    expect(renderer.setLens.mock.calls.every(([point]) => point === null)).toBe(true);
  });

  it('has no pick in a movement, and no lens and no pick while locked', async () => {
    const { surface } = await atRest({ paused: true });
    await seek(8500);
    tap(surface, at(2, 1));
    await seek(holdStart(1));
    act(() => control.setLocked(true));
    expect(state().busy).toBe(true);
    renderer.setLens.mockClear();
    move(surface, at(2, 1));
    tap(surface, at(2, 1));
    expect(renderer.setLens.mock.calls.every(([point]) => point === null)).toBe(true);
    expect(spies.onPick).not.toHaveBeenCalled();
    act(() => control.setLocked(false));
    expect(state().busy).toBe(false);
  });

  it('picks the photo of the clicked tile', async () => {
    const { surface } = await atRest();
    tap(surface, at(2, 1));
    expect(spies.onPick).toHaveBeenCalledExactlyOnceWith({
      photo: photos('p')[photoAt(SIDE + 2)],
      x: expect.closeTo(188 + 2.5 * CELL),
      y: expect.closeTo(88 + 1.5 * CELL),
      size: CELL,
    });
  });

  it('moves the lens above a finger and picks only on a tap', async () => {
    const { surface } = await atRest();
    const start = at(20, 20);
    fireEvent.pointerDown(surface, { pointerType: 'touch', button: 0, ...start });
    fireEvent.pointerMove(surface, { pointerType: 'touch', clientX: start.clientX + 30, clientY: start.clientY });
    expect(renderer.setLens.mock.lastCall![0]).toEqual({ x: start.clientX + 30, y: start.clientY - 90 });
    fireEvent.pointerUp(surface, { pointerType: 'touch', button: 0, clientX: start.clientX + 30, clientY: start.clientY });
    expect(spies.onPick).not.toHaveBeenCalled();
    expect(renderer.setLens).toHaveBeenLastCalledWith(null, null);
    tap(surface, start, 'touch');
    expect(spies.onPick).toHaveBeenCalledTimes(1);
    expect(spies.onPick.mock.calls[0][0].x).toBeCloseTo(188 + 20.5 * CELL);
  });

  it('picks the right tile after a resize', async () => {
    const { surface } = await atRest();
    size = { width: 390, height: 844 };
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(renderer.resize).toHaveBeenLastCalledWith(390, 844, 1, { x: 0, y: 227, size: 390 });
    tap(surface, { clientX: 1, clientY: 228 });
    expect(spies.onPick.mock.calls[0][0].photo).toEqual(photos('p')[photoAt(0)]);
  });

  it('keeps the old picture until 60% of a new set loads, then bridges and holds the time', async () => {
    const { surface } = await atRest();
    renderer.setPicture.mockClear();
    const before = moves().length;
    act(() => control.setPhotos(photos('q')));
    await settle(5);
    expect(renderer.setPicture).not.toHaveBeenCalled();
    expect(moves()).toHaveLength(before);
    await settle(1);
    expect(renderer.setPicture).toHaveBeenCalledTimes(6);
    expect(renderer.setPicture.mock.calls[0][1].url).toBe('/thumbnails/q0');
    expect(lastMove()[1]).toBe('morph');
    const held = state().t;
    renderer.setLens.mockClear();
    move(surface, at(2, 1));
    tap(surface, at(2, 1));
    expect(renderer.setLens.mock.calls.every(([point]) => point === null)).toBe(true);
    expect(spies.onPick).not.toHaveBeenCalled();
    await wait(1800);
    expect(state().t).toBe(held);
    await wait(400);
    expect(state().t).toBeGreaterThan(held);
  });

  it('fades in a finished list on a held face', async () => {
    await mount();
    await settle(6);
    await seek(holdStart(0));
    renderer.setMove.mockClear();
    await settle(4);
    expect(kinds()).toEqual(['fade']);
  });

  it('keeps the layout of a list that finishes in a movement until the next face', async () => {
    await mount();
    await settle(6);
    await seek(7600);
    renderer.setMove.mockClear();
    await settle(4);
    expect(kinds()).toEqual([]);
    await wait(2100);
    expect(kinds()).toContain('fade');
  });

  it('drops the pictures of a set that was replaced while it loaded', async () => {
    await mount();
    const old = pending.splice(0);
    act(() => control.setPhotos(photos('q')));
    expect(old.every((p) => p.signal.aborted)).toBe(true);
    const close = vi.fn();
    await act(async () => old[0].ok(close));
    expect(close).toHaveBeenCalled();
    expect(renderer.setPicture).not.toHaveBeenCalled();
  });

  it('frees everything when it closes before the renderer is ready', async () => {
    let ready!: (value: unknown) => void;
    mocks.createRenderer.mockImplementation(() => new Promise((resolve) => (ready = resolve)));
    const { unmount } = await mount();
    const close = vi.fn();
    await act(async () => pending[0].ok(close));
    const signal = pending[1].signal;
    unmount();
    expect(signal.aborted).toBe(true);
    expect(close).toHaveBeenCalled();
    await act(async () => ready(renderer));
    expect(renderer.destroy).toHaveBeenCalled();
    expect(renderer.setPicture).not.toHaveBeenCalled();
    expect(renderer.setMove).not.toHaveBeenCalled();
    expect(spies.onError).not.toHaveBeenCalled();
  });

  it('shows the new face when the list of people changes under it', async () => {
    await atRest();
    act(() => control.setPeople([person('b')]));
    await flush();
    expect(lastMove()[1]).toBe('morph');
    expect(endTint()).toBe(200);
  });

  it('waits for a slow renderer before the flight', async () => {
    let ready!: (value: unknown) => void;
    mocks.createRenderer.mockImplementation(() => new Promise((resolve) => (ready = resolve)));
    await mount();
    await settle(10);
    await wait(5000);
    expect(state().started).toBe(false);
    await act(async () => ready(renderer));
    await flush();
    await flush();
    expect(state().started).toBe(true);
    expect(kinds()).toEqual(['morph', 'intro']);
  });

  const newSnapshot = () => ({ canvas: {}, setMove: vi.fn(), draw: vi.fn(), destroy: vi.fn() });

  it('says when every photo and portrait is ready, and when that ends', async () => {
    await atRest();
    expect(spies.onComplete.mock.calls).toEqual([[true]]);
    act(() => control.setPhotos(photos('q')));
    await flush();
    expect(spies.onComplete.mock.calls).toEqual([[true], [false]]);
    await settle(10);
    expect(spies.onComplete.mock.lastCall).toEqual([true]);
  });

  it('gives no frames before every photo finished', async () => {
    await mount();
    await settle(9);
    expect(handle.frames(4000)).toBeNull();
    expect(renderer.snapshot).not.toHaveBeenCalled();
    await settle(1, 'fail');
    renderer.snapshot.mockReturnValue(newSnapshot());
    expect(handle.frames(4000)).not.toBeNull();
    expect(renderer.snapshot).toHaveBeenCalledWith(4000);
  });

  it.each([false, true])('draws any moment into a snapshot with full motion (reduced %s)', async (reduced) => {
    await mount({ reduced });
    await settle(10);
    const snapshot = newSnapshot();
    renderer.snapshot.mockReturnValue(snapshot);
    const screen = renderer.setMove.mock.calls.length;
    const frames = handle.frames(2160)!;
    expect(frames.canvas).toBe(snapshot.canvas);
    frames.draw(0);
    frames.draw(8500);
    frames.draw(8550);
    expect(snapshot.setMove.mock.calls.map(([, kind]) => kind)).toEqual(['intro', 'morph']);
    expect(snapshot.draw.mock.calls.map(([p]) => p)).toEqual([0, 0.5, expect.closeTo(0.525, 3)]);
    expect(renderer.setMove.mock.calls).toHaveLength(screen);
    expect(renderer.setLens).not.toHaveBeenCalledWith(expect.anything(), expect.any(Number));
    frames.destroy();
    expect(snapshot.destroy).toHaveBeenCalled();
  });

  /** The red tint where the first tile of the last movement starts, 0 to 255. */
  const startTint = () => Math.round(lastMove()[0][4] * 255);

  it('goes to the held current face when a new list arrives in a movement', async () => {
    await atRest({ paused: true });
    await seek(8500);
    act(() => control.setPhotos(photos('q')));
    await settle(10);
    expect(state().t).toBe(holdStart(1));
  });

  it('bridges from the face that the screen names', async () => {
    await atRest({ paused: true });
    await seek(7600);
    act(() => control.setPhotos(photos('q')));
    await settle(6);
    expect([lastMove()[1], startTint(), endTint()]).toEqual(['morph', 40, 40]);
  });

  it('ends a bridge on a seek', async () => {
    await atRest({ paused: true });
    act(() => control.setPhotos(photos('q')));
    await settle(6);
    expect(progress()).toBeLessThan(0.5);
    await seek(8500);
    expect(progress()).toBe(0.5);
    expect([startTint(), endTint()]).toEqual([40, 200]);
  });

  it('bridges a change of people from the face on screen, and holds the time', async () => {
    await atRest();
    act(() => control.setPeople([person('b'), person('a')]));
    await flush();
    const held = state().t;
    expect(held).toBe(holdStart(0));
    expect([lastMove()[1], startTint(), endTint()]).toEqual(['morph', 40, 200]);
    await wait(500);
    expect(progress()).toBeLessThan(1);
    expect(state().t).toBe(held);
    await wait(1800);
    expect(state().t).toBeGreaterThan(held);
  });

  it('starts at once with reduced motion', async () => {
    await mount({ reduced: true });
    await settle(1);
    expect(state().started).toBe(true);
  });

  it('gives no frames while a portrait loads', async () => {
    mocks.loadPortrait.mockImplementation((cover: SerializedFace) =>
      cover.id === 'c-a' ? Promise.resolve(portrait(40)) : new Promise(() => {})
    );
    await mount();
    await settle(10);
    expect(handle.frames(4000)).toBeNull();
    expect(renderer.snapshot).not.toHaveBeenCalled();
    expect(spies.onComplete).not.toHaveBeenCalledWith(true);
  });

  const shimmer = () => renderer.draw.mock.lastCall![1] as { amount: number; clock: number; sweep: number } | undefined;

  it('shimmers a still face, also in pause, and goes on drawing', async () => {
    await atRest();
    renderer.draw.mockClear();
    await wait(1800);
    expect(shimmer()).toMatchObject({ amount: 1 });
    // The sweep starts and ends at a random time, so any of the frames can hold it.
    await wait(1400);
    expect(renderer.draw.mock.calls.some(([, light]) => ((light as { sweep: number } | undefined)?.sweep ?? -1) > 0)).toBe(true);
    act(() => player.toggle(Date.now()));
    await wait(3000);
    const clock = shimmer()!.clock;
    await wait(500);
    expect(shimmer()!.clock).toBeGreaterThan(clock);
    expect(shimmer()).toMatchObject({ amount: 1, sweep: -1 });
  });

  it('picks a new pattern for each still face', async () => {
    const seeds = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25).mockReturnValueOnce(0.75);
    await atRest({ paused: true });
    const first = (shimmer() as unknown as { seed: number }).seed;
    await seek(holdStart(1));
    expect((shimmer() as unknown as { seed: number }).seed).not.toBe(first);
    seeds.mockRestore();
  });

  it('has no shimmer in a movement', async () => {
    await atRest({ paused: true });
    await seek(8500);
    expect(shimmer()).toBeUndefined();
  });

  it('stops the shimmer and the drawing while the card is open', async () => {
    await atRest({ paused: true });
    act(() => control.setLocked(true));
    await flush();
    expect(shimmer()).toBeUndefined();
    renderer.draw.mockClear();
    await wait(500);
    expect(renderer.draw).not.toHaveBeenCalled();
  });

  it('has no shimmer with reduced motion', async () => {
    await mount({ reduced: true });
    await settle(10);
    await wait(1500);
    expect(shimmer()).toBeUndefined();
  });

  it('puts the shimmer into frames only when asked', async () => {
    await atRest();
    const snapshot = newSnapshot();
    renderer.snapshot.mockReturnValue(snapshot);
    handle.frames(4000)!.draw(holdStart(0) + 2000);
    handle.frames(2160, true)!.draw(holdStart(0) + 2000);
    expect(snapshot.draw.mock.calls.map(([, light]) => light?.amount)).toEqual([undefined, 1]);
  });

  it('uses the whole height in full screen', async () => {
    await atRest();
    act(() => control.setFull(true));
    await flush();
    expect(renderer.resize.mock.lastCall![3]).toEqual({ x: 100, y: 0, size: 800 });
    act(() => control.setFull(false));
    await flush();
    expect(renderer.resize.mock.lastCall![3]).toEqual({ x: 188, y: 88, size: 624 });
  });

  it('does not pick a photo with the tap that brings the controls back', async () => {
    const { surface } = await atRest({ paused: true });
    act(() => control.setQuiet(true));
    fireEvent.pointerDown(surface, { pointerType: 'mouse', button: 0, ...at(10, 10) });
    // The page shows the controls at once, before the tap ends.
    act(() => control.setQuiet(false));
    fireEvent.pointerUp(surface, { pointerType: 'mouse', button: 0, ...at(10, 10) });
    expect(spies.onPick).not.toHaveBeenCalled();
    tap(surface, at(10, 10));
    expect(spies.onPick).toHaveBeenCalledTimes(1);
  });

  it('destroys the renderer on close', async () => {
    const { unmount } = await atRest();
    unmount();
    expect(renderer.destroy).toHaveBeenCalledTimes(1);
  });
});
