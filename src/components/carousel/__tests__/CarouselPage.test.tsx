import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import type { Player } from '../../../mosaic/player';
import { leaveAndGoBack, renderWithRouter } from '../../../test/renderWithProviders';
import CarouselPage from '../CarouselPage';

const wake = vi.hoisted(() => ({ release: vi.fn(), keepAwake: vi.fn() }));
vi.mock('../../../mosaic/wakeLock', () => ({ keepAwake: wake.keepAwake }));

const music = vi.hoisted(() => ({ setTrack: vi.fn(), destroy: vi.fn(), players: [] as Player[] }));
vi.mock('../../../mosaic/music/soundtrack', () => ({
  createSoundtrack: (player: Player) => {
    music.players.push(player);
    return { setTrack: music.setTrack, destroy: music.destroy };
  },
}));
const heard = () => music.players[music.players.length - 1];
const sounds = () => heard().playing(Date.now());
const pick = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: /^Music/ }));
  fireEvent.click(await screen.findByRole('button', { name }));
};
const saved = () => JSON.parse(window.localStorage.getItem('pixdex.carousel.show') ?? '{}');

/** Stands for the loader of an original: the test says when and how it ends. */
class FakeImage {
  static all: FakeImage[] = [];
  url = '';
  cancelled = false;
  ready!: () => void;
  fail!: () => void;
  constructor() {
    FakeImage.all.push(this);
  }
  set src(url: string) {
    if (url) this.url = url;
    else this.cancelled = true;
  }
  decode() {
    return new Promise<void>((resolve, reject) => {
      this.ready = resolve;
      this.fail = () => reject(new Error('no'));
    });
  }
}
const asked = () => FakeImage.all.map((image) => image.url.replace('/api/originals/', ''));
const original = (id: string) => FakeImage.all.filter((image) => image.url.endsWith(`/${id}`)).slice(-1)[0];

const photos = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => ({ id: `p${from + i}`, hash: `h${from + i}` }));
/** A server with `count` photos in pages of 500. */
const album = (count: number) =>
  vi.spyOn(workerApiClient, 'getCarouselPage').mockImplementation(async (_name, after) => {
    const from = Number(after ?? 0);
    const to = Math.min(count, from + 500);
    return { total: count, photos: photos(from, to), next: to < count ? String(to) : null };
  });

const routes = [
  { path: '/albums/:name/carousel', element: <CarouselPage /> },
  { path: '/albums/:name', element: <p>album page</p> },
  { path: '/elsewhere', element: <p>elsewhere</p> },
];
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });
const key = (name: string) => act(() => void fireEvent.keyDown(screen.getByRole('dialog'), { key: name }));
const on = (n: number, total = 3) => expect(screen.getByText(`${n} of ${total}`)).toBeInTheDocument();
const img = (url: string) => document.querySelector(`img[src="${url}"]`);
/** Lets the originals of the current and next photo start, and ends the current one well. */
const arrive = async (id: string) => {
  await pass(300);
  await act(async () => original(id).ready());
};
async function show(count = 3) {
  album(count);
  const view = renderWithRouter(routes, ['/albums/Trip/carousel']);
  await screen.findByRole('button', { name: 'Close carousel' });
  await screen.findByText(`1 of ${count}`);
  return view;
}
const matching = (...queries: string[]) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: queries.some((q) => query.includes(q)),
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  }));
const hide = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

beforeEach(() => {
  window.localStorage.clear();
  music.setTrack.mockReset();
  music.destroy.mockReset();
  music.players = [];
  vi.useFakeTimers({ shouldAdvanceTime: true });
  FakeImage.all = [];
  vi.stubGlobal('Image', FakeImage);
  wake.release.mockReset();
  wake.keepAwake.mockReset().mockReturnValue(wake.release);
  vi.spyOn(workerApiClient, 'getMe').mockResolvedValue({ email: 'v@x', admin: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'hidden');
});

describe('carousel page', () => {
  it('shows the thumbnail first, then the original, and moves 5 s after the original', async () => {
    await show();
    expect(img('/api/thumbnails/h0')).not.toBeNull();
    expect(img('/api/originals/p0')).toBeNull();
    await pass(8000);
    on(1);
    expect(asked()).toEqual(['p0', 'p1']);
    await act(async () => original('p0').ready());
    expect(img('/api/originals/p0')).not.toBeNull();
    await pass(4000);
    on(1);
    await pass(1100);
    on(2);
  });

  it('keeps the thumbnail of an original that fails, and moves 5 s later', async () => {
    await show();
    await pass(300);
    await act(async () => original('p0').fail());
    expect(img('/api/originals/p0')).toBeNull();
    expect(img('/api/thumbnails/h0')).not.toBeNull();
    await pass(5100);
    on(2);
  });

  it('does not wait for ever for an original with no answer', async () => {
    await show();
    // In two parts: React starts the 5 s of the failed original only when the first part ends.
    await pass(31_000);
    on(1);
    expect(original('p0').cancelled).toBe(true);
    await pass(4000);
    on(1);
    await pass(1500);
    on(2);
  });

  it('asks for no original of a photo that is passed quickly', async () => {
    await show(10);
    await pass(300);
    for (let i = 0; i < 5; i++) {
      key('ArrowRight');
      await pass(100);
    }
    expect(asked()).toEqual(['p0', 'p1']);
    expect(original('p0').cancelled).toBe(true);
    await pass(300);
    expect(asked()).toEqual(['p0', 'p1', 'p5', 'p6']);
  });

  it('keeps play or pause on previous and next, and does not wrap before the first photo', async () => {
    await show();
    expect(button('Previous photo')).toBeNull();
    key('ArrowLeft');
    on(1);
    click('Pause');
    click('Next photo');
    on(2);
    expect(button('Play')).not.toBeNull();
    click('Previous photo');
    on(1);
    expect(button('Play')).not.toBeNull();
  });

  it('stops at the last photo, and Play starts again', async () => {
    await show(2);
    await arrive('p0');
    await pass(5100);
    on(2, 2);
    expect(button('Next photo')).toBeNull();
    await arrive('p1');
    await pass(5100);
    on(2, 2);
    expect(button('Play')).not.toBeNull();
    click('Play');
    on(1, 2);
    expect(button('Pause')).not.toBeNull();
  });

  it('pauses with the space key, and holds the screen awake only while it plays', async () => {
    await show();
    expect(wake.keepAwake).toHaveBeenCalledTimes(1);
    await arrive('p0');
    key(' ');
    expect(wake.release).toHaveBeenCalledTimes(1);
    await pass(10_000);
    on(1);
    key(' ');
    await pass(4000);
    on(1);
    await pass(1100);
    on(2);
  });

  it('does not move while the page is hidden', async () => {
    await show();
    await arrive('p0');
    hide(true);
    await pass(10_000);
    on(1);
    hide(false);
    await pass(5100);
    on(2);
  });

  it('steps with a swipe', async () => {
    await show();
    const stage = screen.getByTestId('carousel-stage');
    const drag = (from: number, to: number) => {
      fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: from, clientY: 100 });
      fireEvent.pointerUp(stage, { pointerId: 1, clientX: to, clientY: 110 });
    };
    drag(300, 100);
    on(2);
    drag(100, 140); // too short
    on(2);
    drag(100, 300);
    on(1);
  });

  it('closes with Escape and with the close button', async () => {
    const { router } = await show();
    key('Escape');
    await screen.findByText('album page');
    expect(router.state.location.pathname).toBe('/albums/Trip');
    await act(() => router.navigate('/albums/Trip/carousel', { state: { fromApp: true } }));
    click('Close carousel');
    await screen.findByText('album page');
    expect(router.state.historyAction).toBe('POP');
  });

  it('starts paused with reduced motion', async () => {
    matching('reduce');
    await show();
    expect(button('Play')).not.toBeNull();
    await arrive('p0');
    await pass(10_000);
    on(1);
  });

  it('has no music until the viewer picks a track, and saves the pick for the viewer', async () => {
    const { router } = await show();
    expect(button('Music: Off')).not.toBeNull();
    expect(music.setTrack).toHaveBeenLastCalledWith(null);
    await pick('Forever');
    expect(music.setTrack).toHaveBeenLastCalledWith('forever');
    expect(button('Music: Forever')).not.toBeNull();
    expect(saved()).toEqual({ 'v@x': 'forever' });
    await act(() => router.navigate('/elsewhere'));
    expect(music.destroy).toHaveBeenCalled();
    await act(() => router.navigate('/albums/Trip/carousel'));
    await screen.findByRole('button', { name: 'Music: Forever' });
    expect(music.setTrack).toHaveBeenLastCalledWith('forever');
  });

  it('moves the music time only while the carousel plays', async () => {
    await show();
    await pick('Sunshine');
    await pass(1000);
    expect(sounds()).toBe(true);
    const t = heard().get().t;
    expect(t).toBeGreaterThan(500);
    click('Pause');
    expect(sounds()).toBe(false);
    await pass(1000);
    expect(heard().get().t - t).toBeLessThan(100);
    click('Play');
    expect(sounds()).toBe(true);
    hide(true);
    expect(sounds()).toBe(false);
  });

  it('goes round the parts of the music, so a long album does not end in silence', async () => {
    await show();
    await pick('Sunshine');
    await pass(60_000);
    expect(heard().get().faces).toBeGreaterThan(1);
    expect(sounds()).toBe(true);
  });

  it('stops the music at the last photo', async () => {
    await show(2);
    await pick('Sunshine');
    await arrive('p0');
    await pass(5100);
    await arrive('p1');
    await pass(5100);
    expect(sounds()).toBe(false);
  });

  it('keeps the page open when Escape closes the music list', async () => {
    const { router } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Music: Off' }));
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Forever' }), { key: 'Escape' });
    await pass(100);
    expect(router.state.location.pathname).toBe('/albums/Trip/carousel');
  });

  it('has no music control for an album with one photo', async () => {
    await show(1);
    expect(button('Music: Off')).toBeNull();
  });

  it('asks for the next page near the end of the one it has', async () => {
    await show(1200);
    const getPage = vi.mocked(workerApiClient.getCarouselPage);
    expect(getPage).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 479; i++) key('ArrowRight');
    await pass(100);
    expect(getPage).toHaveBeenCalledTimes(1);
    key('ArrowRight');
    await pass(100);
    expect(getPage).toHaveBeenLastCalledWith('Trip', '500');
    on(481, 1200);
  });

  it('brings back the photo and the pause with Back, and loads the pages up to it', async () => {
    const { router } = await show(1200);
    click('Pause');
    for (let i = 0; i < 700; i++) {
      key('ArrowRight');
      // The next page needs a moment to arrive.
      if (i % 15 === 0) await pass(20);
    }
    await pass(100);
    on(701, 1200);
    await leaveAndGoBack(router);
    await screen.findByText('701 of 1200');
    expect(button('Play')).not.toBeNull();
  });

  it('shows one photo with no previous, play or next', async () => {
    await show(1);
    for (const name of ['Previous photo', 'Play', 'Pause', 'Next photo']) expect(button(name)).toBeNull();
    await arrive('p0');
    await pass(10_000);
    on(1, 1);
    expect(wake.keepAwake).not.toHaveBeenCalled();
  });

  it('says that an album has no photos', async () => {
    album(0);
    renderWithRouter(routes, ['/albums/Trip/carousel']);
    expect(await screen.findByText('This album has no photos.')).toBeInTheDocument();
    expect(button('Close carousel')).not.toBeNull();
  });

  it('says that an album was not found, and offers a retry for other failures', async () => {
    vi.spyOn(workerApiClient, 'getCarouselPage').mockRejectedValue(Object.assign(new Error('no'), { status: 404 }));
    const first = renderWithRouter(routes, ['/albums/Trip/carousel']);
    expect(await screen.findByText('This album was not found.')).toBeInTheDocument();
    expect(button('Retry')).toBeNull();
    first.unmount();
    vi.spyOn(workerApiClient, 'getCarouselPage')
      .mockRejectedValueOnce(new Error('no'))
      .mockResolvedValue({ total: 1, photos: photos(0, 1), next: null });
    renderWithRouter(routes, ['/albums/Trip/carousel']);
    expect(await screen.findByText('Could not load the photos.')).toBeInTheDocument();
    click('Retry');
    expect(await screen.findByText('1 of 1')).toBeInTheDocument();
  });

  it('offers a retry when a later page fails', async () => {
    vi.spyOn(workerApiClient, 'getCarouselPage')
      .mockResolvedValueOnce({ total: 12, photos: photos(0, 10), next: '10' })
      .mockRejectedValueOnce(new Error('no'))
      .mockResolvedValue({ total: 12, photos: photos(10, 12), next: null });
    renderWithRouter(routes, ['/albums/Trip/carousel']);
    expect(await screen.findByText('Could not load more photos.')).toBeInTheDocument();
    click('Retry');
    await pass(100);
    expect(screen.queryByText('Could not load more photos.')).toBeNull();
    expect(screen.getByText('1 of 12')).toBeInTheDocument();
  });
});
