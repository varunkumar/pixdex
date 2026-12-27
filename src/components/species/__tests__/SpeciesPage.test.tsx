import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { makePhoto } from '../../../test/fixtures';
import { renderWithRouter } from '../../../test/renderWithProviders';
import type { SpeciesDetail } from '../../../types/api';
import SpeciesPage from '../SpeciesPage';

vi.mock('../../../services/heroImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/heroImage')>()),
  loadHero: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    getSpecies: vi.fn(),
    searchPage: vi.fn(),
    setSpeciesCover: vi.fn(),
    setSpeciesCoverFraming: vi.fn(),
    setPhotoSpecies: vi.fn(),
    removeSpecies: vi.fn(),
    suggestSpecies: vi.fn(),
    thumbnailUrl: vi.fn((f: { thumbnailUrl: string }) => `/api${f.thumbnailUrl}`),
  },
}));

const detail = (over: Partial<SpeciesDetail> = {}): SpeciesDetail => ({
  scientific: 'Panthera pardus',
  common: 'Leopard',
  photoCount: 2,
  albumCount: 2,
  cover: { photoId: 'p1', thumbnailUrl: '/thumbnails/p1' },
  canEdit: true,
  ...over,
});

const show = (route = '/species/Panthera%20pardus') =>
  renderWithRouter(
    [
      { path: '/species', element: <div>species list</div> },
      { path: '/species/:name', element: <SpeciesPage /> },
    ],
    [route],
  );

describe('SpeciesPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(workerApiClient.thumbnailUrl).mockImplementation((f) => `/api${f.thumbnailUrl}`);
    vi.mocked(workerApiClient.getSpecies).mockResolvedValue(detail());
    vi.mocked(workerApiClient.searchPage).mockResolvedValue({
      results: [makePhoto({ id: 'p1', shortCaption: 'First' }), makePhoto({ id: 'p2', shortCaption: 'Second' })],
      total: 2,
    });
    vi.mocked(workerApiClient.setSpeciesCover).mockResolvedValue();
    vi.mocked(workerApiClient.setPhotoSpecies).mockResolvedValue(2);
    Object.defineProperty(window, 'WebGLRenderingContext', { value: function () {}, configurable: true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({}) as never);
  });

  it('shows the names and the counts, and asks for the photos of the scientific name', async () => {
    show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Leopard' })).toBeInTheDocument();
    expect(screen.getByText(/Panthera pardus/)).toBeInTheDocument();
    expect(screen.getByText(/2 photos/)).toBeInTheDocument();
    await waitFor(() =>
      expect(workerApiClient.searchPage).toHaveBeenCalledWith({ species: 'Panthera pardus', sort: 'date', limit: 48, offset: 0 }),
    );
  });

  it('opens the cover editor from Reposition, for any viewer, and closes it on Cancel', async () => {
    vi.mocked(workerApiClient.getSpecies).mockResolvedValue(detail({ canEdit: false }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Reposition' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Reposition' })).toBeInTheDocument();
  });

  it('has a back link to the species list', async () => {
    show();
    expect(await screen.findByRole('link', { name: /All species/ })).toHaveAttribute('href', '/species');
  });

  it('changes the sort in the address', async () => {
    const { router } = show();
    await screen.findByRole('heading', { level: 1, name: 'Leopard' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Best rated' })[0]);
    await waitFor(() => expect(router.state.location.search).toBe('?sort=rating'));
  });

  it('shows the Cover badge on the cover photo and sets another as cover', async () => {
    show();
    expect(await screen.findByText('Cover')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Set as cover: Second' }));
    await waitFor(() => expect(workerApiClient.setSpeciesCover).toHaveBeenCalledWith('Panthera pardus', 'p2'));
  });

  it('lets a viewer set a cover but gives no way to select photos', async () => {
    vi.mocked(workerApiClient.getSpecies).mockResolvedValue(detail({ canEdit: false }));
    show();
    expect(await screen.findByRole('button', { name: 'Set as cover: Second' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select photos' })).toBeNull();
  });

  it('removes this species from the selected photos after a confirm', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Select photos' }));
    fireEvent.click(screen.getByRole('button', { name: 'First' }));
    fireEvent.click(screen.getByRole('button', { name: 'Second' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove from photos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['p1', 'p2'], null, 'Panthera pardus'));
  });

  it('selects every photo of the page at once', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Select photos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });

  it('removes the species from all photos after a confirm and goes back to the list', async () => {
    vi.mocked(workerApiClient.removeSpecies).mockResolvedValue(2);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove species' }));
    expect(screen.getByText('Remove this species from all 2 photos?')).toBeInTheDocument();
    expect(workerApiClient.removeSpecies).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(workerApiClient.removeSpecies).toHaveBeenCalledWith('Panthera pardus'));
    expect(await screen.findByText('species list')).toBeInTheDocument();
  });

  it('gives a viewer no way to remove the species', async () => {
    vi.mocked(workerApiClient.getSpecies).mockResolvedValue(detail({ canEdit: false }));
    show();
    await screen.findByRole('heading', { name: 'Leopard' });
    expect(screen.queryByRole('button', { name: 'Remove species' })).toBeNull();
  });

  it('changes the species of the selected photos', async () => {
    vi.mocked(workerApiClient.suggestSpecies).mockResolvedValue([{ common: 'Tiger', scientific: 'Panthera tigris' }]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Select photos' }));
    fireEvent.click(screen.getByRole('button', { name: 'First' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change species' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search species' }), { target: { value: 'tig' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Tiger (Panthera tigris)' }));
    await waitFor(() =>
      expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['p1'], { common: 'Tiger', scientific: 'Panthera tigris' }, 'Panthera pardus'),
    );
  });

  it('links to the album game when WebGL works and the photos span two albums', async () => {
    show();
    const link = await screen.findByRole('link', { name: 'Play Honeycomb' });
    expect(link).toHaveAttribute('href', '/species/Panthera%20pardus/honeycomb');
  });

  it('hides the game for one album', async () => {
    vi.mocked(workerApiClient.getSpecies).mockResolvedValue(detail({ albumCount: 1 }));
    show();
    await screen.findByRole('heading', { level: 1, name: 'Leopard' });
    expect(screen.queryByRole('link', { name: 'Play Honeycomb' })).toBeNull();
  });

  it('says the species was not found, with a way back', async () => {
    vi.mocked(workerApiClient.getSpecies).mockRejectedValue(Object.assign(new Error('x'), { status: 404 }));
    show();
    const msg = await screen.findByText('This species was not found.');
    expect(msg).toBeInTheDocument();
    expect(within(document.body).getByRole('link', { name: /All species/ })).toBeInTheDocument();
  });

  it('decodes a name with a slash and a non-ASCII letter', async () => {
    vi.mocked(workerApiClient.getSpecies).mockResolvedValue(detail({ scientific: 'Axis a/b ñ' }));
    show('/species/Axis%20a%2Fb%20%C3%B1');
    await waitFor(() => expect(workerApiClient.getSpecies).toHaveBeenCalledWith('Axis a/b ñ'));
  });
});
