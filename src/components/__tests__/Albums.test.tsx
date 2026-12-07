import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { renderWithProviders, renderWithRouter } from '../../test/renderWithProviders';
import Albums from '../Albums';

vi.mock('../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    getAlbumsPage: vi.fn(),
    thumbnailUrl: vi.fn((p: { thumbnailUrl?: string }) => (p.thumbnailUrl ? `/api${p.thumbnailUrl}` : '')),
  },
}));

const album = (name: string, over = {}) => ({
  name,
  photoCount: 3,
  coverPhotoId: 'c1',
  coverThumbnailUrl: '/thumbnails/h1',
  latestDate: '2026-03-01T10:00:00.000Z',
  role: 'owner' as const,
  ...over,
});

describe('Albums', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [album('Kanha 2026'), album('A/B ? #1 & Ünï', { coverThumbnailUrl: null, latestDate: null })],
      total: 100,
    });
  });

  it('requests the first page of 48 and shows cover, name and count', async () => {
    renderWithProviders(<Albums />, { route: '/albums' });
    expect(await screen.findByText('Kanha 2026')).toBeInTheDocument();
    expect(workerApiClient.getAlbumsPage).toHaveBeenCalledWith({ limit: 48, offset: 0, sort: 'date' });
    expect(screen.getAllByText(/3 photos/).length).toBeGreaterThan(0);
    const cover = screen.getByRole('img', { name: /kanha 2026/i });
    expect(cover).toHaveAttribute('src', '/api/thumbnails/h1');
    // The whole cover photo is shown, never cropped.
    expect(cover.getAttribute('style')).toContain('--image-object-fit: contain');
    expect(screen.getByText('Showing 1-48 of 100')).toBeInTheDocument();
  });

  it('shows the Favourites card by its label, linked by the reserved name, with no Share', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [album('@favourites', { virtual: true, photoCount: 2 }), album('Kanha 2026', { role: 'viewer' as const })],
      total: 1,
    });
    renderWithProviders(<Albums />, { route: '/albums' });
    expect(await screen.findByText('Favourites')).toBeInTheDocument();
    expect(screen.queryByText('@favourites')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Favourites/ })).toHaveAttribute('href', '/albums/%40favourites');
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
  });

  it('loads the first four covers at once and the rest as they come into view', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: ['a', 'b', 'c', 'd', 'e'].map((n) => album(n)),
      total: 5,
    });
    renderWithProviders(<Albums />, { route: '/albums' });
    await screen.findByText('e');
    expect(screen.getAllByRole('img').map((i) => i.getAttribute('loading'))).toEqual([null, null, null, null, 'lazy']);
  });

  it('links each album to its own page with the name encoded', async () => {
    renderWithProviders(<Albums />, { route: '/albums' });
    const link = await screen.findByRole('link', { name: /kanha 2026/i });
    expect(link).toHaveAttribute('href', '/albums/Kanha%202026');
    const odd = screen.getByRole('link', { name: /A\/B \? #1 & Ünï/ });
    expect(odd).toHaveAttribute('href', `/albums/${encodeURIComponent('A/B ? #1 & Ünï')}`);
  });

  it('renders an album with no cover and no date without crashing', async () => {
    renderWithProviders(<Albums />, { route: '/albums' });
    expect(await screen.findByText('A/B ? #1 & Ünï')).toBeInTheDocument();
  });

  it('pages through the URL', async () => {
    const { router } = renderWithRouter([{ path: '/albums', element: <Albums /> }], ['/albums']);
    fireEvent.click(await screen.findByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(router.state.location.search).toBe('?page=2'));
    await waitFor(() =>
      expect(workerApiClient.getAlbumsPage).toHaveBeenLastCalledWith({ limit: 48, offset: 48, sort: 'date' })
    );
  });

  it('sorts through the URL and resets to the first page', async () => {
    const { router } = renderWithRouter([{ path: '/albums', element: <Albums /> }], ['/albums?page=2']);
    fireEvent.click(await screen.findByRole('button', { name: 'Best rated' }));
    await waitFor(() => expect(router.state.location.search).toBe('?sort=rating'));
    await waitFor(() =>
      expect(workerApiClient.getAlbumsPage).toHaveBeenLastCalledWith({ limit: 48, offset: 0, sort: 'rating' })
    );
  });

  it('shows a named spinner while the albums load', () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockReturnValue(new Promise(() => {}));
    renderWithProviders(<Albums />, { route: '/albums' });
    expect(screen.getByRole('progressbar', { name: 'Loading albums' })).toBeInTheDocument();
  });

  it('shows an empty state for an empty library', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({ albums: [], total: 0 });
    renderWithProviders(<Albums />, { route: '/albums' });
    expect(await screen.findByText(/no albums yet/i)).toBeInTheDocument();
  });

  it('shows owner controls on owned albums and none on a shared-with-you album, in one list', async () => {
    vi.mocked(workerApiClient.getAlbumsPage).mockResolvedValue({
      albums: [
        album('Mine', { sharedWith: ['a@example.com'] }),
        album('Private', { sharedWith: [] }),
        album('Theirs', { role: 'viewer', ownerEmail: 'owner@example.com' }),
      ],
      total: 3,
    });
    renderWithProviders(<Albums />, { route: '/albums' });
    await screen.findByText('Mine');
    // Two owned albums get a Share button, the viewer album does not.
    expect(screen.getAllByRole('button', { name: 'Share' })).toHaveLength(2);
    expect(screen.getByText('Shared with 1')).toBeInTheDocument();
    expect(screen.getByLabelText('a@example.com')).toBeInTheDocument();
    expect(screen.getByText('Shared by owner@example.com')).toBeInTheDocument();
    expect(screen.getAllByText('Shared with you')).toHaveLength(1);
    const theirs = screen.getByText('Theirs').closest('a') as HTMLElement;
    expect(theirs.parentElement?.querySelector('button')).toBeNull();
  });
});
