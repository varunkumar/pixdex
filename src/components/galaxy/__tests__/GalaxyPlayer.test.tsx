import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameSource } from '../../../mosaic/capture';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { renderWithRouter } from '../../../test/renderWithProviders';
import type { GalaxyData, PersonSummary } from '../../../types/api';
import GalaxyPage from '../GalaxyPage';
import type GalaxyStage from '../GalaxyStage';

const support = vi.hoisted(() => ({ hasWebGpu: vi.fn(), videoChoice: vi.fn() }));
vi.mock('../../../mosaic/support', () => support);
const video = vi.hoisted(() => ({ makeVideo: vi.fn() }));
vi.mock('../../../mosaic/video', () => video);
const music = vi.hoisted(() => ({
  setTrack: vi.fn(), destroy: vi.fn(), spans: vi.fn(), close: vi.fn(), options: null as unknown,
}));
vi.mock('../../../mosaic/music/soundtrack', () => ({
  createSoundtrack: (_player: unknown, options: unknown) => {
    music.options = options;
    return { setTrack: music.setTrack, destroy: music.destroy };
  },
}));
vi.mock('../../../mosaic/music/composer', () => ({ createComposer: () => ({ spans: music.spans, close: music.close }) }));
const capture = vi.hoisted(() => ({ saveBlob: vi.fn(), takePicture: vi.fn() }));
vi.mock('../../../mosaic/capture', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../mosaic/capture')>()),
  ...capture,
}));
const cards = vi.hoisted(() => ({ withCards: vi.fn<(source: unknown, options?: unknown) => unknown>((source) => source) }));
vi.mock('../../../mosaic/cards', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../mosaic/cards')>()),
  ...cards,
}));

type StageProps = Parameters<typeof GalaxyStage>[0];
const stage = vi.hoisted(() => ({ props: null as unknown, frames: null as unknown }));
vi.mock('../GalaxyStage', async () => {
  const { useImperativeHandle } = await import('react');
  function FakeStage({ ref, ...props }: StageProps) {
    stage.props = props;
    useImperativeHandle(ref, () => ({ frames: stage.frames as never }), []);
    return <div data-testid="galaxy" />;
  }
  return { default: FakeStage };
});

const props = () => stage.props as StageProps;
const frames = () => stage.frames as ReturnType<typeof vi.fn>;
const person = (id: string, name: string, photoCount: number): PersonSummary => ({
  id, name, photoCount, faceCount: photoCount, canEdit: true, cover: null,
});
const PEOPLE = [person('a', 'Asha', 40), person('b', 'Bina', 12)];
const DATA: GalaxyData = {
  people: PEOPLE.map((p) => ({ id: p.id, photos: p.photoCount, years: [[2019, 2], [2021, 5]] as [number, number][] })),
  links: [{ a: 'a', b: 'b', photos: 8, years: [[2019, 2], [2021, 6]] }],
};

async function show(o: { ready?: boolean } = {}) {
  renderWithRouter([{ path: '/people/galaxy', element: <GalaxyPage /> }], ['/people/galaxy']);
  await screen.findByTestId('galaxy');
  act(() => props().player.start(Date.now()));
  if (o.ready !== false) act(() => props().onReady(true));
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  stage.frames = vi.fn(() => ({ canvas: {}, draw: vi.fn(), destroy: vi.fn() }) as unknown as FrameSource);
  support.hasWebGpu.mockReturnValue(true);
  support.videoChoice.mockResolvedValue({ width: 1080, height: 1080, bitrate: 1, codec: 'avc1' });
  video.makeVideo.mockResolvedValue({ blob: new Blob(), silent: false });
  capture.takePicture.mockResolvedValue(new Blob());
  music.spans.mockResolvedValue({});
  vi.spyOn(workerApiClient, 'getMe').mockResolvedValue({ email: 'v@x', admin: false });
  vi.spyOn(workerApiClient, 'getPeople').mockResolvedValue(PEOPLE);
  vi.spyOn(workerApiClient, 'getGalaxy').mockResolvedValue(DATA);
});
afterEach(() => vi.unstubAllGlobals());

describe('galaxy player', () => {
  it('has a bar that plays, pauses and shows the year on its timeline', async () => {
    await show();
    click('Pause');
    expect(props().player.get().paused).toBe(true);
    const timeline = screen.getByRole('slider', { name: 'Timeline' });
    fireEvent.change(timeline, { target: { value: '4600' } });
    expect(props().player.get().t).toBe(4600);
    expect(timeline).toHaveAttribute('aria-valuetext', '2021, 0:04 of 0:12');
    fireEvent.change(timeline, { target: { value: '9000' } });
    expect(timeline).toHaveAttribute('aria-valuetext', 'All years, 0:09 of 0:12');
  });

  it('selects a person from the People list', async () => {
    await show();
    click('People');
    fireEvent.click(await screen.findByRole('button', { name: 'Show Bina' }));
    expect(props().selection).toEqual({ kind: 'person', id: 'b' });
    expect(props().player.get().paused).toBe(true);
  });

  it('saves the music and the time for each year, and stays on the same moment', async () => {
    await show();
    click('Music: Off');
    fireEvent.click(await screen.findByRole('button', { name: 'Forever' }));
    expect(music.setTrack).toHaveBeenLastCalledWith('forever');
    act(() => props().player.seek(5500, 0)); // halfway through the second year
    click('Time for each year');
    fireEvent.change(await screen.findByRole('slider', { name: 'Seconds for each year' }), { target: { value: '4' } });
    expect(props().yearMs).toBe(4000);
    // Still halfway through the second year.
    expect(props().player.get().t).toBe(2500 + 4000 + 2000);
    expect(JSON.parse(window.localStorage.getItem('pixdex.galaxy.show')!)['v@x']).toEqual({ track: 'forever', yearMs: 4000 });
    const spans = (music.options as { spans: (s: unknown) => { start: number; ms: number }[] }).spans(props().player.get());
    expect(spans[spans.length - 1].start + spans[spans.length - 1].ms).toBeCloseTo(2500 + 14000);
  });

  it('keeps the same place in the final hold when the year time changes', async () => {
    await show();
    act(() => props().player.seek(2500 + 4000 + 1000, 0));
    click('Time for each year');
    fireEvent.change(await screen.findByRole('slider', { name: 'Seconds for each year' }), { target: { value: '5' } });
    expect(props().player.get().t).toBe(2500 + 10000 + 1000);
  });

  it('shows picture and video only after the face pictures settled', async () => {
    await show({ ready: false });
    expect(button('Save picture')).toBeNull();
    expect(button('Download video')).toBeNull();
    act(() => props().onReady(true));
    expect(button('Save picture')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Download video' })).toBeInTheDocument();
  });

  it('has no video button when the browser cannot encode it', async () => {
    support.videoChoice.mockResolvedValue(null);
    await show();
    await act(async () => {});
    expect(button('Download video')).toBeNull();
    expect(button('Save picture')).toBeInTheDocument();
  });

  it('in the PixdeX app, hides Save picture and a video that the app cannot share', async () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone) PixdeXApp/1');
    try {
      await show();
      await act(async () => {});
      expect(button('Save picture')).toBeNull();
      // jsdom has no navigator.canShare, as a web view that cannot share files.
      expect(button('Download video')).toBeNull();
    } finally {
      agent.mockRestore();
    }
  });

  it('saves a picture with the year and no cards', async () => {
    await show();
    act(() => props().player.seek(4600, 0));
    click('Save picture');
    await waitFor(() => expect(capture.saveBlob).toHaveBeenCalled());
    expect(frames()).toHaveBeenCalledWith(4000, false);
    expect(capture.takePicture.mock.calls[0][1]).toBe(4600);
    const options = cards.withCards.mock.calls[0][1] as unknown as { introMs?: number; endMs?: number; over: (c: unknown, t: number, s: number) => void };
    expect(options.introMs).toBeUndefined();
    expect(options.endMs).toBeUndefined();
    const context = { fillText: vi.fn() };
    options.over(context, 4600, 1000);
    expect(context.fillText).toHaveBeenCalledWith('2021', 50, 50);
    context.fillText.mockClear();
    options.over(context, 100, 1000);
    expect(context.fillText).not.toHaveBeenCalled();
    expect(capture.saveBlob.mock.calls[0][1]).toMatch(/^pixdex-galaxy-.*\.png$/);
  });

  it('makes a video with both cards, its music and the name of the galaxy', async () => {
    video.makeVideo.mockImplementation(async (o: { sound?: () => Promise<unknown> }) => {
      await o.sound!();
      return { blob: new Blob(), silent: false };
    });
    await show();
    click('Music: Off');
    fireEvent.click(await screen.findByRole('button', { name: 'Sunshine' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(capture.saveBlob).toHaveBeenCalled());
    const total = 2500 + 4000 + 6000;
    expect(frames()).toHaveBeenCalledWith(1080, true);
    expect(cards.withCards.mock.calls[0][1]).toMatchObject({ showMs: total, introMs: 1500, endMs: 1500, subtitle: 'People Galaxy' });
    expect(video.makeVideo.mock.calls[0][0]).toMatchObject({ faces: 1, holds: [total - 2500 + 3000] });
    const [track, spans, length] = music.spans.mock.calls[0];
    expect([track, length]).toEqual(['sunshine', total + 3000]);
    expect(spans[spans.length - 1].start + spans[spans.length - 1].ms).toBeCloseTo(total + 3000);
    expect(capture.saveBlob.mock.calls[0][1]).toMatch(/^pixdex-galaxy-.*\.mp4$/);
  });

  it('holds the screen still while it makes a video', async () => {
    video.makeVideo.mockReturnValue(new Promise(() => {}));
    await show();
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(props().locked).toBe(true));
    expect(screen.getByRole('button', { name: 'Cancel video' })).toBeInTheDocument();
  });

  it('asks before Close or Escape ends a video', async () => {
    video.makeVideo.mockReturnValue(new Promise(() => {}));
    await show();
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(props().locked).toBe(true));
    click('Close galaxy');
    expect(screen.getByRole('heading', { name: 'Leave and lose the video?' })).toBeInTheDocument();
    click('Stay');
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'People Galaxy' }), { key: 'Escape' });
    expect(screen.getByRole('heading', { name: 'Leave and lose the video?' })).toBeInTheDocument();
    click('Stay');
    expect(screen.getByTestId('galaxy')).toBeInTheDocument();
  });

  it('keeps only picture and video with reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }));
    await show();
    expect(button('Play')).toBeNull();
    expect(button('Pause')).toBeNull();
    expect(button(/^Music/)).toBeNull();
    expect(button('Time for each year')).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Timeline' })).toBeNull();
    expect(button('People')).toBeInTheDocument();
    expect(button('Save picture')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(video.makeVideo).toHaveBeenCalled());
    expect(video.makeVideo.mock.calls[0][0].sound).toBeUndefined();
  });
});
