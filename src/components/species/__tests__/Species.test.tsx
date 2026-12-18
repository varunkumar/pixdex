import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { renderWithRouter } from '../../../test/renderWithProviders';
import type { SpeciesSummary } from '../../../types/api';
import Species from '../Species';

vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    listSpecies: vi.fn(),
    thumbnailUrl: vi.fn((p: { thumbnailUrl: string }) => `/api${p.thumbnailUrl}`),
  },
}));

const card = (n: number, over: Partial<SpeciesSummary> = {}): SpeciesSummary => ({
  scientific: `Genus sp${n}`,
  common: `Animal ${n}`,
  photoCount: n,
  albumCount: 1,
  cover: { photoId: `p${n}`, thumbnailUrl: `/thumbnails/p${n}` },
  ...over,
});

const show = (route = '/species') =>
  renderWithRouter(
    [
      { path: '/species', element: <Species /> },
      { path: '/species/honeycomb', element: <div>honeycomb page</div> },
      { path: '/species/:name', element: <div>detail page</div> },
    ],
    [route],
  );

describe('Species', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(workerApiClient.thumbnailUrl).mockImplementation((p) => `/api${p.thumbnailUrl}`);
    vi.mocked(workerApiClient.listSpecies).mockResolvedValue({ species: [card(1), card(2)], total: 2 });
    Object.defineProperty(window, 'WebGLRenderingContext', { value: function () {}, configurable: true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({}) as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows a card for each species, linked by the encoded scientific name', async () => {
    vi.mocked(workerApiClient.listSpecies).mockResolvedValue({ species: [card(1, { scientific: 'Axis axis/x' })], total: 1 });
    show();
    const link = await screen.findByRole('link', { name: /Animal 1/ });
    expect(link).toHaveAttribute('href', '/species/Axis%20axis%2Fx');
    expect(screen.getByRole('heading', { level: 1, name: 'Species' })).toBeInTheDocument();
  });

  it('asks for the first page with the default sort', async () => {
    show();
    await screen.findByText('Animal 1');
    expect(workerApiClient.listSpecies).toHaveBeenCalledWith({ sort: 'name', q: '', limit: 24, offset: 0 });
  });

  it('puts the search text in the address', async () => {
    const { router } = show();
    await screen.findByText('Animal 1');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search species' }), { target: { value: 'kite' } });
    await waitFor(() => expect(router.state.location.search).toBe('?q=kite'));
    await waitFor(() => expect(workerApiClient.listSpecies).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'kite' })));
  });

  it('changes the sort in the address and goes back to page 1', async () => {
    const { router } = show('/species?page=2');
    await screen.findByText('Animal 1');
    fireEvent.click(screen.getAllByRole('button', { name: 'Most photos' })[0]);
    await waitFor(() => expect(router.state.location.search).toBe('?sort=count'));
  });

  it('asks for the second page with an offset', async () => {
    vi.mocked(workerApiClient.listSpecies).mockResolvedValue({ species: [card(1)], total: 60 });
    show('/species?page=2&size=24');
    await waitFor(() => expect(workerApiClient.listSpecies).toHaveBeenCalledWith(expect.objectContaining({ offset: 24, limit: 24 })));
  });

  it('shows an empty state', async () => {
    vi.mocked(workerApiClient.listSpecies).mockResolvedValue({ species: [], total: 0 });
    show();
    expect(await screen.findByText(/No species yet/)).toBeInTheDocument();
  });

  it('shows a Honeycomb button that opens the game', async () => {
    const { router } = show();
    fireEvent.click(await screen.findByRole('link', { name: 'Play Honeycomb' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/species/honeycomb'));
  });

  it('hides the Honeycomb button without WebGL', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    show();
    await screen.findByText('Animal 1');
    expect(screen.queryByRole('link', { name: 'Play Honeycomb' })).toBeNull();
  });

  it('has no album filter and no pick dialog', async () => {
    show();
    await screen.findByText('Animal 1');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText(/album/i)).toBeNull();
  });

  it('shows an error with a retry', async () => {
    vi.mocked(workerApiClient.listSpecies).mockRejectedValueOnce(new Error('boom'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Animal 1')).toBeInTheDocument();
  });
});
