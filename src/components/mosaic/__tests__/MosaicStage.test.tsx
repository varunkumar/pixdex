import { act, fireEvent, render } from '@testing-library/react';
import { useLayoutEffect, useReducer, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rgb, TileInstance } from '../../../mosaic/layout';
import { showReducer, startShow, type Show, type ShowEvent } from '../../../mosaic/show';
import type { MosaicPhoto, PersonSummary, SerializedFace } from '../../../types/api';
import MosaicStage from '../MosaicStage';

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

const SIDE = 56;
const newRenderer = () => ({
  resize: vi.fn(),
  setPicture: vi.fn(),
  setLayout: vi.fn(),
  setLens: vi.fn(),
  clearPictures: vi.fn(),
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

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function settle(count: number, how: 'ok' | 'fail' = 'ok') {
  await act(async () => {
    for (const p of pending.splice(0, count)) p[how]();
    await vi.advanceTimersByTimeAsync(0);
  });
}
const layouts = () => renderer.setLayout.mock.calls as [TileInstance[], { kind: string; ms: number }][];
const lastLayout = () => layouts()[layouts().length - 1];

const spies = { dispatch: vi.fn(), onPick: vi.fn(), onError: vi.fn() };
let control: { setPeople: (p: PersonSummary[]) => void; setPhotos: (p: MosaicPhoto[]) => void; setLocked: (v: boolean) => void; dispatch: (e: ShowEvent) => void; show: Show };

function Harness({ initial, reduced }: { initial: MosaicPhoto[]; reduced: boolean }) {
  const [show, dispatch] = useReducer(showReducer, null, () =>
    startShow({ faces: 2, face: 0, paused: false, reduced, skipIntro: false, now: Date.now() })
  );
  const [list, setPhotos] = useState(initial);
  const [locked, setLocked] = useState(false);
  const [people, setPeople] = useState(() => [person('a'), person('b')]);
  // Every render, so the test always reads the newest values.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    control = { setPhotos, setPeople, setLocked, dispatch, show };
  });
  return (
    <MosaicStage
      people={people}
      photos={list}
      show={show}
      dispatch={(e) => {
        spies.dispatch(e);
        dispatch(e);
      }}
      locked={locked}
      label="Mosaic of a"
      onPick={spies.onPick}
      onError={spies.onError}
    />
  );
}

async function mount({ list = photos('p'), reduced = false } = {}) {
  const view = render(<Harness initial={list} reduced={reduced} />);
  await flush();
  const canvas = view.container.querySelector('canvas')!;
  return { ...view, canvas, surface: canvas.parentElement! };
}
/** All pictures load and the intro ends. */
async function atRest(options?: Parameters<typeof mount>[0]) {
  const view = await mount(options);
  await settle(10);
  await wait(3600);
  expect(control.show.phase).toBe('rest');
  renderer.setLens.mockClear();
  spies.dispatch.mockClear();
  return view;
}

// The 1000 by 800 board starts at 192, 92 and each tile is 11 px.
const at = (column: number, row: number) => ({ clientX: 192 + column * 11 + 5, clientY: 92 + row * 11 + 5 });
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
          ok: (close = vi.fn()) => resolve({ bitmap: { url, close }, color: [100, 100, 100] }),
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
    expect(renderer.resize).toHaveBeenCalledWith(1000, 800, 1, { x: 192, y: 92, size: 616 });
    expect(canvas.getAttribute('aria-label')).toBe('Mosaic of a');
    expect(canvas.getAttribute('role')).toBe('img');
  });

  it('shows the portrait colours first, then reports progress and uploads each picture', async () => {
    await mount();
    expect(lastLayout()[1].kind).toBe('none');
    expect(lastLayout()[0]).toHaveLength(SIDE * SIDE);
    expect(lastLayout()[0][0].tint).toEqual([40, 40, 40]);
    await settle(5);
    expect(renderer.setPicture).toHaveBeenCalledTimes(5);
    expect(spies.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'progress', share: 0.5 }));
    expect(control.show.phase).toBe('loading');
    await settle(1);
    expect(control.show.phase).toBe('intro');
    expect(lastLayout()[1]).toEqual({ kind: 'intro', ms: 3500 });
    expect(new Set(lastLayout()[0].map((t) => t.photo))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    await settle(4);
    expect(lastLayout()[1].kind).toBe('keep');
    expect(new Set(lastLayout()[0].map((t) => t.photo)).size).toBe(10);
  });

  it('does not use a failed photo', async () => {
    await mount();
    await settle(1, 'fail');
    await settle(9);
    expect(lastLayout()[0].some((t) => t.photo === 0)).toBe(false);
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

  it('jumps to the finished portrait when the intro is skipped', async () => {
    const { surface } = await mount();
    await settle(10);
    tap(surface, at(0, 0));
    expect(spies.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'skip' }));
    expect(control.show.phase).toBe('rest');
    expect(lastLayout()[1].kind).toBe('none');
    expect(spies.onPick).not.toHaveBeenCalled();
  });

  it.each([
    [false, 'morph'],
    [true, 'fade'],
  ])('changes the face with reduced motion %s by a %s', async (reduced, kind) => {
    await atRest({ reduced });
    act(() => control.dispatch({ type: 'go', face: 1, now: Date.now() }));
    expect(lastLayout()[1]).toEqual({ kind, ms: 1800 });
    expect(lastLayout()[0][0].tint).toEqual([200, 200, 200]);
  });

  it('moves to the next face on its own', async () => {
    await atRest();
    await wait(8000);
    expect(control.show.face).toBe(1);
    expect(lastLayout()[1].kind).toBe('morph');
  });

  it('opens the lens on the tile under the pointer and stops the show once', async () => {
    const { surface } = await atRest();
    move(surface, at(2, 1));
    move(surface, at(3, 1));
    expect(renderer.setLens).toHaveBeenLastCalledWith({ x: at(3, 1).clientX, y: at(3, 1).clientY }, SIDE + 3);
    expect(spies.dispatch.mock.calls.filter(([e]) => e.type === 'busy')).toHaveLength(1);
    expect(control.show.busy).toBe(true);
    fireEvent.pointerLeave(surface);
    expect(renderer.setLens).toHaveBeenLastCalledWith(null, null);
    expect(control.show.busy).toBe(false);
  });

  it('has no lens and no pick during a face change or while locked', async () => {
    const { surface } = await atRest();
    act(() => control.dispatch({ type: 'go', face: 1, now: Date.now() }));
    renderer.setLens.mockClear();
    move(surface, at(2, 1));
    tap(surface, at(2, 1));
    expect(renderer.setLens.mock.calls.every(([point]) => point === null)).toBe(true);
    await wait(1900);
    act(() => control.setLocked(true));
    expect(control.show.busy).toBe(true);
    renderer.setLens.mockClear();
    move(surface, at(2, 1));
    tap(surface, at(2, 1));
    expect(renderer.setLens.mock.calls.every(([point]) => point === null)).toBe(true);
    expect(spies.onPick).not.toHaveBeenCalled();
    act(() => control.setLocked(false));
    expect(control.show.busy).toBe(false);
  });

  it('picks the photo of the clicked tile', async () => {
    const { surface } = await atRest();
    tap(surface, at(2, 1));
    const tile = lastLayout()[0].find((t) => t.cell === SIDE + 2)!;
    expect(spies.onPick).toHaveBeenCalledExactlyOnceWith({
      photo: photos('p')[tile.photo],
      x: 192 + 2.5 * 11,
      y: 92 + 1.5 * 11,
      size: 11,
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
    expect(spies.onPick.mock.calls[0][0].x).toBe(192 + 20.5 * 11);
  });

  it('picks the right tile after a resize', async () => {
    const { surface } = await atRest();
    size = { width: 390, height: 844 };
    act(() => void window.dispatchEvent(new Event('resize')));
    // 56 tiles of 6 px: the board starts at 27, 254.
    expect(renderer.resize).toHaveBeenLastCalledWith(390, 844, 1, { x: 27, y: 254, size: 336 });
    tap(surface, { clientX: 28, clientY: 255 });
    const tile = lastLayout()[0].find((t) => t.cell === 0)!;
    expect(spies.onPick.mock.calls[0][0].photo).toEqual(photos('p')[tile.photo]);
  });

  it('keeps the old picture until 60% of a new set loads', async () => {
    await atRest();
    renderer.setPicture.mockClear();
    const before = layouts().length;
    act(() => control.setPhotos(photos('q')));
    await settle(5);
    expect(renderer.setPicture).not.toHaveBeenCalled();
    expect(layouts()).toHaveLength(before);
    await settle(1);
    expect(renderer.setPicture).toHaveBeenCalledTimes(6);
    expect(renderer.setPicture.mock.calls[0][1].url).toBe('/thumbnails/q0');
    expect(lastLayout()[1]).toEqual({ kind: 'morph', ms: 1800 });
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
    expect(renderer.setLayout).not.toHaveBeenCalled();
    expect(spies.onError).not.toHaveBeenCalled();
  });

  it('shows the new face when the list of people changes under it', async () => {
    await atRest();
    act(() => control.setPeople([person('b')]));
    await flush();
    expect(lastLayout()[1].kind).toBe('morph');
    expect(lastLayout()[0][0].tint).toEqual([200, 200, 200]);
  });

  it('waits for a slow renderer before the flight, and does not cut it', async () => {
    let ready!: (value: unknown) => void;
    mocks.createRenderer.mockImplementation(() => new Promise((resolve) => (ready = resolve)));
    await mount();
    await settle(10);
    await wait(5000);
    expect(control.show.phase).toBe('loading');
    await act(async () => ready(renderer));
    await flush();
    expect(control.show.phase).toBe('intro');
    expect(layouts().map(([, t]) => t.kind)).toEqual(['none', 'intro']);
  });

  it('sends no new layout when the intro ends on its own, and fades in the late photos', async () => {
    await mount();
    await settle(6);
    expect(lastLayout()[1].kind).toBe('intro');
    const sent = layouts().length;
    await wait(3600);
    expect(control.show.phase).toBe('rest');
    expect(layouts()).toHaveLength(sent);
    await settle(4);
    expect(lastLayout()[1]).toEqual({ kind: 'fade', ms: 1800 });
    expect(control.show.phase).toBe('morph');
  });

  it('has no lens and no pick while a new set of photos moves in', async () => {
    const { surface } = await atRest();
    act(() => control.setPhotos(photos('q')));
    await settle(10);
    expect(control.show.phase).toBe('morph');
    renderer.setLens.mockClear();
    move(surface, at(2, 1));
    tap(surface, at(2, 1));
    expect(renderer.setLens.mock.calls.every(([point]) => point === null)).toBe(true);
    expect(spies.onPick).not.toHaveBeenCalled();
    await wait(2100);
    expect(control.show.phase).toBe('rest');
    tap(surface, at(2, 1));
    expect(spies.onPick).toHaveBeenCalledTimes(1);
  });

  it('destroys the renderer on close', async () => {
    const { unmount } = await atRest();
    unmount();
    expect(renderer.destroy).toHaveBeenCalledTimes(1);
  });
});
