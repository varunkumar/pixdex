import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { makePhoto } from '../../../test/fixtures';
import { leaveAndGoBack, renderWithRouter } from '../../../test/renderWithProviders';
import type { Bounds, MapView } from '../../../map/points';
import MapPage from '../MapPage';

vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    getMapPoints: vi.fn(),
    getMapPhotos: vi.fn(),
    getAlbums: vi.fn(),
    getPeople: vi.fn(),
    getKnownPeople: vi.fn(),
    thumbnailUrl: vi.fn((p: { thumbnailUrl?: string }) => `/api${p.thumbnailUrl}`),
  },
}));
vi.mock('../../../services/originals', () => ({ getOriginalUrl: vi.fn(() => null) }));

type MoveFn = (bounds: Bounds, view: MapView) => void;
const map = vi.hoisted(() => ({ onMove: null as null | ((b: Bounds, v: MapView) => void), count: 0 }));
vi.mock('../PhotoMap', () => ({
  PhotoMap: (p: { points: unknown[]; onMove: MoveFn }) => {
    map.onMove = p.onMove;
    map.count = p.points.length;
    return <div data-testid="photo-map-stub" />;
  },
}));

// Like the Timeline test: observe() reports the current state at once.
let sentinelInView = false;
class FakeIntersectionObserver {
  private readonly cb: IntersectionObserverCallback;
  constructor(cb: IntersectionObserverCallback) {
    this.cb = cb;
  }
  observe() {
    this.cb([{ isIntersecting: sentinelInView } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  unobserve() {}
  disconnect() {}
}

const WORLD: Bounds = { west: -180, south: -90, east: 180, north: 90 };
const pointsOf = (n: number, prefix = 'p') => Array.from({ length: n }, (_, i) => [`${prefix}${i}`, 10, 20 + i * 0.001] as [string, number, number]);
const photosFor = (ids: string[]) => ids.map((id) => makePhoto({ id, description: `Photo ${id}.` }));

const renderAt = (url: string) =>
  renderWithRouter(
    [
      { path: '/map', element: <MapPage /> },
      { path: '/elsewhere', element: <div>elsewhere</div> },
    ],
    [url],
  );
const search = (router: { state: { location: { search: string } } }) => new URLSearchParams(router.state.location.search);

async function move(bounds: Bounds = WORLD) {
  await waitFor(() => expect(map.onMove).not.toBeNull());
  act(() => map.onMove!(bounds, { lat: 1, lon: 2, zoom: 3 }));
}

describe('MapPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    map.onMove = null;
    sentinelInView = false;
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    // Desktop width: the grid sits beside the map.
    vi.mocked(window.matchMedia).mockImplementation((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    vi.mocked(workerApiClient.getAlbums).mockResolvedValue(['Kanha', 'Kaziranga']);
    vi.mocked(workerApiClient.getPeople).mockResolvedValue([]);
    vi.mocked(workerApiClient.getKnownPeople).mockResolvedValue([]);
    vi.mocked(workerApiClient.getMapPoints).mockResolvedValue({ points: pointsOf(70), truncated: false });
    vi.mocked(workerApiClient.getMapPhotos).mockImplementation(async (ids) => photosFor(ids));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the count and the first page of photos in the area', async () => {
    renderAt('/map');
    await waitFor(() => expect(map.count).toBe(70));
    await move();
    expect(await screen.findByText('70 photos in this area')).toBeInTheDocument();
    await waitFor(() => expect(workerApiClient.getMapPhotos).toHaveBeenCalledTimes(1));
    expect(vi.mocked(workerApiClient.getMapPhotos).mock.calls[0][0]).toEqual(pointsOf(60).map((p) => p[0]));
    expect(await screen.findByAltText('Photo p0.')).toBeInTheDocument();
  });

  it('loads the next page on scroll', async () => {
    renderAt('/map');
    await waitFor(() => expect(map.count).toBe(70));
    sentinelInView = true;
    await move();
    await waitFor(() => expect(workerApiClient.getMapPhotos).toHaveBeenCalledTimes(2));
    expect(vi.mocked(workerApiClient.getMapPhotos).mock.calls[1][0]).toEqual(pointsOf(70).slice(60).map((p) => p[0]));
  });

  it('keeps the newer grid when an older answer comes late', async () => {
    let releaseOld: () => void = () => {};
    vi.mocked(workerApiClient.getMapPhotos)
      .mockImplementationOnce((ids) => new Promise((resolve) => (releaseOld = () => resolve(photosFor(ids)))))
      .mockImplementation(async (ids) => photosFor(ids));
    renderAt('/map');
    await waitFor(() => expect(map.count).toBe(70));
    await move();
    await waitFor(() => expect(workerApiClient.getMapPhotos).toHaveBeenCalledTimes(1));
    // A smaller area holds only p0 (the points sit at lon 20 + i * 0.001).
    await move({ west: 19.9, south: 0, east: 20.0005, north: 20 });
    expect(await screen.findByText('1 photo in this area')).toBeInTheDocument();
    expect(await screen.findByAltText('Photo p0.')).toBeInTheDocument();
    await act(async () => releaseOld());
    expect(screen.queryByAltText('Photo p5.')).toBeNull();
  });

  it('says when there are no photos with a location', async () => {
    vi.mocked(workerApiClient.getMapPoints).mockResolvedValue({ points: [], truncated: false });
    renderAt('/map');
    expect(await screen.findByText('No photos with a location.')).toBeInTheDocument();
  });

  it('says when there are no photos in this area', async () => {
    renderAt('/map');
    await waitFor(() => expect(map.count).toBe(70));
    await move({ west: 100, south: 0, east: 110, north: 5 });
    expect(await screen.findByText('No photos in this area. Zoom out or move the map.')).toBeInTheDocument();
    expect(workerApiClient.getMapPhotos).not.toHaveBeenCalled();
  });

  it('says when the points are capped', async () => {
    vi.mocked(workerApiClient.getMapPoints).mockResolvedValue({ points: pointsOf(3), truncated: true });
    renderAt('/map');
    expect(await screen.findByText(/Showing the best 50,000 photos/)).toBeInTheDocument();
  });

  it('says when the points could not load, and retries', async () => {
    vi.mocked(workerApiClient.getMapPoints).mockRejectedValueOnce(new Error('boom'));
    renderAt('/map');
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(map.count).toBe(70));
  });

  it('the album filter writes album= and drops at=', async () => {
    const { router } = renderAt('/map?at=1,2,3');
    fireEvent.click(await screen.findByLabelText('Select photo album'));
    fireEvent.click(await screen.findByText('Kaziranga'));
    await waitFor(() => expect(search(router).get('album')).toBe('Kaziranga'));
    expect(search(router).get('at')).toBeNull();
    await waitFor(() => expect(workerApiClient.getMapPoints).toHaveBeenLastCalledWith({ album: 'Kaziranga' }));
  });

  it('on a phone, puts the grid in a sheet that the count opens', async () => {
    vi.mocked(window.matchMedia).mockImplementation((query: string) => ({ matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }));
    renderAt('/map');
    await waitFor(() => expect(map.count).toBe(70));
    await move();
    const handle = await screen.findByRole('button', { name: /70 photos in this area/ });
    expect(screen.queryByAltText('Photo p0.')).toBeNull();
    fireEvent.click(handle);
    expect(await screen.findByAltText('Photo p0.')).toBeInTheDocument();
  });

  it('on a phone, keeps the sheet open after a photo and Back', async () => {
    vi.mocked(window.matchMedia).mockImplementation((query: string) => ({ matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }));
    const { router } = renderAt('/map');
    await waitFor(() => expect(map.count).toBe(70));
    await move();
    fireEvent.click(await screen.findByRole('button', { name: /70 photos in this area/ }));
    expect(await screen.findByAltText('Photo p0.')).toBeInTheDocument();
    await leaveAndGoBack(router);
    await move();
    expect(await screen.findByAltText('Photo p0.')).toBeInTheDocument();
  });

  it('shows the Favourites album as "Favourites"', async () => {
    renderAt('/map?album=%40favourites');
    await waitFor(() => expect(workerApiClient.getMapPoints).toHaveBeenCalledWith({ album: '@favourites' }));
    await waitFor(() => expect(screen.getByLabelText('Select photo album')).toHaveValue('Favourites'));
  });
});
