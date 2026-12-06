import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { readSaved, writeSaved } from '../../../mosaic/saved';
import { readShow, writeShow } from '../../../mosaic/settings';
import { faceOf, holdStart, momentAt } from '../../../mosaic/timeline';
import { leaveAndGoBack, renderWithRouter } from '../../../test/renderWithProviders';
import type { PersonSummary, SerializedFace } from '../../../types/api';
import MosaicPage from '../MosaicPage';
import type { FrameSource } from '../../../mosaic/capture';
import type MosaicStage from '../MosaicStage';

vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    getMe: vi.fn(),
    getPeople: vi.fn(),
    getPhoto: vi.fn(),
    getMosaicPhotos: vi.fn(),
    thumbnailUrl: vi.fn((f: { thumbnailUrl: string }) => `/api${f.thumbnailUrl}`),
  },
}));
const music = vi.hoisted(() => ({ setTrack: vi.fn(), destroy: vi.fn(), show: vi.fn(), close: vi.fn() }));
vi.mock('../../../mosaic/music/soundtrack', () => ({
  createSoundtrack: () => ({ setTrack: music.setTrack, destroy: music.destroy }),
}));
vi.mock('../../../mosaic/music/composer', () => ({ createComposer: () => ({ show: music.show, close: music.close }) }));
const support = vi.hoisted(() => ({ hasWebGpu: vi.fn(), videoChoice: vi.fn() }));
const video = vi.hoisted(() => ({ makeVideo: vi.fn() }));
vi.mock('../../../mosaic/video', () => video);
// jsdom has no OffscreenCanvas. `cards.test.ts` covers the drawing.
const cards = vi.hoisted(() => ({ withCards: vi.fn((source: unknown) => source) }));
vi.mock('../../../mosaic/cards', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../mosaic/cards')>()),
  ...cards,
}));
vi.mock('../../../mosaic/support', () => support);

type StageProps = Parameters<typeof MosaicStage>[0];
const stage = vi.hoisted(() => ({ props: null as unknown, mounts: 0, frames: null as unknown }));
const capture = vi.hoisted(() => ({ saveBlob: vi.fn(), takePicture: vi.fn() }));
vi.mock('../../../mosaic/capture', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../mosaic/capture')>()),
  ...capture,
}));
vi.mock('../MosaicStage', () => {
  function FakeStage(props: { ref?: { current: unknown } }) {
    stage.props = props;
    if (props.ref) props.ref.current = { frames: stage.frames };
    useEffect(() => void stage.mounts++, []);
    return <div data-testid="stage" />;
  }
  return { default: FakeStage };
});
const props = () => stage.props as StageProps;

const person = (id: string, name: string | null = id.toUpperCase(), cover = true): PersonSummary => ({
  id,
  name,
  faceCount: 20,
  photoCount: 20,
  canEdit: true,
  cover: cover ? ({ id: `c-${id}`, thumbnailUrl: '/thumbnails/h', bbox: { x: 0, y: 0, w: 1, h: 1 }, personName: name } as SerializedFace) : null,
});
const PEOPLE = [person('a', 'Asha'), person('b', 'Bina'), person('c', null), person('d'), person('e'), person('x', 'No cover', false)];
const photos = [
  { id: 'p1', thumbnailUrl: '/thumbnails/h1' },
  { id: 'p2', thumbnailUrl: '/thumbnails/h2' },
];
const VIEWER = 'me@example.com';

const routes = [
  { path: '/people/:id/mosaic', element: <MosaicPage /> },
  { path: '/people/:id', element: <p>person page</p> },
  { path: '/photos/:id', element: <p>photo page</p> },
  { path: '/elsewhere', element: <p>elsewhere</p> },
];
const show = (address = '/people/a/mosaic') => renderWithRouter(routes, [address]);
const ready = () => screen.findByTestId('stage');
const start = () => act(() => props().player.start(Date.now()));
const time = () => props().player.get().t;
const face = () => faceOf(momentAt(time(), props().player.get().faces));
const dialog = () => screen.getByRole('dialog', { name: 'Mosaic' });
const key = (name: string) => act(() => void fireEvent.keyDown(dialog(), { key: name }));
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** Opens the people list of the player bar. The bar shows from the start of the flight. */
async function people() {
  if (!screen.queryByRole('slider', { name: 'Timeline' })) await start();
  fireEvent.click(screen.getByRole('button', { name: /^People: / }));
  await screen.findByRole('button', { name: /^Show / }).catch(() => {});
}
async function jumpTo(name: string) {
  await people();
  fireEvent.click(await screen.findByRole('button', { name: `Show ${name}` }));
}
const pick = () => act(() => props().onPick({ photo: photos[0], x: 1, y: 2, size: 3 }));

beforeEach(() => {
  vi.clearAllMocks();
  stage.props = null;
  stage.mounts = 0;
  stage.frames = vi.fn(() => ({ destroy: vi.fn() }) as unknown as FrameSource);
  support.hasWebGpu.mockReturnValue(true);
  support.videoChoice.mockResolvedValue({ width: 2160, height: 2160, bitrate: 1, codec: 'avc1' });
  vi.mocked(workerApiClient.getMe).mockResolvedValue({ email: VIEWER, admin: false });
  vi.mocked(workerApiClient.getPeople).mockResolvedValue(PEOPLE);
  vi.mocked(workerApiClient.getMosaicPhotos).mockResolvedValue(photos);
});
afterEach(() => window.localStorage.clear());

describe('MosaicPage', () => {
  it('shows the mosaic of the person, with one heading and a page title', async () => {
    show();
    await ready();
    expect(workerApiClient.getMosaicPhotos).toHaveBeenCalledExactlyOnceWith(['a']);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Mosaic of Asha']);
    expect(document.title).toContain('Mosaic of Asha');
    expect(props().label).toBe('Mosaic of Asha');
    expect(props().photos).toEqual(photos);
    await start();
    expect(screen.getByRole('button', { name: 'People: Asha' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
  });

  it('cleans a hand-written list of people', async () => {
    show('/people/a/mosaic?with=b,a,b,ghost,x,c,d,e');
    await ready();
    expect(workerApiClient.getMosaicPhotos).toHaveBeenCalledExactlyOnceWith(['a', 'b', 'c', 'd']);
    expect(props().people.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(screen.queryByRole('button', { name: 'Add person' })).toBeNull();
  });

  it('uses a saved list without a request, and saves a new one', async () => {
    writeSaved(VIEWER, ['a'], [photos[1]], Date.now());
    show();
    await ready();
    expect(workerApiClient.getMosaicPhotos).not.toHaveBeenCalled();
    expect(props().photos).toEqual([photos[1]]);
  });

  it('saves a new list for the viewer', async () => {
    show('/people/a/mosaic?with=b');
    await ready();
    expect(readSaved(VIEWER, ['b', 'a'])?.photos).toEqual(photos);
  });

  it('saves nothing without a known viewer', async () => {
    vi.mocked(workerApiClient.getMe).mockRejectedValue(new Error('no'));
    show();
    await ready();
    expect(window.localStorage.getItem('pixdex.mosaic')).toBeNull();
  });

  it('adds and removes people in one replace each, up to 3 more', async () => {
    const { router } = show();
    await ready();
    click('Add person');
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Bina', 'Unnamed person', 'D', 'E']);
    fireEvent.click(items[0]);
    await waitFor(() => expect(props().people.map((p) => p.id)).toEqual(['a', 'b']));
    expect(router.state.location.search).toBe('?with=b');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(workerApiClient.getMosaicPhotos).toHaveBeenLastCalledWith(['a', 'b']);
    await people();
    expect(screen.queryByRole('button', { name: 'Remove Asha' })).toBeNull();
    click('Remove Bina');
    await waitFor(() => expect(props().people.map((p) => p.id)).toEqual(['a']));
    expect(router.state.location.search).toBe('');
  });

  it('keeps the old picture while the new photos load, and keeps the current face', async () => {
    show('/people/a/mosaic?with=b');
    await ready();
    await jumpTo('Bina');
    expect(face()).toBe(1);
    vi.mocked(workerApiClient.getMosaicPhotos).mockReturnValue(new Promise(() => {}));
    click('Add person');
    fireEvent.click((await screen.findAllByRole('menuitem'))[0]);
    await waitFor(() => expect(workerApiClient.getMosaicPhotos).toHaveBeenCalledTimes(2));
    expect(props().people.map((p) => p.id)).toEqual(['a', 'b']);
    expect(props().photos).toEqual(photos);
    expect(stage.mounts).toBe(1);
  });

  it('goes to the first face when the current person is removed', async () => {
    show('/people/a/mosaic?with=b,d');
    await ready();
    await jumpTo('D');
    await people();
    click('Remove D');
    await waitFor(() => expect(props().people).toHaveLength(2));
    expect(face()).toBe(0);
  });

  it('keeps the same face when an earlier person is removed', async () => {
    show('/people/a/mosaic?with=b,d');
    await ready();
    await jumpTo('D');
    await people();
    click('Remove Bina');
    await waitFor(() => expect(props().people).toHaveLength(2));
    expect(props().people[face()].id).toBe('d');
  });

  it('changes the face with the list and the keys, and pauses', async () => {
    show('/people/a/mosaic?with=b');
    await ready();
    await jumpTo('Bina');
    expect(screen.getByRole('button', { name: 'People: Bina' })).toBeInTheDocument();
    await key('ArrowRight');
    expect(face()).toBe(0);
    await key('ArrowLeft');
    expect(face()).toBe(1);
    await key(' ');
    expect(props().player.get().paused).toBe(true);
    click('Play');
    expect(props().player.get().paused).toBe(false);
  });

  it('steps between people with the arrows on the timeline', async () => {
    show('/people/a/mosaic?with=b');
    await ready();
    await start();
    await act(() => void fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' }));
    expect(face()).toBe(1);
  });

  it('ignores the keys while the card is open, and Escape closes only the card', async () => {
    const { router } = show('/people/a/mosaic?with=b');
    await ready();
    await pick();
    expect(props().locked).toBe(true);
    await key('ArrowRight');
    await key(' ');
    expect([face(), props().player.get().paused]).toEqual([0, false]);
    fireEvent(screen.getByRole('dialog', { name: 'Photo preview' }), new Event('cancel', { cancelable: true }));
    expect(props().locked).toBe(false);
    expect(router.state.location.pathname).toBe('/people/a/mosaic');
  });

  it('closes to the person page with Escape and with the icon', async () => {
    const first = show();
    await ready();
    fireEvent(dialog(), new Event('cancel', { cancelable: true }));
    expect(await screen.findByText('person page')).toBeInTheDocument();
    expect(first.router.state.location.pathname).toBe('/people/a');
    first.unmount();
    show();
    await ready();
    click('Close mosaic');
    expect(await screen.findByText('person page')).toBeInTheDocument();
  });

  it('opens a photo with its data ready, and comes back to the same time without card', async () => {
    vi.mocked(workerApiClient.getPhoto).mockResolvedValue({ id: 'p1' } as never);
    const { router } = show('/people/a/mosaic?with=b');
    await ready();
    await start();
    act(() => props().player.seek(holdStart(1) + 700, Date.now()));
    await pick();
    fireEvent.click(screen.getByRole('button', { name: 'Open photo' }));
    expect(await screen.findByText('photo page')).toBeInTheDocument();
    expect(workerApiClient.getPhoto).toHaveBeenCalledWith('p1');
    expect(router.state.location.state).toEqual({ mosaic: true });
    await act(() => router.navigate(-1));
    await ready();
    expect(time()).toBe(holdStart(1) + 700);
    expect(props().locked).toBe(false);
    expect(workerApiClient.getMosaicPhotos).toHaveBeenCalledTimes(1);
  });

  it('restores the time and the pause after Back', async () => {
    const { router } = show('/people/a/mosaic?with=b');
    await ready();
    await start();
    act(() => props().player.seek(4000, Date.now()));
    click('Pause');
    await leaveAndGoBack(router);
    await ready();
    expect(props().player.get()).toMatchObject({ t: 4000, paused: true });
  });

  it('has no pause button with reduced motion', async () => {
    const match = vi.mocked(window.matchMedia).getMockImplementation()!;
    vi.mocked(window.matchMedia).mockImplementation((query) => ({ ...match(query), matches: query.includes('reduced-motion') }));
    show('/people/a/mosaic?with=b');
    await ready();
    expect(props().player.get()).toMatchObject({ reduced: true, paused: true, t: holdStart(0) });
    await start();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
    vi.mocked(window.matchMedia).mockImplementation(match);
  });

  it('offers a new mosaic only 10 minutes after the last one', async () => {
    writeSaved(VIEWER, ['a'], [photos[1]], Date.now() - 9 * 60_000);
    show();
    await ready();
    expect(screen.queryByRole('button', { name: 'Regenerate' })).toBeNull();
  });

  it('regenerates and replaces the saved list', async () => {
    writeSaved(VIEWER, ['a'], [photos[1]], Date.now() - 10 * 60_000);
    show();
    await ready();
    click('Regenerate');
    await waitFor(() => expect(props().photos).toEqual(photos));
    expect(workerApiClient.getMosaicPhotos).toHaveBeenCalledExactlyOnceWith(['a']);
    expect(readSaved(VIEWER, ['a'])?.photos).toEqual(photos);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Regenerate' })).toBeNull());
  });

  it.each([
    [429, 'Too many requests. Try again in one minute.'],
    [500, 'Could not make a new mosaic.'],
  ])('keeps the old mosaic when a new one fails with %i', async (status, message) => {
    writeSaved(VIEWER, ['a'], [photos[1]], 0);
    vi.mocked(workerApiClient.getMosaicPhotos).mockRejectedValue(Object.assign(new Error('no'), { status }));
    show();
    await ready();
    click('Regenerate');
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(props().photos).toEqual([photos[1]]);
    expect(readSaved(VIEWER, ['a'])?.photos).toEqual([photos[1]]);
  });

  describe('picture', () => {
    const complete = (value = true) => act(() => props().onComplete!(value));

    it('shows the camera only when the photos are complete', async () => {
      show();
      await ready();
      await start();
      expect(screen.queryByRole('button', { name: 'Save picture' })).toBeNull();
      await complete();
      expect(screen.getByRole('button', { name: 'Save picture' })).toBeInTheDocument();
      await complete(false);
      expect(screen.queryByRole('button', { name: 'Save picture' })).toBeNull();
    });

    it('is not shown in the PixdeX app, where a save cannot work', async () => {
      const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone) PixdeXApp/1');
      try {
        show();
        await ready();
        await start();
        await complete();
        expect(screen.queryByRole('button', { name: 'Save picture' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Download video' })).toBeNull();
      } finally {
        agent.mockRestore();
      }
    });

    it('saves one picture of the moment at the playhead', async () => {
      const blob = new Blob(['x']);
      capture.takePicture.mockResolvedValue(blob);
      show();
      await ready();
      await start();
      await complete();
      act(() => props().player.seek(4000, Date.now()));
      await act(async () => click('Save picture'));
      expect(stage.frames).toHaveBeenCalledExactlyOnceWith(4000);
      expect(capture.takePicture).toHaveBeenCalledExactlyOnceWith(expect.anything(), 4000);
      expect(capture.saveBlob).toHaveBeenCalledExactlyOnceWith(blob, expect.stringMatching(/^pixdex-mosaic-.+\.png$/));
    });

    it('says when the picture fails', async () => {
      capture.takePicture.mockRejectedValue(new Error('no memory'));
      show();
      await ready();
      await start();
      await complete();
      await act(async () => click('Save picture'));
      expect(screen.getByRole('alert')).toHaveTextContent('Could not save the picture.');
      expect(capture.saveBlob).not.toHaveBeenCalled();
    });
  });

  describe('video', () => {
    type Job = Parameters<typeof import('../../../mosaic/video').makeVideo>[0];
    let job: Job;
    let finish: { ok: (blob: Blob) => void; fail: (error: Error) => void };
    beforeEach(() => {
      video.makeVideo.mockImplementation((asked: Job) => {
        job = asked;
        return new Promise((done, fail) => (finish = { ok: (blob) => done({ blob, silent: false }), fail }));
      });
    });
    async function ready_(address = '/people/a/mosaic?with=b') {
      const view = show(address);
      await ready();
      await start();
      await act(async () => props().onComplete!(true));
      return view;
    }
    async function download() {
      fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
      await waitFor(() => expect(video.makeVideo).toHaveBeenCalled());
    }

    it('makes the video at a slow pace on a phone only', async () => {
      await ready_();
      await download();
      expect(job.pause).toBeUndefined();
      click('Cancel video');
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      }));
      video.makeVideo.mockClear();
      await download();
      expect(job.pause).toBeTypeOf('function');
      vi.unstubAllGlobals();
    });

    it('has no button when the browser cannot encode the video', async () => {
      support.videoChoice.mockResolvedValue(null);
      await ready_();
      expect(screen.getByRole('button', { name: 'Save picture' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Download video' })).toBeNull();
    });

    it('shows the progress and saves one file, while the screen holds still', async () => {
      await ready_();
      await download();
      expect(stage.frames).toHaveBeenCalledExactlyOnceWith(2160, true);
      expect(job).toMatchObject({ faces: 2, choice: { width: 2160 } });
      expect(screen.getByRole('status')).toHaveTextContent('Preparing the video');
      expect(screen.queryByRole('button', { name: 'Download video' })).toBeNull();
      act(() => job.onProgress(0.42));
      expect(screen.getByRole('status')).toHaveTextContent('Drawing the frames');
      expect(screen.getByText('42%')).toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: 'Video progress' })).toHaveAttribute('aria-valuenow', '42');
      act(() => job.onProgress(1));
      expect(screen.getByRole('status')).toHaveTextContent('Saving the file');
      // The stage stops its drawing, so the video gets the memory and the graphics power.
      expect(props().locked).toBe(true);
      const blob = new Blob(['x']);
      await act(async () => finish.ok(blob));
      expect(props().locked).toBe(false);
      expect(props().player.get().paused).toBe(false);
      expect(capture.saveBlob).toHaveBeenCalledExactlyOnceWith(blob, expect.stringMatching(/^pixdex-mosaic-.+\.mp4$/));
      expect(screen.getByRole('button', { name: 'Download video' })).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Video saved. Look in your downloads.');
      click('Close message');
      expect(screen.queryByRole('status')).toBeNull();
    });

    describe('on a phone', () => {
      const share = vi.fn();
      beforeEach(() => {
        share.mockReset().mockResolvedValue(undefined);
        vi.stubGlobal('matchMedia', (query: string) => ({
          matches: query === '(pointer: coarse)',
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
        }));
        Object.defineProperty(navigator, 'share', { configurable: true, value: share });
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      });
      afterEach(() => {
        vi.unstubAllGlobals();
        for (const key of ['share', 'canShare']) delete (navigator as unknown as Record<string, unknown>)[key];
      });
      async function made() {
        await ready_();
        await download();
        const blob = new Blob(['x'], { type: 'video/mp4' });
        await act(async () => finish.ok(blob));
        return blob;
      }

      it('waits for a tap to save, because a phone can block a save that follows long work', async () => {
        const blob = await made();
        expect(screen.getByRole('status')).toHaveTextContent('Your video is ready.');
        expect(capture.saveBlob).not.toHaveBeenCalled();
        click('Download');
        expect(capture.saveBlob).toHaveBeenCalledExactlyOnceWith(blob, expect.stringMatching(/\.mp4$/));
        // The viewer can try again.
        click('Download');
        expect(capture.saveBlob).toHaveBeenCalledTimes(2);
      });

      it('opens the share sheet with the file', async () => {
        await made();
        await act(async () => click('Share or open in'));
        const [{ files }] = share.mock.calls[0] as [{ files: File[] }];
        expect([files[0].name, files[0].type, files[0].size]).toEqual([expect.stringMatching(/^pixdex-mosaic-.+\.mp4$/), 'video/mp4', 1]);
      });

      it('says nothing when the viewer closes the share sheet, and tells of a failure', async () => {
        await made();
        share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
        await act(async () => click('Share or open in'));
        expect(screen.queryByRole('alert')).toBeNull();
        share.mockRejectedValueOnce(new Error('no'));
        await act(async () => click('Share or open in'));
        expect(screen.getByRole('alert')).toHaveTextContent('Could not share the video. Select Download.');
      });

      it('has no share button when the browser cannot share the file', async () => {
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
        await made();
        expect(screen.queryByRole('button', { name: 'Share or open in' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
      });
    });

    describe('leave warning', () => {
      const asks = () => screen.queryByRole('heading', { name: 'Leave and lose the video?' });
      const unload = () => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };

      it('asks on Close while the video is made, and Stay keeps the work', async () => {
        const { router } = await ready_();
        await download();
        click('Close mosaic');
        expect(asks()).toBeInTheDocument();
        click('Stay');
        expect(asks()).toBeNull();
        expect(router.state.location.pathname).toBe('/people/a/mosaic');
        expect(job.signal.aborted).toBe(false);
        click('Close mosaic');
        await act(async () => click('Leave'));
        await screen.findByText('person page');
        expect(job.signal.aborted).toBe(true);
      });

      it('blocks in-app links and Back, but not a change of search parameters', async () => {
        const { router } = await ready_();
        await act(() => router.navigate('/elsewhere'));
        await act(() => router.navigate(-1));
        await ready();
        await start();
        await act(async () => props().onComplete!(true));
        await download();
        await act(() => router.navigate('/elsewhere'));
        expect(asks()).toBeInTheDocument();
        click('Stay');
        await act(() => router.navigate(1));
        expect(asks()).toBeInTheDocument();
        click('Stay');
        await act(() => router.navigate('/people/a/mosaic?with=b&x=1', { replace: true }));
        expect(asks()).toBeNull();
        expect(router.state.location.search).toBe('?with=b&x=1');
      });

      it('asks the browser to warn on reload, only while the video is unsaved', async () => {
        await ready_();
        expect(unload()).toBe(false);
        await download();
        expect(unload()).toBe(true);
        await act(async () => finish.ok(new Blob(['x'])));
        // A computer saved it.
        expect(unload()).toBe(false);
        click('Close mosaic');
        await screen.findByText('person page');
      });

      it('does not ask after Cancel', async () => {
        await ready_();
        await download();
        click('Cancel video');
        click('Close mosaic');
        await screen.findByText('person page');
      });

      it('closes the question when the video fails, and stays on the page', async () => {
        const { router } = await ready_();
        await download();
        click('Close mosaic');
        await act(async () => finish.fail(new Error('encoder')));
        expect(asks()).toBeNull();
        expect(router.state.location.pathname).toBe('/people/a/mosaic');
      });

      it('keeps the keys away from the show', async () => {
        await ready_();
        await download();
        click('Close mosaic');
        fireEvent.keyDown(screen.getByRole('button', { name: 'Stay' }), { key: ' ' });
        fireEvent.keyDown(window, { key: ' ' });
        expect(props().player.get().paused).toBe(false);
      });

      describe('with a ready video on a phone', () => {
        const share = vi.fn();
        beforeEach(() => {
          share.mockReset().mockResolvedValue(undefined);
          vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === '(pointer: coarse)',
            addEventListener() {},
            removeEventListener() {},
            addListener() {},
            removeListener() {},
          }));
          Object.defineProperty(navigator, 'share', { configurable: true, value: share });
          Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
        });
        afterEach(() => {
          vi.unstubAllGlobals();
          for (const key of ['share', 'canShare']) delete (navigator as unknown as Record<string, unknown>)[key];
        });
        async function made() {
          await ready_();
          await download();
          await act(async () => finish.ok(new Blob(['x'], { type: 'video/mp4' })));
        }

        it('asks before "Close message" drops it', async () => {
          await made();
          click('Close message');
          expect(asks()).toBeInTheDocument();
          click('Stay');
          expect(screen.getByRole('status')).toHaveTextContent('Your video is ready.');
          click('Close message');
          await act(async () => click('Leave'));
          expect(screen.queryByRole('status')).toBeNull();
          expect(unload()).toBe(false);
        });

        it('does not ask after a tap on Download', async () => {
          await made();
          click('Download');
          click('Close message');
          expect(asks()).toBeNull();
          expect(screen.queryByRole('status')).toBeNull();
        });

        it('does not ask after a completed share', async () => {
          await made();
          await act(async () => click('Share or open in'));
          expect(unload()).toBe(false);
        });

        it('still asks after a share sheet that was closed', async () => {
          await made();
          share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
          await act(async () => click('Share or open in'));
          expect(unload()).toBe(true);
        });

        it('does not count a late share for a newer video', async () => {
          await made();
          let done = () => {};
          share.mockReturnValueOnce(new Promise<void>((ok) => (done = ok)));
          await act(async () => click('Share or open in'));
          video.makeVideo.mockClear();
          fireEvent.click(screen.getByRole('button', { name: 'Download video' }));
          await act(async () => click('Leave'));
          await waitFor(() => expect(video.makeVideo).toHaveBeenCalled());
          await act(async () => finish.ok(new Blob(['y'], { type: 'video/mp4' })));
          await act(async () => done());
          expect(unload()).toBe(true);
        });

        it('asks before a new video replaces it', async () => {
          await made();
          video.makeVideo.mockClear();
          fireEvent.click(screen.getByRole('button', { name: 'Download video' }));
          expect(asks()).toBeInTheDocument();
          expect(video.makeVideo).not.toHaveBeenCalled();
          await act(async () => click('Leave'));
          await waitFor(() => expect(video.makeVideo).toHaveBeenCalled());
        });
      });
    });

    it('keeps the screen awake while it makes the video', async () => {
      const release = vi.fn(async () => {});
      const request = vi.fn(async () => ({ release }));
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
      await ready_();
      await download();
      expect(request).toHaveBeenCalledWith('screen');
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(request).toHaveBeenCalledTimes(2);
      await act(async () => finish.ok(new Blob(['x'])));
      expect(release).toHaveBeenCalled();
      delete (navigator as unknown as Record<string, unknown>).wakeLock;
    });

    it('tells the time that is left', async () => {
      await ready_();
      await download();
      const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
      act(() => job.onProgress(0.01));
      clock.mockReturnValue(11000);
      act(() => job.onProgress(0.51));
      expect(screen.getByText('About 10 s left')).toBeInTheDocument();
      clock.mockRestore();
    });

    it('tells that it composes the music', async () => {
      writeShow(VIEWER, ['a', 'b'], { track: 'forever', holds: {} }, 1);
      music.show.mockReturnValue(new Promise(() => {}));
      await ready_();
      await download();
      act(() => void job.sound!());
      expect(screen.getByRole('status')).toHaveTextContent('Composing the music');
    });

    it('cancels from the progress panel, with no file and no message', async () => {
      await ready_();
      await download();
      click('Cancel video');
      expect(job.signal.aborted).toBe(true);
      expect(screen.getByRole('button', { name: 'Download video' })).toBeInTheDocument();
      await act(async () => finish.ok(new Blob(['late'])));
      expect(capture.saveBlob).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('cancels when a person is removed', async () => {
      await ready_();
      await download();
      await people();
      click('Remove Bina');
      await waitFor(() => expect(job.signal.aborted).toBe(true));
      await act(async () => finish.fail(new DOMException('stop', 'AbortError')));
      expect(capture.saveBlob).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('cancels on Regenerate, also when that fails', async () => {
      writeSaved(VIEWER, ['a'], [photos[1]], 0);
      vi.mocked(workerApiClient.getMosaicPhotos).mockRejectedValue(new Error('down'));
      await ready_('/people/a/mosaic');
      await download();
      click('Regenerate');
      expect(job.signal.aborted).toBe(true);
    });

    it('cancels when the page closes', async () => {
      await ready_();
      await download();
      click('Close mosaic');
      await act(async () => click('Leave'));
      await screen.findByText('person page');
      expect(job.signal.aborted).toBe(true);
    });

    it('says when the video fails, and the show goes on', async () => {
      await ready_();
      await download();
      await act(async () => finish.fail(new Error('encoder')));
      expect(screen.getByRole('alert')).toHaveTextContent('Could not make the video.');
      expect(screen.getByRole('button', { name: 'Download video' })).toBeInTheDocument();
      expect(screen.getByTestId('stage')).toBeInTheDocument();
    });
  });

  describe('saved mosaics', () => {
    const list = async () => {
      click('Saved mosaics');
      await screen.findAllByRole('button', { name: /^Open mosaic of / });
    };

    it('has no button without another group that the viewer can see', async () => {
      writeSaved(VIEWER, ['a', 'ghost'], photos, 1);
      writeSaved(VIEWER, ['a', 'x'], photos, 2);
      writeSaved('other@example.com', ['b'], photos, 3);
      show();
      await ready();
      expect(screen.queryByRole('button', { name: 'Saved mosaics' })).toBeNull();
    });

    it('opens a saved group with no request, from the start', async () => {
      writeSaved(VIEWER, ['b', 'd'], [photos[1]], 1);
      writeSaved(VIEWER, ['a'], [photos[0]], 2);
      const { router } = show();
      await ready();
      await start();
      act(() => props().player.seek(4000, Date.now()));
      click('Pause');
      await list();
      expect(screen.queryByRole('button', { name: 'Open mosaic of Asha' })).toBeNull();
      click('Open mosaic of Bina, D');
      await waitFor(() => expect(props().people.map((p) => p.id)).toEqual(['b', 'd']));
      expect(router.state.location.pathname).toBe('/people/b/mosaic');
      expect(router.state.location.search).toBe('?with=d');
      expect(router.state.historyAction).toBe('REPLACE');
      expect(router.state.location.state).toBeNull();
      expect(props().photos).toEqual([photos[1]]);
      expect(time()).toBe(0);
      expect(workerApiClient.getMosaicPhotos).not.toHaveBeenCalled();
    });

    it('puts the page person first when the same people open under another person', async () => {
      writeSaved(VIEWER, ['b', 'a'], photos, 1);
      writeSaved(VIEWER, ['d'], photos, 2);
      show('/people/a/mosaic?with=b');
      await ready();
      await list();
      click('Open mosaic of D');
      await waitFor(() => expect(props().people.map((p) => p.id)).toEqual(['d']));
      await list();
      // The browser cache holds this set from the page of Asha. The saved group has Bina first.
      click('Open mosaic of Bina, Asha');
      await waitFor(() => expect(props().people.map((p) => p.id)).toEqual(['b', 'a']));
    });

    it('deletes a saved group', async () => {
      writeSaved(VIEWER, ['b'], photos, 1);
      writeSaved(VIEWER, ['d'], photos, 2);
      show();
      await ready();
      await list();
      click('Delete mosaic of Bina');
      expect(screen.queryByRole('button', { name: 'Open mosaic of Bina' })).toBeNull();
      expect(readSaved(VIEWER, ['b'])).toBeNull();
      click('Delete mosaic of D');
      expect(screen.queryByRole('button', { name: 'Saved mosaics' })).toBeNull();
    });
  });

  it('says when the browser has no WebGPU', async () => {
    support.hasWebGpu.mockReturnValue(false);
    show();
    expect(await screen.findByText('This browser cannot show the mosaic.')).toBeInTheDocument();
    expect(screen.queryByTestId('stage')).toBeNull();
    expect(workerApiClient.getMosaicPhotos).not.toHaveBeenCalled();
  });

  it.each(['/people/ghost/mosaic', '/people/x/mosaic'])('does not find %s', async (address) => {
    show(address);
    expect(await screen.findByText('This person was not found.')).toBeInTheDocument();
    expect(workerApiClient.getMosaicPhotos).not.toHaveBeenCalled();
    click('Close mosaic');
  });

  it.each([
    ['device', 'The mosaic cannot show on this device.'],
    ['pictures', 'The photos did not load.'],
  ] as const)('shows a %s error and starts a new stage on retry', async (kind, message) => {
    show();
    await ready();
    act(() => props().onError(kind));
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByTestId('stage')).toBeNull();
    expect(screen.getByRole('button', { name: 'Close mosaic' })).toBeInTheDocument();
    click('Retry');
    await ready();
    expect(stage.mounts).toBe(2);
  });

  it('asks again on retry after an empty answer', async () => {
    vi.mocked(workerApiClient.getMosaicPhotos).mockResolvedValueOnce([]);
    show();
    await ready();
    act(() => props().onError('pictures'));
    click('Retry');
    await waitFor(() => expect(props().photos).toEqual(photos));
  });

  it('asks for a new list on retry when no picture of the saved one loads', async () => {
    writeSaved(VIEWER, ['a'], [photos[1]], Date.now());
    show();
    await ready();
    act(() => props().onError('pictures'));
    click('Retry');
    await waitFor(() => expect(props().photos).toEqual(photos));
    expect(workerApiClient.getMosaicPhotos).toHaveBeenCalledExactlyOnceWith(['a']);
    expect(readSaved(VIEWER, ['a'])?.photos).toEqual(photos);
    expect(stage.mounts).toBe(2);
  });

  it('keeps the saved list when the new request on retry fails', async () => {
    writeSaved(VIEWER, ['a'], [photos[1]], Date.now());
    vi.mocked(workerApiClient.getMosaicPhotos).mockRejectedValue(new Error('down'));
    show();
    await ready();
    act(() => props().onError('pictures'));
    click('Retry');
    await waitFor(() => expect(stage.mounts).toBe(2));
    expect(props().photos).toEqual([photos[1]]);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not make a new mosaic.');
  });

  it('does not ask again on retry after a device error', async () => {
    show();
    await ready();
    act(() => props().onError('device'));
    click('Retry');
    await ready();
    expect(workerApiClient.getMosaicPhotos).toHaveBeenCalledTimes(1);
  });

  it('shows a failed photo request with retry', async () => {
    vi.mocked(workerApiClient.getMosaicPhotos).mockRejectedValueOnce(new Error('down'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the photos.');
    click('Retry');
    await ready();
  });

  const slideTo = async (name: string, seconds: number) => {
    if (!screen.queryByRole('slider', { name: `Seconds for ${name}` }))
      fireEvent.click(screen.getByRole('button', { name: 'Time for each person' }));
    fireEvent.change(await screen.findByRole('slider', { name: `Seconds for ${name}` }), { target: { value: String(seconds) } });
  };
  const pickTrack = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: /^Music/ }));
    fireEvent.click(await screen.findByRole('button', { name }));
  };

  it('starts with music off, plays a pick and keeps it for the people', async () => {
    show();
    await ready();
    await start();
    expect(music.setTrack).toHaveBeenLastCalledWith(null);
    await pickTrack('Forever');
    expect(music.setTrack).toHaveBeenLastCalledWith('forever');
    expect(screen.getByRole('button', { name: 'Music: Forever' })).toBeInTheDocument();
    expect(readShow(VIEWER, ['a'])).toEqual({ track: 'forever', holds: {} });
  });

  it('saves nothing for a visit without a choice', async () => {
    show();
    await ready();
    await start();
    expect(window.localStorage.getItem('pixdex.mosaic.show')).toBeNull();
  });

  it('sets a time for each person with a slider from 3 to 15 seconds', async () => {
    show('/people/a/mosaic?with=b');
    await ready();
    await start();
    await slideTo('Asha', 12);
    await slideTo('Bina', 3);
    const slider = screen.getByRole('slider', { name: 'Seconds for Bina' });
    expect(slider).toHaveAttribute('min', '3');
    expect(slider).toHaveAttribute('max', '15');
    expect(props().player.get().holds).toEqual([12000, 3000]);
    expect(readShow(VIEWER, ['a', 'b'])).toEqual({ track: null, holds: { a: 12000, b: 3000 } });
  });

  it('opens with the saved track and time', async () => {
    writeShow(VIEWER, ['a'], { track: 'sunshine', holds: { a: 9000 } }, 1);
    show();
    await ready();
    await start();
    expect(props().player.get().holds).toEqual([9000]);
    expect(music.setTrack).toHaveBeenLastCalledWith('sunshine');
  });

  it('carries the choices to a new set of people, and uses saved choices of a known one', async () => {
    writeShow(VIEWER, ['a', 'c'], { track: 'forever', holds: { a: 15000, c: 4000 } }, 1);
    show();
    await ready();
    await start();
    await pickTrack('Celebration');
    await slideTo('Asha', 8);
    click('Add person');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Bina' }));
    await waitFor(() => expect(readShow(VIEWER, ['a', 'b'])).toEqual({ track: 'celebration', holds: { a: 8000 } }));
    // The added person has the default time.
    await waitFor(() => expect(props().player.get().holds).toEqual([8000, 5000]));
    await people();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Bina' }));
    await waitFor(() => expect(props().people).toHaveLength(1));
    click('Add person');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Unnamed person' }));
    await waitFor(() => expect(props().player.get().holds).toEqual([15000, 4000]));
    expect(music.setTrack).toHaveBeenLastCalledWith('forever');
  });

  it('puts the track and the time into the video, and tells if it has no sound', async () => {
    writeShow(VIEWER, ['a'], { track: 'sunshine', holds: { a: 3000 } }, 1);
    music.show.mockResolvedValue({});
    video.makeVideo.mockImplementation(async (o: { sound?: () => Promise<unknown> }) => {
      await o.sound!();
      return { blob: new Blob(), silent: true };
    });
    show();
    await ready();
    await start();
    act(() => props().onComplete!(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    expect(await screen.findByText('The video has no sound. This browser cannot encode it.')).toBeInTheDocument();
    // The end card adds 1.5 s to the last face, so the music covers it.
    expect(video.makeVideo.mock.calls[0][0]).toMatchObject({ holds: [4500] });
    expect(music.show).toHaveBeenCalledWith('sunshine', 1, [4500]);
    expect(cards.withCards).toHaveBeenLastCalledWith(expect.anything(), { showMs: 5500, endMs: 1500 });
    expect(music.close).toHaveBeenCalled();
    expect(capture.saveBlob).toHaveBeenCalled();
  });

  it('has no music or time button with reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
    writeShow(VIEWER, ['a'], { track: 'sunshine', holds: { a: 3000 } }, 1);
    show();
    await ready();
    await start();
    expect(screen.queryByRole('button', { name: /^Music|^Time for each/ })).toBeNull();
    expect(music.setTrack).not.toHaveBeenCalledWith('sunshine');
    vi.unstubAllGlobals();
  });

  describe('full screen', () => {
    const shown = () => dialog().querySelector('.pdx-mosaic-show')!;
    const idle = () => act(() => vi.advanceTimersByTimeAsync(3100));
    /** jsdom has no full screen: this one records the calls. */
    function fullscreen() {
      let element: Element | null = null;
      const request = vi.fn();
      request.mockImplementation(async () => {
        element = request.mock.contexts[request.mock.contexts.length - 1] as Element;
        document.dispatchEvent(new Event('fullscreenchange'));
      });
      const exit = vi.fn(async () => {
        element = null;
        document.dispatchEvent(new Event('fullscreenchange'));
      });
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
      Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
      Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: request });
      return { request, exit };
    }
    afterEach(() => {
      vi.useRealTimers();
      for (const [target, key] of [
        [document, 'fullscreenElement'],
        [document, 'exitFullscreen'],
        [HTMLElement.prototype, 'requestFullscreen'],
      ] as const)
        delete (target as unknown as Record<string, unknown>)[key];
    });
    async function open() {
      show();
      await ready();
      await start();
    }

    it('fills the screen with the show, and leaves again', async () => {
      const screenApi = fullscreen();
      await open();
      await act(async () => click('Full screen'));
      expect(screenApi.request.mock.contexts[0]).toBe(shown());
      expect(props().full).toBe(true);
      await act(async () => click('Exit full screen'));
      expect(screenApi.exit).toHaveBeenCalled();
      expect(props().full).toBe(false);
    });

    it('follows the browser when it leaves the full screen by itself', async () => {
      fullscreen();
      await open();
      await act(async () => click('Full screen'));
      await act(async () => void (await document.exitFullscreen()));
      expect(props().full).toBe(false);
    });

    it('works inside the page where the browser has no full screen', async () => {
      await open();
      await act(async () => click('Full screen'));
      expect(props().full).toBe(true);
      expect(screen.getByRole('button', { name: 'Exit full screen' })).toBeInTheDocument();
    });

    it('hides the controls after 3 s without input, and shows them again', async () => {
      await open();
      vi.useFakeTimers();
      await act(async () => click('Full screen'));
      expect(shown()).not.toHaveAttribute('data-quiet');
      await idle();
      expect(shown()).toHaveAttribute('data-quiet');
      expect(props().quiet).toBe(true);
      fireEvent.pointerMove(shown());
      expect(shown()).not.toHaveAttribute('data-quiet');
      await idle();
      fireEvent.keyDown(dialog(), { key: 'Tab' });
      expect(shown()).not.toHaveAttribute('data-quiet');
    });

    it('keeps the controls while a panel is open, and out of full screen', async () => {
      await open();
      vi.useFakeTimers();
      await idle();
      expect(shown()).not.toHaveAttribute('data-quiet');
      await act(async () => click('Full screen'));
      await act(async () => fireEvent.click(screen.getByRole('button', { name: /^Music/ })));
      await idle();
      expect(shown()).not.toHaveAttribute('data-quiet');
    });

    it('leaves the full screen with Escape, and stays on the mosaic', async () => {
      await open();
      await act(async () => click('Full screen'));
      const closes = !fireEvent.keyDown(dialog(), { key: 'Escape' });
      expect(closes).toBe(true);
      expect(props().full).toBe(false);
      expect(screen.getByTestId('stage')).toBeInTheDocument();
    });
  });
});

