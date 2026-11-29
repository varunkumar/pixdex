import { act, fireEvent, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME, project } from '../../../galaxy/camera';
import { findGroups } from '../../../galaxy/groups';
import { layoutGalaxy } from '../../../galaxy/layout';
import type { Scene } from '../../../galaxy/scene';
import { playerHolds } from '../../../galaxy/timeline';
import { createPlayer } from '../../../mosaic/player';
import type { SerializedFace } from '../../../types/api';
import GalaxyStage, { type GalaxyStageHandle } from '../GalaxyStage';

const renderer = vi.hoisted(() => ({ create: vi.fn(), scenes: [] as unknown[], faces: [] as number[], snapshots: [] as unknown[] }));
vi.mock('../../../galaxy/renderer', () => ({ createGalaxyRenderer: renderer.create }));
const pictures = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('../../../mosaic/pictures', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../mosaic/pictures')>()),
  loadFaceBitmap: pictures.load,
}));

const SIZE = { width: 400, height: 800 };
const data = {
  people: ['a', 'b', 'c'].map((id) => ({ id, photos: 20, years: [[2020, 20]] as [number, number][] })),
  links: [{ a: 'a', b: 'b', photos: 5, years: [[2020, 5]] as [number, number][] }],
};
const groups = findGroups(data);
const layout = layoutGalaxy(data, groups);
const cover = { id: 'f', photoId: 'p', bbox: { x: 0, y: 0, w: 1, h: 1 }, thumbnailUrl: '/t' } as SerializedFace;
const people = [
  { id: 'a', name: 'Asha', cover },
  { id: 'b', name: 'Bina', cover },
  { id: 'c', name: 'Unnamed person', cover: null },
];

let frames: FrameRequestCallback[];
const nextFrame = () => act(() => frames.splice(0).forEach((run) => run(performance.now())));
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));
const scene = () => renderer.scenes[renderer.scenes.length - 1] as Scene;

beforeEach(() => {
  frames = [];
  renderer.scenes.length = renderer.faces.length = 0;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...SIZE, left: 0, top: 0 } as DOMRect);
  pictures.load.mockReset().mockImplementation(async () => ({ close: vi.fn() }));
  renderer.create.mockReset().mockImplementation(async () => ({
    resize: vi.fn(),
    setFace: (slot: number) => renderer.faces.push(slot),
    draw: (next: Scene) => renderer.scenes.push(next),
    snapshot: () => ({ canvas: {}, draw: (next: Scene) => renderer.snapshots.push(next), destroy: vi.fn() }),
    destroy: vi.fn(),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mount(o: Partial<Parameters<typeof GalaxyStage>[0]> = {}) {
  const player = createPlayer({ faces: 1, t: 0, paused: true, reduced: false, holds: playerHolds(1, 2000) });
  // The finished galaxy: past the one year.
  player.seek(8000, 0);
  const onPick = vi.fn();
  const onReady = vi.fn();
  const onCamera = vi.fn();
  const onMove = vi.fn();
  const ref = createRef<GalaxyStageHandle>();
  const props = {
    data, groups, layout, people, years: [2020], yearMs: 2000, player, selection: { kind: 'none' as const },
    camera: HOME, moved: {}, locked: false, full: false, reduced: false, label: 'People Galaxy', onPick, onReady,
    onCamera, onMove,
    onError: vi.fn(), ...o,
  };
  const view = render(<GalaxyStage {...props} ref={ref} />);
  await settle();
  await nextFrame();
  const stage = view.container.querySelector('.pdx-galaxy-stage')!;
  /** The screen place of a face in the last scene. */
  const at = (id: string) => {
    const i = scene().faceIds.indexOf(id);
    return { clientX: scene().faces[i * 8], clientY: scene().faces[i * 8 + 1] };
  };
  const pointer = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', id: number, x: number, y: number) =>
    fireEvent[type](stage, { pointerId: id, clientX: x, clientY: y, button: 0 });
  const tap = (x: number, y: number) => {
    pointer('pointerDown', 1, x, y);
    pointer('pointerUp', 1, x, y);
  };
  return { view, props, ref, stage, at, pointer, tap, onPick, onReady, onCamera, onMove };
}

describe('GalaxyStage', () => {
  it('draws the galaxy with the pictures of people who have a cover', async () => {
    const { onReady, view } = await mount();
    expect(scene().faceIds.sort()).toEqual(['a', 'b', 'c']);
    expect(renderer.faces.sort()).toEqual([0, 1]);
    expect(onReady).toHaveBeenLastCalledWith(true);
    expect(view.container.textContent).toContain('Unnamed person');
  });

  it('keeps the galaxy usable when a face picture fails', async () => {
    pictures.load.mockRejectedValue(new Error('no picture'));
    const { onReady, props, at, tap, onPick } = await mount();
    expect(onReady).toHaveBeenLastCalledWith(true);
    expect(props.onError).not.toHaveBeenCalled();
    const { clientX, clientY } = at('c');
    tap(clientX, clientY);
    expect(onPick).toHaveBeenCalledWith({ kind: 'person', id: 'c' });
  });

  it('picks a tapped face, and nothing on empty space', async () => {
    const { at, tap, onPick } = await mount();
    const { clientX, clientY } = at('a');
    tap(clientX, clientY);
    expect(onPick).toHaveBeenLastCalledWith({ kind: 'person', id: 'a' });
    tap(-300, -300);
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it('turns on a drag of empty space and picks nothing', async () => {
    const { pointer, onPick, onCamera, onMove } = await mount();
    pointer('pointerDown', 1, 5, 5);
    pointer('pointerMove', 1, 65, 5);
    pointer('pointerUp', 1, 65, 5);
    expect(onPick).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
    expect(onCamera.mock.lastCall![0].yaw).toBeLessThan(HOME.yaw);
  });

  it('moves a dragged face with the finger, without a turn or a pick', async () => {
    const { at, pointer, onPick, onCamera, onMove } = await mount();
    const from = at('a');
    pointer('pointerDown', 1, from.clientX, from.clientY);
    pointer('pointerMove', 1, from.clientX + 30, from.clientY + 20);
    pointer('pointerMove', 1, from.clientX + 60, from.clientY + 40);
    await nextFrame();
    expect(at('a').clientX).toBeCloseTo(from.clientX + 60, 0);
    expect(at('a').clientY).toBeCloseTo(from.clientY + 40, 0);
    pointer('pointerUp', 1, from.clientX + 60, from.clientY + 40);
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove.mock.lastCall![0]).toBe('a');
    expect(onPick).not.toHaveBeenCalled();
    expect(onCamera).not.toHaveBeenCalled();
  });

  it('keeps the camera still while the selected face is dragged', async () => {
    const { at, pointer } = await mount({ selection: { kind: 'person', id: 'a' }, reduced: true });
    const from = at('a');
    const other = at('c');
    pointer('pointerDown', 1, from.clientX, from.clientY);
    pointer('pointerMove', 1, from.clientX + 90, from.clientY);
    await nextFrame();
    expect(at('a').clientX).toBeCloseTo(from.clientX + 90, 0);
    expect(Math.abs(at('c').clientX - other.clientX)).toBeLessThan(45);
  });

  it('draws a face at its saved place in the galaxy and in a picture', async () => {
    const place: [number, number, number] = [0.5, 0.5, 0];
    const { at, ref } = await mount({ moved: { a: place } });
    const wanted = project(place, HOME, SIZE.width, SIZE.height);
    expect(at('a').clientX).toBeCloseTo(wanted.x, 0);
    ref.current!.frames(1000, false)!.draw(8000);
    const picture = renderer.snapshots[renderer.snapshots.length - 1] as Scene;
    const i = picture.faceIds.indexOf('a');
    expect(picture.faces[i * 8]).toBeCloseTo(project(place, HOME, picture.width, picture.height).x, 0);
  });

  it('zooms with a pinch, and a finger that lifts after a pinch selects nothing', async () => {
    const { at, pointer, onPick, onCamera } = await mount();
    const { clientX, clientY } = at('a');
    pointer('pointerDown', 1, clientX, clientY);
    pointer('pointerDown', 2, clientX + 100, clientY);
    pointer('pointerMove', 2, clientX + 200, clientY);
    pointer('pointerUp', 2, clientX + 200, clientY);
    pointer('pointerUp', 1, clientX, clientY);
    expect(onPick).not.toHaveBeenCalled();
    expect(onCamera.mock.lastCall![0].zoom).toBeGreaterThan(1.5);
  });

  it('keeps the zoom of the wheel inside its limits', async () => {
    const { stage, onCamera } = await mount();
    for (let i = 0; i < 40; i++) fireEvent.wheel(stage, { deltaY: -500 });
    expect(onCamera.mock.lastCall![0].zoom).toBe(4);
    for (let i = 0; i < 40; i++) fireEvent.wheel(stage, { deltaY: 500 });
    expect(onCamera.mock.lastCall![0].zoom).toBe(0.6);
  });

  it('draws no frame while it is locked', async () => {
    const { view, props, ref } = await mount();
    view.rerender(<GalaxyStage {...props} locked ref={ref} />);
    await nextFrame();
    const count = renderer.scenes.length;
    await nextFrame();
    await nextFrame();
    expect(renderer.scenes).toHaveLength(count);
  });

  it('draws no frame while the page is hidden', async () => {
    await mount();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await nextFrame();
    const count = renderer.scenes.length;
    await nextFrame();
    expect(renderer.scenes).toHaveLength(count);
  });

  it('rests with reduced motion, with no moving light', async () => {
    await mount({ reduced: true });
    await nextFrame();
    expect(frames).toHaveLength(0);
    expect(scene().links[11]).toBe(0);
  });

  it('gives a video its own camera and a picture the camera of the viewer', async () => {
    renderer.snapshots.length = 0;
    const { ref } = await mount({ selection: { kind: 'person', id: 'a' } });
    ref.current!.frames(1000, true)!.draw(0);
    ref.current!.frames(1000, false)!.draw(8000);
    const [video, picture] = renderer.snapshots as Scene[];
    expect(video.faceIds).toEqual([]);
    expect([...picture.faces].filter((_, i) => i % 8 === 6)).toEqual([0, 0, 0]);
    const middle = project(layout.get('a')!, { ...HOME }, picture.width, picture.height);
    const i = picture.faceIds.indexOf('a');
    // No selection: the person is not in the middle of the view.
    expect(picture.faces[i * 8]).toBeCloseTo(middle.x, 0);
  });

  it('reports a renderer that does not start', async () => {
    renderer.create.mockRejectedValue(new Error('no gpu'));
    const { props, ref } = await mount();
    expect(props.onError).toHaveBeenCalled();
    expect(ref.current!.frames(100, false)).toBeNull();
  });
});
