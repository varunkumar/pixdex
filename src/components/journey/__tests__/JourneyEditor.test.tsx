import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LOOK } from '../../../journey/stops';
import { plainStyle } from '../../../journey/style';
import type { Journey, JourneyAlbumPhotos, JourneyData, JourneyPhoto, JourneyStop } from '../../../journey/types';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { CARD_MS } from '../../../mosaic/cards';
import { INTRO_MS } from '../../../mosaic/timeline';
import { renderWithRouter } from '../../../test/renderWithProviders';
import JourneyEditor from '../JourneyEditor';

vi.mock('../JourneyStage', () => ({
  JourneyStage: ({ onPlay }: { onPlay?: () => void }) => (
    <button type="button" onClick={onPlay}>
      Play
    </button>
  ),
}));
const routeAll = vi.hoisted(() => vi.fn(async (data: unknown) => data));
type OnLeg = (i: number, leg: unknown) => void;
const retryApproxRoutes = vi.hoisted(() => vi.fn<(data: unknown, onLeg: OnLeg) => Promise<void>>(async () => {}));
const TILES = vi.hoisted(() => ({ version: 8, sources: { tiles: {} }, layers: [] }));
vi.mock('../../../journey/services', async (orig) => ({
  ...(await orig<object>()),
  routeAll,
  retryApproxRoutes,
  // The background retries come at once in the tests.
  ROUTE_RETRY_AFTER: [1, 1, 1],
  pickStyle: async () => ({ provider: 'openfreemap', style: TILES }),
}));
const support = vi.hoisted(() => ({ videoChoice: vi.fn(async (choices: unknown[]) => choices[0]) }));
vi.mock('../../../mosaic/support', async (orig) => ({ ...(await orig<object>()), ...support }));
const video = vi.hoisted(() => ({
  makeVideo: vi.fn(async ({ source }: { source: { prepare: (t: number) => Promise<void> } }) => {
    await source.prepare(0);
    return { blob: new Blob(), silent: false };
  }),
}));
vi.mock('../../../mosaic/video', () => video);
const capture = vi.hoisted(() => ({ saveBlob: vi.fn() }));
vi.mock('../../../mosaic/capture', async (orig) => ({ ...(await orig<object>()), ...capture }));
const cards = vi.hoisted(() => ({ withCards: vi.fn<(source: unknown, o: unknown) => unknown>((source) => source) }));
vi.mock('../../../mosaic/cards', async (orig) => ({ ...(await orig<object>()), ...cards }));
const frames = vi.hoisted(() => ({ styles: [] as unknown[] }));
vi.mock('../../../journey/frames', async (orig) => {
  const real = await orig<typeof import('../../../journey/frames')>();
  return {
    ...real,
    createJourneyFrames: (_data: unknown, _size: unknown, o: { style: unknown }) => {
      const first = frames.styles.length === 0;
      frames.styles.push(o.style);
      return {
        canvas: {},
        prepare: async () => {
          const style = await o.style;
          if (first && style === TILES) throw new real.TilesFailed();
        },
        draw: () => undefined,
        destroy: () => undefined,
      };
    },
  };
});

const photo = (id: string, score: number): JourneyPhoto => ({ id, contentHash: `h-${id}`, dateTime: null, lat: null, lon: null, place: null, score });
const album = (name: string): JourneyAlbumPhotos => ({ name, date: '2024-01-01', place: null, gps: [], top: [photo(`${name}-1`, 9), photo(`${name}-2`, 8), photo(`${name}-3`, 7)] });
const stop = (id: string, over: Partial<JourneyStop> = {}): JourneyStop => ({
  id, kind: 'album', name: id, lat: 40, lon: -74, album: 'Dam', picks: [], seconds: null, ...over,
});
const legOf = (over = {}) => ({ mode: 'car' as const, seconds: null, km: 4.2, approx: false, line: [[-74, 40], [-74.1, 40.1]] as [number, number][], ...over });

function journey(data: Partial<JourneyData> = {}, more: Partial<Journey> = {}): Journey {
  return {
    id: 'j1',
    title: 'Trip',
    albums: ['Dam'],
    hiddenAlbums: [],
    data: { version: 1, stops: [stop('a'), stop('b')], legs: [legOf()], look: DEFAULT_LOOK, pace: 1, ...data },
    ...more,
  };
}

function show(j: Journey, role: 'owner' | 'viewer' = 'owner') {
  vi.spyOn(workerApiClient, 'getJourney').mockResolvedValue(j);
  vi.spyOn(workerApiClient, 'getJourneyPhotos').mockImplementation(async (names) => names.map(album));
  vi.spyOn(workerApiClient, 'getAlbumsPage').mockImplementation(async ({ name } = {}) => ({
    total: 1,
    albums: [{ name: name ?? '', photoCount: 3, coverPhotoId: null, coverThumbnailUrl: null, latestDate: null, role }],
  }));
  return renderWithRouter([{ path: '/journeys/:id', element: <JourneyEditor /> }], ['/journeys/j1']);
}

describe('JourneyEditor', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    routeAll.mockClear();
    vi.spyOn(workerApiClient, 'saveJourney').mockResolvedValue();
    vi.spyOn(workerApiClient, 'setAlbumPlace').mockResolvedValue();
    vi.spyOn(workerApiClient, 'getAlbums').mockResolvedValue(['Dam', 'Park', 'Bridge']);
    vi.spyOn(workerApiClient, 'search').mockResolvedValue([]);
  });

  it('an arrow key that cannot move the first stop does not save', async () => {
    show(journey());
    const grips = await screen.findAllByRole('button', { name: /^Move .*arrow keys/ });
    fireEvent.keyDown(grips[0], { key: 'ArrowUp' });
    await new Promise((r) => setTimeout(r, 2000));
    expect(workerApiClient.saveJourney).not.toHaveBeenCalled();
  });

  it('saves at once on play', async () => {
    show(journey());
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Big trip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(workerApiClient.saveJourney).toHaveBeenCalledTimes(1), { timeout: 500 });
    expect(vi.mocked(workerApiClient.saveJourney).mock.calls[0][1].title).toBe('Big trip');
  });

  it('owner sees save on album, viewer does not', async () => {
    const j = journey({ stops: [stop('a'), stop('b', { lat: null, lon: null })] });
    const { unmount } = show(j, 'owner');
    expect(await screen.findByText('needs a place')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^b\b/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Set place of b' }));
    expect(await screen.findByLabelText('Also save on the album')).toBeChecked();
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: '40.5, -74.2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use 40.5000, -74.2000' }));
    await waitFor(() => expect(workerApiClient.setAlbumPlace).toHaveBeenCalledTimes(1));
    expect(workerApiClient.setAlbumPlace).toHaveBeenCalledWith('Dam', { name: '40.5000, -74.2000', lat: 40.5, lon: -74.2 });
    unmount();

    show(j, 'viewer');
    fireEvent.click(await screen.findByRole('button', { name: /^b\b/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set place of b' }));
    expect(await screen.findByLabelText('Place')).toBeInTheDocument();
    await waitFor(() => expect(workerApiClient.getAlbumsPage).toHaveBeenCalled());
    expect(screen.queryByLabelText('Also save on the album')).toBeNull();
  });

  it('a third pick replaces the second and saves', async () => {
    show(journey({ stops: [stop('a', { picks: [{ photoId: 'Dam-1', album: 'Dam' }, { photoId: 'Dam-2', album: 'Dam' }] }), stop('b')] }));
    fireEvent.click(await screen.findByRole('button', { name: /^a\b/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Photo 3 of \d+$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick (replaces the 2nd)' }));
    expect(await screen.findByRole('button', { name: /^Photo 3 of \d+, pick 2$/ })).toBeInTheDocument();
    await waitFor(() => expect(workerApiClient.saveJourney).toHaveBeenCalled(), { timeout: 2000 });
    const calls = vi.mocked(workerApiClient.saveJourney).mock.calls;
    expect(calls[calls.length - 1][1].data.stops[0].picks.map((p) => p.photoId)).toEqual(['Dam-1', 'Dam-3']);
  });

  it('the card rows frame the stops; turning the closing card off saves it', async () => {
    show(journey({ stops: [stop('a', { picks: [{ photoId: 'Dam-1', album: 'Dam' }] }), stop('b', { picks: [{ photoId: 'Dam-2', album: 'Dam' }] })] }));
    const rows = await screen.findAllByRole('button', { name: /Opening card|^a\b|^b\b|Closing card/ });
    expect(rows.map((r) => /Opening|Closing/.exec(r.textContent ?? '')?.[0] ?? 'stop')).toEqual(['Opening', 'stop', 'stop', 'Closing']);
    fireEvent.click(screen.getByRole('switch', { name: 'Show the closing card' }));
    await waitFor(() => expect(workerApiClient.saveJourney).toHaveBeenCalled(), { timeout: 2000 });
    const calls = vi.mocked(workerApiClient.saveJourney).mock.calls;
    expect(calls[calls.length - 1][1].data.cards?.close.on).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Opening card/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('button', { name: 'Photo of stop 2' })).toBeInTheDocument();
  });

  it('at 10 albums the typeahead hides and the note "10 albums at most" shows', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => `Album ${i}`);
    vi.mocked(workerApiClient.getAlbums).mockResolvedValue([...ten, 'Extra 1', 'Extra 2']);
    show(journey({}, { albums: ten }));
    expect(await screen.findByText('10 albums at most')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Album 3' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Add an album…')).toBeNull();
  });

  it('shows the albums as chips, and the typeahead adds one with its date and GPS count', async () => {
    show(journey());
    expect(await screen.findByRole('button', { name: 'Remove Dam' })).toBeInTheDocument();
    expect(await screen.findByText('Jan 2024 · no GPS')).toBeInTheDocument();
    const input = screen.getByPlaceholderText('Add an album…');
    fireEvent.change(input, { target: { value: 'pa' } });
    fireEvent.click(await screen.findByRole('option', { name: /Park/ }));
    expect(await screen.findByRole('button', { name: 'Remove Park' })).toBeInTheDocument();
    expect(screen.queryByText('10 albums at most')).toBeNull();
  });

  it('Backspace in the empty album field does not remove an album', async () => {
    show(journey());
    await screen.findByRole('button', { name: 'Remove Dam' });
    const input = screen.getByPlaceholderText('Add an album…');
    fireEvent.keyDown(input, { key: 'Backspace', code: 'Backspace' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole('button', { name: 'Remove Dam' })).toBeInTheDocument();
  });

  it('Enter adds the first album that matches the text', async () => {
    show(journey());
    await screen.findByRole('button', { name: 'Remove Dam' });
    const input = screen.getByPlaceholderText('Add an album…');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'pa' } });
    await screen.findByRole('option', { name: /Park/ });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(await screen.findByRole('button', { name: 'Remove Park' })).toBeInTheDocument();
  });

  it('Add stop lists the spare GPS spots in time order and adds one at its time', async () => {
    const gps = (id: string, t: string, lat: number, place: string): JourneyPhoto => ({ ...photo(id, 5), dateTime: t, lat, lon: 10, place });
    const photos = [gps('g1', '2012-06-23T09:12:00', 10, 'One, XX'), gps('g2', '2012-06-24T10:00:00', 20, 'Two, XX'), gps('g3', '2012-06-25T11:00:00', 30, 'Three, XX')];
    const one = stop('one', { kind: 'gps', name: 'One', lat: 10, lon: 10, picks: [{ photoId: 'g1', album: 'Dam' }] });
    const three = stop('three', { kind: 'gps', name: 'Three', lat: 30, lon: 10, picks: [{ photoId: 'g3', album: 'Dam' }] });
    show(journey({ stops: [one, three], legs: [legOf()] }));
    vi.mocked(workerApiClient.getJourneyPhotos).mockImplementation(async () => [{ ...album('Dam'), gps: photos }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add stop' }));
    expect(await screen.findByText('GPS spots not in the journey · in time order')).toBeInTheDocument();
    const item = await screen.findByRole('menuitem', { name: /Two/ });
    expect(item).toHaveTextContent('Dam · 24 Jun 2012, 10:00 · 1 photo');
    expect(screen.queryByRole('menuitem', { name: /Three/ })).toBeNull();
    fireEvent.click(item);
    await waitFor(() => expect(screen.getAllByText(/^(One|Two|Three)$/).map((e) => e.textContent)).toEqual(['One', 'Two', 'Three']));
  });

  it('a chip removes its album', async () => {
    show(journey({}, { albums: ['Dam', 'Park'] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Park' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Park' })).toBeNull());
  });

  it('hidden album banner shows', async () => {
    show(journey({}, { albums: ['Dam', 'Gone'], hiddenAlbums: ['Gone'] }));
    expect(await screen.findByText('Album Gone is no longer visible. Its photos are not shown.')).toBeInTheDocument();
  });

  it('tries approximate routes again in the background, with no button', async () => {
    retryApproxRoutes.mockImplementation(async (_data, onLeg) => {
      onLeg(0, legOf({ km: 9.9 }));
    });
    show(journey({ legs: [legOf({ approx: true })] }));
    expect(await screen.findByText(/~4\.2 km/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry routes' })).toBeNull();
    await waitFor(() => expect(retryApproxRoutes).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(/~4\.2 km/)).toBeNull());
    expect(screen.queryByText(/approximate route/)).toBeNull();
  });

  it('a fixed route does not give the other approximate routes more tries', async () => {
    let calls = 0;
    retryApproxRoutes.mockImplementation(async (_data, onLeg) => {
      calls += 1;
      if (calls === 1) onLeg(1, legOf({ km: 9.9 }));
    });
    show(journey({ stops: [stop('a'), stop('b'), stop('c')], legs: [legOf({ approx: true }), legOf({ approx: true })] }));
    await waitFor(() => expect(retryApproxRoutes).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 300));
    expect(calls).toBe(3);
  });

  it('the video has the PixdeX cards at the start and the end, like the other videos', async () => {
    cards.withCards.mockClear();
    video.makeVideo.mockClear();
    show(journey());
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(capture.saveBlob).toHaveBeenCalled());
    const last = cards.withCards.mock.lastCall!;
    expect(last[1]).toMatchObject({ introMs: CARD_MS, endMs: CARD_MS, subtitle: 'Trip' });
    const { showMs } = last[1] as { showMs: number };
    const { holds } = video.makeVideo.mock.lastCall![0] as unknown as { holds: number[] };
    expect(holds).toEqual([showMs + 2 * CARD_MS - INTRO_MS]);
  });

  it('TilesFailed restarts on plain', async () => {
    frames.styles.length = 0;
    show(journey());
    fireEvent.click(await screen.findByRole('button', { name: 'Download video' }));
    await waitFor(() => expect(capture.saveBlob).toHaveBeenCalledTimes(1));
    expect(frames.styles).toHaveLength(2);
    expect(await frames.styles[1]).toEqual(plainStyle('light'));
    expect(capture.saveBlob.mock.calls[0][1]).toMatch(/^pixdex-journey-.*\.mp4$/);
    expect(screen.getByText('The map tiles did not load, so the video uses the plain map.')).toBeInTheDocument();
    expect(screen.queryByText('Could not make the video.')).not.toBeInTheDocument();
  });
});
