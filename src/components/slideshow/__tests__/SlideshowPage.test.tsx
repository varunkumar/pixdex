import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameSource } from '../../../mosaic/capture';
import { INTRO_MS } from '../../../mosaic/timeline';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { leaveAndGoBack, renderWithRouter } from '../../../test/renderWithProviders';
import SlideshowPage from '../SlideshowPage';
import type SlideshowStage from '../SlideshowStage';

const support = vi.hoisted(() => ({
  hasWebGpu: vi.fn(),
  videoChoice: vi.fn(),
  WIDE_CHOICES: [{ width: 3840 }, { width: 1920 }],
}));
vi.mock('../../../mosaic/support', () => support);
const video = vi.hoisted(() => ({ makeVideo: vi.fn() }));
vi.mock('../../../mosaic/video', () => video);
const music = vi.hoisted(() => ({ setTrack: vi.fn(), destroy: vi.fn(), spans: vi.fn(), close: vi.fn() }));
vi.mock('../../../mosaic/music/soundtrack', () => ({
  createSoundtrack: () => ({ setTrack: music.setTrack, destroy: music.destroy }),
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

type StageProps = Parameters<typeof SlideshowStage>[0];
const stage = vi.hoisted(() => ({ props: null as unknown, frames: null as unknown, mounts: 0 }));
vi.mock('../SlideshowStage', () => {
  function FakeStage(props: { ref?: { current: unknown } }) {
    stage.props = props;
    if (props.ref) props.ref.current = { frames: stage.frames };
    useEffect(() => void stage.mounts++, []);
    return <div data-testid="stage" />;
  }
  return { default: FakeStage };
});

const props = () => stage.props as StageProps;
const frames = () => stage.frames as ReturnType<typeof vi.fn>;
const pool = (count: number) => ({
  total: count,
  photos: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, hash: `h${i}`, bucket: Math.floor(i / 9), rank: (i % 9) + 1 })),
});
const routes = [
  { path: '/albums/:name/slideshow', element: <SlideshowPage /> },
  { path: '/albums/:name', element: <p>album page</p> },
  { path: '/photos/:id', element: <p>photo page</p> },
  { path: '/elsewhere', element: <p>elsewhere</p> },
];
async function show(o: { ready?: boolean } = {}) {
  const view = renderWithRouter(routes, ['/albums/Trip/slideshow']);
  await screen.findByTestId('stage');
  act(() => props().player.start(Date.now()));
  if (o.ready !== false) act(() => props().onReady(true));
  return view;
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const key = (name: string) => act(() => void fireEvent.keyDown(screen.getByRole('dialog', { name: 'Slideshow' }), { key: name }));
const matching = (...queries: string[]) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: queries.some((q) => query.includes(q)),
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  }));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  stage.mounts = 0;
  stage.frames = vi.fn(() => ({ canvas: {}, draw: vi.fn(), destroy: vi.fn() }) as unknown as FrameSource);
  support.hasWebGpu.mockReturnValue(true);
  support.videoChoice.mockImplementation(async (choices: unknown[]) => choices[0]);
  video.makeVideo.mockResolvedValue({ blob: new Blob(), silent: false });
  capture.takePicture.mockResolvedValue(new Blob());
  music.spans.mockResolvedValue({});
  vi.spyOn(workerApiClient, 'getMe').mockResolvedValue({ email: 'v@x', admin: false });
  vi.spyOn(workerApiClient, 'getSlideshow').mockResolvedValue(pool(450));
});
afterEach(() => vi.unstubAllGlobals());

describe('slideshow page', () => {
  it('asks for the album once and gives 100 photos for 1 minute', async () => {
    await show();
    expect(workerApiClient.getSlideshow).toHaveBeenCalledExactlyOnceWith('Trip');
    expect(props().thumbnails).toHaveLength(100);
    expect(props()).toMatchObject({ scenes: 10, look: 'drift', still: null });
    expect(screen.getByRole('heading', { name: 'Slideshow of Trip' })).toBeInTheDocument();
  });

  it.each([
    [404, 'This album was not found.', false],
    [429, 'Too many requests. Try again in one minute.', true],
    [500, 'Could not load the photos.', true],
  ])('tells of a %i answer', async (code, text, retry) => {
    vi.mocked(workerApiClient.getSlideshow).mockRejectedValue(Object.assign(new Error('x'), { status: code }));
    renderWithRouter(routes, ['/albums/Trip/slideshow']);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(button('Retry') !== null).toBe(retry);
    click('Close slideshow');
    await screen.findByText('album page');
  });

  it('needs 12 photos and WebGPU', async () => {
    vi.mocked(workerApiClient.getSlideshow).mockResolvedValue(pool(11));
    renderWithRouter(routes, ['/albums/Trip/slideshow']);
    expect(await screen.findByRole('alert')).toHaveTextContent('The slideshow needs 12 photos or more.');
  });

  it('says that a browser without WebGPU cannot show it, and sends no request', () => {
    support.hasWebGpu.mockReturnValue(false);
    renderWithRouter(routes, ['/albums/Trip/slideshow']);
    expect(screen.getByRole('alert')).toHaveTextContent('This browser cannot show the slideshow.');
    expect(workerApiClient.getSlideshow).not.toHaveBeenCalled();
  });

  it('retries a stage failure with a new stage', async () => {
    await show();
    act(() => props().onError('pictures'));
    expect(screen.getByRole('alert')).toHaveTextContent('The photos did not load.');
    click('Retry');
    await screen.findByTestId('stage');
    expect(stage.mounts).toBe(2);
  });

  it('plays, pauses, steps scenes with keys and swipes, and has a timeline', async () => {
    await show();
    click('Pause');
    expect(props().player.get().paused).toBe(true);
    await key('ArrowRight');
    expect(props().player.get().t).toBe(INTRO_MS + 6000);
    act(() => props().onStep(1));
    expect(props().player.get().t).toBe(INTRO_MS + 12_000);
    await key('ArrowLeft');
    expect(props().player.get().t).toBe(INTRO_MS + 6000);
    expect(screen.getByRole('slider', { name: 'Timeline' })).toHaveAttribute('aria-valuetext', 'Scene 2 of 10, 0:08 of 1:02');
    await key(' ');
    expect(props().player.get().paused).toBe(false);
  });

  it('saves the look, length and music for the viewer, and a longer length has more photos', async () => {
    await show();
    click('Look: Depth drift');
    fireEvent.click(await screen.findByRole('button', { name: 'Story river' }));
    expect(props().look).toBe('river');
    click('Music: Off');
    fireEvent.click(await screen.findByRole('button', { name: 'Forever' }));
    expect(music.setTrack).toHaveBeenLastCalledWith('forever');
    act(() => props().player.seek(30_000, 0));
    click('Length: 1 min');
    fireEvent.click(await screen.findByRole('button', { name: '3 minutes' }));
    await waitFor(() => expect(props().thumbnails).toHaveLength(300));
    expect(props().scenes).toBe(30);
    expect(props().player.get().t).toBe(0);
    expect(props().player.get().holds).toEqual([180_000]);
    expect(JSON.parse(window.localStorage.getItem('pixdex.slideshow.show')!)['v@x']).toEqual({
      look: 'river', minutes: 3, track: 'forever',
    });
  });

  it('shows no length choice for a small album, and a shorter show', async () => {
    vi.mocked(workerApiClient.getSlideshow).mockResolvedValue(pool(40));
    await show();
    expect(button(/^Length/)).toBeNull();
    expect(props().scenes).toBe(4);
  });

  it('picks other photos with "New mix", from the start', async () => {
    await show();
    const before = props().thumbnails.join();
    act(() => props().player.seek(30_000, 0));
    click('New mix');
    expect(props().thumbnails.join()).not.toBe(before);
    expect(props().player.get().t).toBe(0);
  });

  it('opens a card with the thumbnail only, pauses, and keeps the show after Back', async () => {
    vi.spyOn(workerApiClient, 'getPhoto').mockResolvedValue({} as never);
    const loaded: string[] = [];
    vi.stubGlobal('Image', class { set src(value: string) { loaded.push(value); } decode = () => Promise.resolve(); });
    const { router } = await show();
    const seed = props().seed;
    act(() => props().player.seek(20_000, 0));
    act(() => props().onPick({ index: 3, x: 1, y: 2, size: 100 }));
    expect(props().player.get().paused).toBe(true);
    expect(props().locked).toBe(true);
    expect(screen.getByAltText('Selected photo')).toHaveAttribute('src', `/api${props().thumbnails[3]}`);
    expect(loaded).toEqual([]);
    await act(async () => click('Open photo'));
    await screen.findByText('photo page');
    await act(() => router.navigate(-1));
    await screen.findByTestId('stage');
    expect(props().seed).toBe(seed);
    expect(props().player.get()).toMatchObject({ t: 20_000, paused: true });
    await leaveAndGoBack(router);
    await screen.findByTestId('stage');
    expect(props().seed).toBe(seed);
  });

  it('shows picture and video only after the first photos', async () => {
    await show({ ready: false });
    expect(button('Save picture')).toBeNull();
    expect(button('Download video')).toBeNull();
    act(() => props().onReady(true));
    expect(button('Save picture')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Download video' })).toBeInTheDocument();
  });

  it('saves a 4K picture of the moment, with no card', async () => {
    await show();
    act(() => props().player.seek(9000, 0));
    click('Save picture');
    await waitFor(() => expect(capture.saveBlob).toHaveBeenCalled());
    expect(frames()).toHaveBeenCalledWith(3840, 2160, false);
    expect(cards.withCards).not.toHaveBeenCalled();
    expect(capture.takePicture.mock.calls[0][1]).toBe(9000);
    expect(capture.saveBlob.mock.calls[0][1]).toMatch(/^pixdex-slideshow-.*\.png$/);
  });

  it('makes a video with both cards, the album name and the music', async () => {
    video.makeVideo.mockImplementation(async (o: { sound?: () => Promise<unknown> }) => {
      await o.sound!();
      return { blob: new Blob(), silent: false };
    });
    await show();
    click('Music: Off');
    fireEvent.click(await screen.findByRole('button', { name: 'Sunshine' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(capture.saveBlob).toHaveBeenCalled());
    expect(frames()).toHaveBeenCalledWith(3840, undefined, true);
    expect(cards.withCards.mock.calls[0][1]).toMatchObject({
      showMs: INTRO_MS + 60_000, introMs: 1500, endMs: 1500, subtitle: 'Trip',
    });
    expect(video.makeVideo.mock.calls[0][0]).toMatchObject({ faces: 1, holds: [63_000] });
    expect(music.spans.mock.calls[0][2]).toBe(INTRO_MS + 63_000);
    expect(capture.saveBlob.mock.calls[0][1]).toMatch(/^pixdex-slideshow-.*\.mp4$/);
  });

  it('gives a phone 4K for 1 minute only', async () => {
    matching('pointer: coarse');
    await show();
    await waitFor(() => expect(support.videoChoice).toHaveBeenLastCalledWith(support.WIDE_CHOICES));
    click('Length: 1 min');
    fireEvent.click(await screen.findByRole('button', { name: '2 minutes' }));
    await waitFor(() => expect(support.videoChoice).toHaveBeenLastCalledWith([{ width: 1920 }]));
  });

  it('asks before an unsaved video is lost', async () => {
    video.makeVideo.mockReturnValue(new Promise(() => {}));
    await show();
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(props().locked).toBe(true));
    click('Close slideshow');
    expect(screen.getByRole('heading', { name: 'Leave and lose the video?' })).toBeInTheDocument();
    click('Stay');
    expect(screen.getByTestId('stage')).toBeInTheDocument();
  });

  it('shows still moments with reduced motion, with no play or music, and a silent video', async () => {
    matching('prefers-reduced-motion');
    window.innerWidth = 1280;
    window.innerHeight = 800;
    await show();
    expect(button('Play')).toBeNull();
    expect(button('Pause')).toBeNull();
    expect(button(/^Music/)).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Timeline' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 10');
    const first = props().still!;
    click('Next');
    expect(props().still).toBe(first + 6000);
    expect(screen.getByRole('status')).toHaveTextContent('2 of 10');
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(video.makeVideo).toHaveBeenCalled());
    expect(video.makeVideo.mock.calls[0][0].sound).toBeUndefined();
  });
});
