import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayer } from '../../../mosaic/player';
import SlideshowStage, { type SlideshowStageHandle } from '../SlideshowStage';

const view = () => ({ photos: new Set<number>(), sharp: new Set<number>(), setPhoto: vi.fn(), has: vi.fn(), draw: vi.fn() });
const gpu = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../../../slideshow/renderer', () => ({ createSlideshowRenderer: gpu.create }));
const pictures = vi.hoisted(() => ({ failed: false, original: (): Promise<boolean> => Promise.resolve(false) }));
vi.mock('../../../slideshow/pictures', () => ({
  createPhotoStore: () => {
    const sharp = new Set<number>();
    return {
      load: async () => {},
      sharpen: async (i: number) => {
        const got = await pictures.original();
        if (got) sharp.add(i);
        return got;
      },
      sharp: (i: number) => sharp.has(i),
      sharpFailed: () => false,
      bitmap: async () => ({ close() {} }),
      aspect: () => 1.5,
      failed: () => pictures.failed,
      destroy() {},
    };
  },
}));

let screenView: ReturnType<typeof view>;
let still: ReturnType<typeof view>;
const holding = (v: ReturnType<typeof view>) => {
  v.setPhoto.mockImplementation((i: number, _bitmap: unknown, _aspect: number, sharp: boolean) => {
    v.photos.add(i);
    if (sharp) v.sharp.add(i);
  });
  v.has.mockImplementation((i: number, sharp?: boolean) => (sharp ? v.sharp : v.photos).has(i));
  return v;
};
beforeEach(() => {
  pictures.failed = false;
  pictures.original = () => Promise.resolve(false);
  screenView = holding(view());
  still = holding(view());
  gpu.create.mockReset().mockResolvedValue({
    ...screenView,
    resize: vi.fn(),
    clear: vi.fn(),
    destroy: vi.fn(),
    snapshot: () => ({ ...still, canvas: {}, destroy: vi.fn() }),
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 960, height: 540 } as DOMRect);
});
afterEach(() => vi.unstubAllGlobals());

function show(o: { quiet?: boolean; still?: number | null } = {}) {
  const player = createPlayer({ faces: 1, t: 0, paused: true, reduced: false, holds: [60_000] });
  const calls = { onPick: vi.fn(), onStep: vi.fn(), onReady: vi.fn(), onError: vi.fn() };
  const ref = createRef<SlideshowStageHandle>();
  render(
    <SlideshowStage
      ref={ref}
      thumbnails={Array.from({ length: 20 }, (_, i) => `/thumbnails/${i}`)}
      ids={Array.from({ length: 20 }, (_, i) => `${i}`)}
      look="table" seed={1} scenes={5} player={player} still={o.still === undefined ? 9000 : o.still}
      locked={false} full={false} quiet={o.quiet} label="Slideshow of Trip" {...calls}
    />
  );
  return { ...calls, player, ref };
}
const surface = () => screen.getByRole('img', { name: 'Slideshow of Trip' }).parentElement!;
const drag = (from: [number, number], to: [number, number]) => {
  fireEvent.pointerDown(surface(), { pointerId: 1, button: 0, clientX: from[0], clientY: from[1] });
  fireEvent.pointerUp(surface(), { pointerId: 1, clientX: to[0], clientY: to[1] });
};

describe('SlideshowStage', () => {
  it('loads the first scenes, draws and starts the player', async () => {
    const { onReady, player } = show();
    await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    expect(screenView.photos.size).toBe(8);
    await waitFor(() => expect(screenView.draw).toHaveBeenCalled());
    expect(player.get().started).toBe(true);
  });

  it('starts on thumbnails, and shows each original when it arrives', async () => {
    let arrive!: (got: boolean) => void;
    const original = new Promise<boolean>((done) => (arrive = done));
    pictures.original = () => original;
    const { onReady } = show();
    await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    expect(screenView.photos.size).toBe(8);
    expect(screenView.sharp.size).toBe(0);
    await act(async () => arrive(true));
    await waitFor(() => expect(screenView.sharp.size).toBe(8));
  });

  it('puts the originals into a video before it draws', async () => {
    pictures.original = () => Promise.resolve(true);
    const { ref, onReady } = show();
    await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    const source = ref.current!.frames(3840, 2160, true)!;
    await act(() => source.prepare!(0));
    expect(still.sharp.size).toBe(8);
  });

  it('tells when no picture of the first scenes loads', async () => {
    pictures.failed = true;
    const { onError, onReady } = show();
    await waitFor(() => expect(onError).toHaveBeenCalledWith('pictures'));
    expect(onReady).not.toHaveBeenCalledWith(true);
  });

  it('tells when the browser cannot draw', async () => {
    gpu.create.mockRejectedValue(new Error('no'));
    const { onError } = show();
    await waitFor(() => expect(onError).toHaveBeenCalledWith('device'));
  });

  it('steps with a swipe and picks the photo of a tap', async () => {
    const { onStep, onPick, onReady } = show();
    await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    await waitFor(() => expect(screenView.draw).toHaveBeenCalled());
    drag([500, 200], [300, 210]);
    drag([300, 200], [500, 210]);
    expect(onStep.mock.calls).toEqual([[1], [-1]]);
    drag([500, 200], [500, 320]); // down: no swipe and no tap
    expect(onPick).not.toHaveBeenCalled();
    // A print of the table lies at this place.
    drag([260, 146], [260, 146]);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ index: expect.any(Number), size: expect.any(Number) }));
  });

  it('does nothing for a press while the controls are hidden', async () => {
    const { onStep, onPick, onReady } = show({ quiet: true });
    await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    drag([500, 200], [300, 200]);
    drag([260, 146], [260, 146]);
    expect(onStep).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('gives a frame source that loads its own photos before a draw', async () => {
    const { ref, onReady } = show();
    expect(ref.current!.frames(3840, 2160, true)).toBeNull();
    await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    const source = ref.current!.frames(3840, 2160, true)!;
    await act(() => source.prepare!(2500 + 3.5 * 12_000));
    expect([...still.photos].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 8));
    source.draw(2500 + 3.5 * 12_000);
    expect(still.draw.mock.calls[0][0]).toMatchObject({ width: 1920, height: 1080 });
  });
});
