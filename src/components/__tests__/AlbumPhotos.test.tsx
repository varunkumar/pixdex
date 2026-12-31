import { recentAlbums } from '../../services/recentAlbums';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { loadHero } from '../../services/heroImage';
import { makePhoto } from '../../test/fixtures';
import { renderWithProviders, renderWithRouter } from '../../test/renderWithProviders';
import AlbumPhotos from '../AlbumPhotos';
import Albums from '../Albums';

vi.mock('../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    searchPage: vi.fn(),
    getMe: vi.fn(),
    getAlbumsPage: vi.fn(),
    getAlbumContents: vi.fn(),
    setAlbumCover: vi.fn(),
    thumbnailUrl: vi.fn((p: { thumbnailUrl?: string }) => `/api${p.thumbnailUrl}`),
  },
}));
vi.mock('../../services/originals', () => ({ getOriginalUrl: vi.fn(() => null) }));
vi.mock('../../services/heroImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/heroImage')>()),
  loadHero: vi.fn(),
}));

const FACE = {
  id: 'f1',
  photoId: 'ph1',
  thumbnailUrl: '/thumbnails/ph1',
  bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 },
  detScore: 0.9,
  personId: null,
  personName: null,
  status: 'unassigned' as const,
  matchScore: null,
};
const CONTENTS = {
  people: [
    { id: 'p1', name: 'Asha', canEdit: true, photoCount: 3, cover: FACE },
    { id: 'p2', name: null, canEdit: true, photoCount: 1, cover: null },
  ],
  known: [{ id: 'Q1', name: 'Some Star', photoCount: 2, cover: FACE }],
  species: [
    { scientific: 'Elephas maximus', common: 'Asian Elephant', photoCount: 4, coverPhotoId: 'ph1', thumbnailUrl: '/thumbnails/ph1' },
  ],
};

function renderAlbum(route = '/albums/Kanha') {
  return renderWithRouter(
    [
      {
        path: '/albums/:name',
        element: <AlbumPhotos />,
      },
    ],
    [route]
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.mocked(workerApiClient.getMe).mockResolvedValue({ email: 'v@x', admin: false });
  vi.mocked(workerApiClient.searchPage).mockResolvedValue({ results: [makePhoto()], total: 1 });
  vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
    albums: [
      {
        name: 'Kanha',
        photoCount: 1,
        coverPhotoId: 'other',
        coverThumbnailUrl: null,
        latestDate: null,
        role: 'owner',
      },
    ],
    total: 1,
  });
  vi.mocked(workerApiClient.setAlbumCover).mockResolvedValue();
  vi.mocked(workerApiClient.getAlbumContents).mockResolvedValue(CONTENTS);
  vi.mocked(loadHero).mockResolvedValue(null);
});

describe('AlbumPhotos tabs', () => {
  it('shows a named spinner while the photos load', () => {
    vi.mocked(workerApiClient.searchPage).mockReturnValue(new Promise(() => {}));
    renderAlbum();
    expect(screen.getByRole('progressbar', { name: 'Loading photos' })).toBeInTheDocument();
  });

  it('shows People and Species tabs with counts once contents load', async () => {
    renderAlbum();
    expect(await screen.findByRole('tab', { name: /People/ })).toHaveTextContent('3');
    expect(screen.getByRole('tab', { name: /Species/ })).toHaveTextContent('1');
    expect(screen.getByRole('tab', { name: /Photos/ })).toBeInTheDocument();
    expect(workerApiClient.getAlbumContents).toHaveBeenCalledWith('Kanha');
  });

  it('names the tab list, and arrow keys move focus without selecting', async () => {
    renderAlbum();
    await screen.findByRole('tab', { name: /People/ });
    expect(screen.getByRole('tablist', { name: 'Album views' })).toBeInTheDocument();
    const photos = screen.getByRole('tab', { name: /Photos/ });
    photos.focus();
    fireEvent.keyDown(photos, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: /People/ })).toHaveFocus();
    expect(photos).toHaveAttribute('aria-selected', 'true');
  });

  it('hides both tabs for empty contents', async () => {
    vi.mocked(workerApiClient.getAlbumContents).mockResolvedValue({ people: [], known: [], species: [] });
    renderAlbum();
    expect((await screen.findAllByText('A leopard in a tree.')).length).toBeGreaterThan(0);
    await waitFor(() => expect(workerApiClient.getAlbumContents).toHaveBeenCalled());
    expect(screen.queryByRole('tab', { name: /People/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Species/ })).not.toBeInTheDocument();
  });

  it('shows one line on a contents error and keeps the photos', async () => {
    vi.mocked(workerApiClient.getAlbumContents).mockRejectedValue(new Error('boom'));
    renderAlbum();
    expect(await screen.findByText(/could not load people and species/i)).toBeInTheDocument();
    expect(screen.getAllByText('A leopard in a tree.').length).toBeGreaterThan(0);
  });

  it('filters by a person tile, shows the chip and the total, and clearing drops the param', async () => {
    const { router } = renderAlbum('/albums/Kanha?page=2&tab=people');
    fireEvent.click(await screen.findByRole('button', { name: /^Asha/ }));
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenLastCalledWith({
        album: 'Kanha',
        people: ['p1'],
        sort: 'rating',
        limit: 48,
        offset: 0,
      })
    );
    expect(router.state.location.search).toBe('?people=p1');
    expect(await screen.findByText('Asha')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenLastCalledWith({ album: 'Kanha', sort: 'rating', limit: 48, offset: 0 })
    );
  });

  it('uses known for a known tile and species for a species tile', async () => {
    renderAlbum('/albums/Kanha?tab=people');
    fireEvent.click(await screen.findByRole('button', { name: /^Some Star/ }));
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenLastCalledWith(expect.objectContaining({ known: ['Q1'] }))
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    fireEvent.click(await screen.findByRole('tab', { name: /Species/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Asian Elephant/ }));
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ species: 'Elephas maximus' })
      )
    );
  });

  it('applies only the first filter kind from the URL', async () => {
    renderAlbum('/albums/Kanha?people=p1&species=x');
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenCalledWith({
        album: 'Kanha',
        people: ['p1'],
        sort: 'rating',
        limit: 48,
        offset: 0,
      })
    );
  });

  it('deep link by species shows the scientific name chip before contents load', async () => {
    vi.mocked(workerApiClient.getAlbumContents).mockReturnValue(new Promise(() => {}));
    renderAlbum('/albums/Kanha?species=Elephas%20maximus');
    expect(await screen.findByText('Elephas maximus')).toBeInTheDocument();
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenCalledWith(expect.objectContaining({ species: 'Elephas maximus' }))
    );
  });

  it('an unknown species deep link shows the chip and the filtered empty message, no error', async () => {
    vi.mocked(workerApiClient.searchPage).mockResolvedValue({ results: [], total: 0 });
    renderAlbum('/albums/Kanha?species=Nope');
    expect(await screen.findByText('Nope')).toBeInTheDocument();
    expect(await screen.findByText('No photos in this album match this filter.')).toBeInTheDocument();
    expect(screen.queryByText('This album has no photos.')).not.toBeInTheDocument();
    expect(screen.queryByText(/error/i)).not.toBeInTheDocument();
  });

  it('keeps the plain empty message when no filter is active', async () => {
    vi.mocked(workerApiClient.searchPage).mockResolvedValue({ results: [], total: 0 });
    renderAlbum();
    expect(await screen.findByText('This album has no photos.')).toBeInTheDocument();
  });

  it('links an own person chip to the person page, once contents load', async () => {
    renderAlbum('/albums/Kanha?people=p1');
    expect(await screen.findByRole('link', { name: 'View all photos of Asha' })).toHaveAttribute('href', '/people/p1');
  });

  it('links a species chip to the species page, once contents load', async () => {
    renderAlbum('/albums/Kanha?species=Elephas%20maximus');
    expect(await screen.findByRole('link', { name: /view all photos of/i })).toHaveAttribute(
      'href',
      '/species/Elephas%20maximus'
    );
  });

  it('shows no person link before contents load', async () => {
    vi.mocked(workerApiClient.getAlbumContents).mockReturnValue(new Promise(() => {}));
    renderAlbum('/albums/Kanha?people=p1');
    expect(await screen.findByText('Person')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /view all photos/i })).not.toBeInTheDocument();
  });

  it('shows no person link for a person the user does not own, nor for known', async () => {
    vi.mocked(workerApiClient.getAlbumContents).mockResolvedValue({
      ...CONTENTS,
      people: [{ id: 'p9', name: 'Theirs', canEdit: false, photoCount: 1, cover: null }],
    });
    const { router } = renderAlbum('/albums/Kanha?people=p9');
    expect(await screen.findByText('Theirs')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /view all photos/i })).not.toBeInTheDocument();
    await router.navigate('/albums/Kanha?known=Q1');
    expect(await screen.findByText('Some Star')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /view all photos/i })).not.toBeInTheDocument();
  });

  it('labels a nameless person Unnamed', async () => {
    renderAlbum('/albums/Kanha?tab=people');
    expect(await screen.findByRole('button', { name: /^Unnamed/ })).toBeInTheDocument();
  });
});

describe('AlbumPhotos', () => {
  it('records an opened album for "Go to album", but not Favourites', async () => {
    localStorage.clear();
    vi.mocked(workerApiClient.getMe).mockResolvedValue({ email: 'u@example.com', admin: false });
    renderWithProviders(<AlbumPhotos />, { route: '/albums/Kanha', path: '/albums/:name' });
    await waitFor(() => expect(recentAlbums('u@example.com')).toEqual(['Kanha']));
    cleanup();
    renderWithProviders(<AlbumPhotos />, { route: '/albums/%40favourites', path: '/albums/:name' });
    expect((await screen.findAllByText('A leopard in a tree.')).length).toBeGreaterThan(0);
    expect(recentAlbums('u@example.com')).toEqual(['Kanha']);
  });

  it('lists the album photos by date using the decoded name from the URL', async () => {
    renderWithProviders(<AlbumPhotos />, {
      route: `/albums/${encodeURIComponent('A/B #1')}`,
      path: '/albums/:name',
    });

    expect(await screen.findByRole('heading', { name: 'A/B #1' })).toBeInTheDocument();
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenCalledWith({
        album: 'A/B #1',
        sort: 'rating',
        limit: 48,
        offset: 0,
      })
    );
    expect((await screen.findAllByText('A leopard in a tree.')).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /all albums/i })).toHaveAttribute('href', '/albums');
  });

  it('sorts photos through the URL', async () => {
    renderWithProviders(<AlbumPhotos />, { route: '/albums/Kanha', path: '/albums/:name' });
    fireEvent.click(await screen.findByRole('button', { name: 'Alphabetical' }));
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenLastCalledWith({
        album: 'Kanha',
        sort: 'name',
        limit: 48,
        offset: 0,
      })
    );
  });

  it('sorts by best rated at first and keeps Newest first in the URL when it is chosen', async () => {
    const { router } = renderAlbum();
    expect(await screen.findByRole('button', { name: 'Best rated' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Newest first' }));
    await waitFor(() => expect(router.state.location.search).toBe('?sort=date'));
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenLastCalledWith({ album: 'Kanha', sort: 'date', limit: 48, offset: 0 })
    );
  });

  it('sets a photo as the album cover', async () => {
    renderWithProviders(<AlbumPhotos />, { route: '/albums/Kanha', path: '/albums/:name' });
    // Each tile's button names its photo, so a screen reader can tell them apart.
    const buttons = await screen.findAllByRole('button', { name: /^set as cover: /i });
    expect(buttons[0]).toHaveAccessibleName(/leopard in a tree/i);
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(workerApiClient.setAlbumCover).toHaveBeenCalledWith('Kanha', makePhoto().id));
  });

  it('reports a failed cover change as a notification', async () => {
    vi.mocked(workerApiClient.setAlbumCover).mockRejectedValue(new Error('Cover exploded'));
    renderAlbum();
    fireEvent.click(await screen.findByRole('button', { name: /^set as cover/i }));
    expect((await screen.findByText('Cover exploded')).closest('.mantine-Notification-root')).not.toBeNull();
  });

  it('marks the current cover photo with a Cover badge instead of a button', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [
        {
          name: 'Kanha',
          photoCount: 1,
          coverPhotoId: makePhoto().id,
          coverThumbnailUrl: null,
          latestDate: null,
          role: 'owner',
        },
      ],
      total: 1,
    });
    renderWithProviders(<AlbumPhotos />, { route: '/albums/Kanha', path: '/albums/:name' });
    const badge = await screen.findByText('Cover');
    expect(badge.closest('.pdx-tile-actions')).toBeNull(); // visible without hover
    expect(screen.queryByRole('button', { name: /set as cover/i })).not.toBeInTheDocument();
  });

  it('returns to the albums listing it came from, keeping its sort', async () => {
    // A total that really has a page 2, so the pagination never clamps the page away (the clamp raced this test).
    const base = await workerApiClient.getAlbumsPage();
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({ ...base, total: 60 });
    renderWithRouter(
      [
        { path: '/albums', element: <Albums /> },
        { path: '/albums/:name', element: <AlbumPhotos /> },
      ],
      ['/albums?sort=rating&page=2']
    );
    fireEvent.click(await screen.findByRole('link', { name: /kanha/i }));
    expect(await screen.findByRole('link', { name: /all albums/i })).toHaveAttribute(
      'href',
      '/albums?sort=rating&page=2'
    );
  });

  it('hides the cover picker and Share button for a shared-with-you album', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [
        {
          name: 'Kanha',
          photoCount: 1,
          coverPhotoId: 'other',
          coverThumbnailUrl: null,
          latestDate: null,
          role: 'viewer',
        },
      ],
      total: 1,
    });
    renderWithProviders(<AlbumPhotos />, { route: '/albums/Kanha', path: '/albums/:name' });
    expect((await screen.findAllByText('A leopard in a tree.')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Shared with you')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /set as cover/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^share/i })).not.toBeInTheDocument();
  });

  it('shows Share and the sharee avatars to the owner of a shared album', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [
        {
          name: 'Kanha',
          photoCount: 1,
          coverPhotoId: 'other',
          coverThumbnailUrl: null,
          latestDate: null,
          role: 'owner',
          sharedWith: ['a@example.com'],
        },
      ],
      total: 1,
    });
    renderWithProviders(<AlbumPhotos />, { route: '/albums/Kanha', path: '/albums/:name' });
    expect(await screen.findByRole('button', { name: /^share/i })).toBeInTheDocument();
    expect(screen.getByLabelText('a@example.com')).toBeInTheDocument();
  });
});

describe('AlbumPhotos Favourites', () => {
  const favourites = (over = {}) => ({
    name: '@favourites',
    photoCount: 0,
    coverPhotoId: null,
    coverThumbnailUrl: null,
    latestDate: null,
    role: 'owner' as const,
    virtual: true,
    ...over,
  });

  it('asks for the reserved name, shows the label, and offers no Share', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({ albums: [favourites({ photoCount: 1 })], total: 0 });
    renderWithProviders(<AlbumPhotos />, { route: '/albums/%40favourites', path: '/albums/:name' });
    expect(await screen.findByRole('heading', { name: 'Favourites' })).toBeInTheDocument();
    expect(screen.queryByText('@favourites')).not.toBeInTheDocument();
    expect(workerApiClient.getAlbumsPage).toHaveBeenCalledWith({ limit: 1, name: '@favourites' });
    expect(workerApiClient.searchPage).toHaveBeenCalledWith(expect.objectContaining({ album: '@favourites' }));
    expect(screen.queryByRole('button', { name: /^share/i })).not.toBeInTheDocument();
  });

  it('says there are no favourites yet, and how to add one', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({ albums: [favourites()], total: 0 });
    vi.mocked(workerApiClient.searchPage).mockResolvedValue({ results: [], total: 0 });
    renderWithProviders(<AlbumPhotos />, { route: '/albums/%40favourites', path: '/albums/:name' });
    expect(await screen.findByText(/No favourites yet/)).toBeInTheDocument();
    expect(screen.queryByText('This album has no photos.')).not.toBeInTheDocument();
  });
});

describe('AlbumPhotos hero', () => {
  const HASH = 'c'.repeat(32);
  const withCover = (role: 'owner' | 'viewer', coverThumbnailUrl: string | null = `/thumbnails/${HASH}`) =>
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [{ name: 'Kanha', photoCount: 128, coverPhotoId: 'cov', coverThumbnailUrl, latestDate: null, role }],
      total: 1,
    });

  it('shows the name and the album photo count once, inside the hero', async () => {
    withCover('owner');
    const { container } = renderAlbum();
    await waitFor(() => expect(container.querySelector('.pdx-hero')).toBeInTheDocument());
    expect((await screen.findAllByText('A leopard in a tree.')).length).toBeGreaterThan(0);
    const headings = screen.getAllByRole('heading', { name: 'Kanha' });
    expect(headings).toHaveLength(1);
    const hero = headings[0].closest<HTMLElement>('.pdx-hero');
    expect(hero).not.toBeNull();
    expect(within(hero!).getByText('128 photos')).toBeInTheDocument();
    // The row's own count (the photo list total is 1) is gone without a filter.
    expect(screen.queryByText('1 photo')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alphabetical' })).toBeInTheDocument();
  });

  it.each(['owner', 'viewer'] as const)('loads the hero for the album cover (%s)', async (role) => {
    withCover(role);
    renderAlbum();
    await waitFor(() => expect(loadHero).toHaveBeenCalledWith('Kanha', HASH, 'cov'));
  });

  it.each([
    ['owner', true],
    ['viewer', false],
  ] as const)('applies the saved framing and offers Reposition to the owner only (%s)', async (role, offered) => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [
        {
          name: 'Kanha',
          photoCount: 128,
          coverPhotoId: 'cov',
          coverThumbnailUrl: `/thumbnails/${HASH}`,
          coverFraming: { x: 20, y: 70, zoom: 1.5 },
          latestDate: null,
          role,
        },
      ],
      total: 1,
    });
    vi.mocked(loadHero).mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    const { createObjectURL, revokeObjectURL } = URL;
    // jsdom has no object URLs.
    Object.assign(URL, { createObjectURL: () => 'blob:hero', revokeObjectURL: () => {} });
    try {
      const { unmount } = renderAlbum();
      const img = await screen.findByRole('img', { name: 'Cover photo of Kanha' });
      expect(img.style.objectPosition).toBe('20% 70%');
      fireEvent.load(img);
      expect(screen.queryByRole('button', { name: 'Reposition' }) !== null).toBe(offered);
      unmount();
    } finally {
      Object.assign(URL, { createObjectURL, revokeObjectURL });
    }
  });

  it('keeps the filtered total in the row while a filter is active', async () => {
    withCover('owner');
    const { container } = renderAlbum('/albums/Kanha?species=Nope');
    await waitFor(() => expect(container.querySelector('.pdx-hero')).toBeInTheDocument());
    const count = await screen.findByText('1 photo');
    expect(count.closest('.pdx-hero')).toBeNull();
    expect(screen.getByText('128 photos').closest('.pdx-hero')).not.toBeNull();
  });

  it('keeps the old header without a cover thumbnail', async () => {
    withCover('owner', null);
    const { container } = renderAlbum();
    expect(await screen.findByRole('button', { name: /^share/i })).toBeInTheDocument();
    expect(await screen.findByText('1 photo')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Kanha' })).toHaveLength(1);
    expect(container.querySelector('.pdx-hero')).toBeNull();
    expect(loadHero).not.toHaveBeenCalled();
  });
});

const album = (photoCount: number, role: 'owner' | 'viewer' = 'viewer') =>
  vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
    albums: [{ name: 'Kanha', photoCount, coverPhotoId: 'c', coverThumbnailUrl: null, latestDate: null, role }],
    total: 1,
  });
const webGpu = () => Object.defineProperty(navigator, 'gpu', { configurable: true, value: {} });
const noWebGpu = () => delete (navigator as unknown as Record<string, unknown>).gpu;
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('AlbumPhotos slideshow menu', () => {
  afterEach(noWebGpu);
  const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Slideshow' }));
  const item = (name: string) => screen.queryByRole('menuitem', { name });

  it('offers both shows of an album with 4 photos, also to a viewer', async () => {
    webGpu();
    album(4);
    const { router } = renderAlbum();
    await open();
    expect(await screen.findByRole('menuitem', { name: 'Play all photos' })).toHaveAttribute('href', '/albums/Kanha/carousel');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Create slideshow' }));
    await waitFor(() => expect(router.state.location.search).toBe('?pick=1'));
  });

  it.each([
    ['3 photos', 3, true],
    ['1 photo', 1, true],
    ['no WebGPU', 40, false],
  ])('offers the carousel only with %s', async (_, count, gpu) => {
    if (gpu) webGpu();
    album(count);
    renderAlbum();
    await open();
    expect(await screen.findByRole('menuitem', { name: 'Play all photos' })).toBeInTheDocument();
    expect(item('Create slideshow')).toBeNull();
  });

  it('has no button for an album with no photos', async () => {
    webGpu();
    album(0);
    renderAlbum();
    await screen.findByText('Shared with you');
    expect(button('Slideshow')).toBeNull();
  });
});

describe('AlbumPhotos pick mode', () => {
  const photo = (n: number) => makePhoto({ id: `p${n}`, filename: `f${n}.jpg`, shortCaption: `Photo ${n}`, thumbnailUrl: `/thumbnails/h${n}` });
  const results = (from: number, count: number) => ({ results: Array.from({ length: count }, (_, i) => photo(from + i)), total: 60 });
  const stored = (count: number) =>
    window.localStorage.setItem(
      'pixdex.slideshow.picks',
      JSON.stringify({ 'v@x': { Kanha: Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, hash: `h${i + 1}` })) } })
    );
  const tile = (n: number) => screen.queryByRole('button', { name: new RegExp(`^Photo ${n}(,|$)`) });
  const tap = (n: number) => fireEvent.click(tile(n)!);
  const count = (n: number) => expect(screen.getByRole('status')).toHaveTextContent(`${n} of 20`);
  const picking = async (route = '/albums/Kanha?pick=1') => {
    const view = renderAlbum(route);
    await screen.findByRole('button', { name: 'Done' });
    await waitFor(() => expect(tile(1)).not.toBeNull());
    return view;
  };

  beforeEach(() => {
    webGpu();
    album(60, 'owner');
    vi.mocked(workerApiClient.searchPage).mockResolvedValue(results(1, 24));
  });
  afterEach(noWebGpu);

  it('picks and removes with a tap, numbers the picks and opens no photo', async () => {
    const { router } = await picking();
    expect(screen.queryByRole('link', { name: /^Photo 1(,|$)/ })).toBeNull();
    tap(3);
    tap(1);
    count(2);
    expect(tile(3)).toHaveAttribute('aria-pressed', 'true');
    expect(tile(3)).toHaveTextContent('1');
    expect(tile(1)).toHaveTextContent('2');
    tap(3);
    count(1);
    expect(tile(3)).toHaveAttribute('aria-pressed', 'false');
    expect(router.state.location.pathname).toBe('/albums/Kanha');
  });

  it('shows no owner control on the tiles', async () => {
    await picking();
    expect(screen.queryAllByRole('button', { name: /^Set as cover/ })).toHaveLength(0);
    expect(button('Slideshow')).toBeNull();
  });

  it('offers Play at 4 photos, and says how many more it needs before', async () => {
    const { router } = await picking();
    tap(1);
    tap(2);
    expect(screen.getByText('Pick 2 more photos to play.')).toBeInTheDocument();
    expect(button('Play')).toBeNull();
    tap(3);
    expect(screen.getByText('Pick 1 more photo to play.')).toBeInTheDocument();
    tap(4);
    click('Play');
    await waitFor(() => expect(router.state.location.pathname).toBe('/albums/Kanha/slideshow'));
    expect(router.state.location.state).toEqual({ fromApp: true });
  });

  it('removes from the bar, clears, and ends with Done', async () => {
    stored(2);
    const { router } = await picking();
    count(2);
    click('Remove photo 1');
    count(1);
    expect(tile(2)).toHaveTextContent('1');
    click('Clear');
    count(0);
    expect(button('Clear')).toBeNull();
    click('Done');
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('adds no photo after 20, and still removes one', async () => {
    stored(20);
    await picking();
    count(20);
    expect(screen.getByText('20 photos is the limit')).toBeInTheDocument();
    expect(tile(21)).toBeNull();
    tap(20);
    count(19);
    expect(tile(21)).not.toBeNull();
  });

  it('keeps the picks when the page changes', async () => {
    const { router } = await picking();
    tap(1);
    vi.mocked(workerApiClient.searchPage).mockResolvedValue(results(25, 24));
    await router.navigate('/albums/Kanha?pick=1&page=2');
    await waitFor(() => expect(tile(25)).not.toBeNull());
    tap(25);
    count(2);
    expect(tile(25)).toHaveTextContent('2');
  });

  it('ignores pick mode without WebGPU', async () => {
    noWebGpu();
    renderAlbum('/albums/Kanha?pick=1');
    expect(await screen.findByRole('link', { name: /^Photo 1(,|$)/ })).toBeInTheDocument();
    expect(button('Done')).toBeNull();
  });
});
