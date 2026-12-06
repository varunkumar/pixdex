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
const picks = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, hash: `h${i}` }));
const stored = (count: number) =>
  window.localStorage.setItem('pixdex.slideshow.picks', JSON.stringify({ 'v@x': { Trip: picks(count) } }));
const albums = (...names: string[]) => ({
  albums: names.map((name) => ({
    name, photoCount: 60, coverPhotoId: 'c', coverThumbnailUrl: null, latestDate: null, role: 'viewer' as const,
  })),
  total: names.length,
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
  stored(10);
  stage.frames = vi.fn(() => ({ canvas: {}, draw: vi.fn(), destroy: vi.fn() }) as unknown as FrameSource);
  support.hasWebGpu.mockReturnValue(true);
  support.videoChoice.mockImplementation(async (choices: unknown[]) => choices[0]);
  video.makeVideo.mockResolvedValue({ blob: new Blob(), silent: false });
  capture.takePicture.mockResolvedValue(new Blob());
  music.spans.mockResolvedValue({});
  vi.spyOn(workerApiClient, 'getMe').mockResolvedValue({ email: 'v@x', admin: false });
  vi.spyOn(workerApiClient, 'getAlbumsPage').mockResolvedValue(albums('Trip'));
});
afterEach(() => vi.unstubAllGlobals());

describe('slideshow page', () => {
  it('plays the picked photos in their order, with their thumbnails only', async () => {
    await show();
    expect(workerApiClient.getAlbumsPage).toHaveBeenCalledExactlyOnceWith({ limit: 1, name: 'Trip' });
    expect(props().thumbnails).toEqual(picks(10).map((p) => `/thumbnails/${p.hash}`));
    expect(props()).toMatchObject({ scenes: 3, look: 'drift', still: null });
    expect(props().player.get().holds).toEqual([36_000]);
    expect(screen.getByRole('heading', { name: 'Slideshow of Trip' })).toBeInTheDocument();
    expect(button(/^Length/)).toBeNull();
    expect(button('New mix')).toBeNull();
  });

  it('says that a hidden album was not found, also with picks', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue(albums());
    renderWithRouter(routes, ['/albums/Trip/slideshow']);
    expect(await screen.findByRole('alert')).toHaveTextContent('This album was not found.');
    expect(button('Retry')).toBeNull();
    expect(button('Pick photos')).toBeNull();
    click('Close slideshow');
    await screen.findByText('album page');
  });

  it('offers Retry when the album does not load', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockRejectedValueOnce(new Error('x'));
    renderWithRouter(routes, ['/albums/Trip/slideshow']);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the album.');
    click('Retry');
    await screen.findByTestId('stage');
  });

  it.each([0, 3])('asks for photos with %i picks', async (count) => {
    stored(count);
    const { router } = renderWithRouter(routes, ['/albums/Trip/slideshow']);
    expect(await screen.findByRole('alert')).toHaveTextContent('The slideshow needs 4 photos or more.');
    click('Pick photos');
    await screen.findByText('album page');
    expect(router.state.location.search).toBe('?pick=1');
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('goes to pick mode with "Edit photos"', async () => {
    const { router } = await show();
    click('Edit photos');
    await screen.findByText('album page');
    expect(router.state.location.search).toBe('?pick=1');
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('says that a browser without WebGPU cannot show it, and sends no request', () => {
    support.hasWebGpu.mockReturnValue(false);
    renderWithRouter(routes, ['/albums/Trip/slideshow']);
    expect(screen.getByRole('alert')).toHaveTextContent('This browser cannot show the slideshow.');
    expect(workerApiClient.getAlbumsPage).not.toHaveBeenCalled();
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
    expect(props().player.get().t).toBe(INTRO_MS + 12_000);
    act(() => props().onStep(1));
    expect(props().player.get().t).toBe(INTRO_MS + 24_000);
    await key('ArrowLeft');
    expect(props().player.get().t).toBe(INTRO_MS + 12_000);
    expect(screen.getByRole('slider', { name: 'Timeline' })).toHaveAttribute('aria-valuetext', 'Scene 2 of 3, 0:14 of 0:38');
    await key(' ');
    expect(props().player.get().paused).toBe(false);
  });

  it('saves the look and music for the viewer', async () => {
    await show();
    click('Look: Depth drift');
    fireEvent.click(await screen.findByRole('button', { name: 'Story river' }));
    expect(props().look).toBe('river');
    click('Music: Off');
    fireEvent.click(await screen.findByRole('button', { name: 'Forever' }));
    expect(music.setTrack).toHaveBeenLastCalledWith('forever');
    expect(JSON.parse(window.localStorage.getItem('pixdex.slideshow.show')!)['v@x']).toEqual({ look: 'river', track: 'forever' });
  });

  it('opens a card with its original, pauses, and keeps the show after Back', async () => {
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
    expect(loaded).toEqual(['/api/originals/p3']);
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
      showMs: INTRO_MS + 36_000, introMs: 1500, endMs: 1500, subtitle: 'Trip',
    });
    expect(video.makeVideo.mock.calls[0][0]).toMatchObject({ faces: 1, holds: [39_000] });
    expect(music.spans.mock.calls[0][2]).toBe(INTRO_MS + 39_000);
    expect(capture.saveBlob.mock.calls[0][1]).toMatch(/^pixdex-slideshow-.*\.mp4$/);
  });

  it('gives a phone 4K for the longest show', async () => {
    matching('pointer: coarse');
    stored(20);
    await show();
    expect(props().scenes).toBe(5);
    await waitFor(() => expect(support.videoChoice).toHaveBeenLastCalledWith(support.WIDE_CHOICES));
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
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3');
    const first = props().still!;
    click('Next');
    expect(props().still).toBe(first + 12_000);
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3');
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(video.makeVideo).toHaveBeenCalled());
    expect(video.makeVideo.mock.calls[0][0].sound).toBeUndefined();
  });
});
