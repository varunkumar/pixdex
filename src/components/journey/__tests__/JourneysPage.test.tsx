import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blankJourney } from '../../../journey/stops';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { renderWithRouter } from '../../../test/renderWithProviders';
import JourneysPage from '../JourneysPage';

const JOURNEYS = [
  { id: 'j1', title: 'New York trip', albums: ['Central Park', 'Times Square'], updatedAt: Date.parse('2026-12-01T10:00:00Z') },
  { id: 'j2', title: 'Dam', albums: ['Conowingo Dam'], updatedAt: Date.parse('2026-11-01T10:00:00Z') },
];

function show() {
  return renderWithRouter(
    [
      { path: '/journeys', element: <JourneysPage /> },
      { path: '/journeys/:id', element: <p>editor</p> },
    ],
    ['/journeys']
  );
}

describe('JourneysPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(workerApiClient, 'listJourneys').mockResolvedValue(JOURNEYS);
    vi.spyOn(workerApiClient, 'getAlbums').mockResolvedValue(['Central Park', 'Times Square', 'Conowingo Dam']);
  });

  it('lists journeys with links to each', async () => {
    show();
    const link = await screen.findByRole('link', { name: 'New York trip' });
    expect(link.getAttribute('href')).toBe('/journeys/j1');
    expect(screen.getByText('Central Park, Times Square')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Dam' })).toBeTruthy();
  });

  it('shows a hint when there are no journeys', async () => {
    vi.mocked(workerApiClient.listJourneys).mockResolvedValue([]);
    show();
    expect(await screen.findByText(/No journeys yet/)).toBeTruthy();
  });

  it('"New journey" posts the picked album and navigates', async () => {
    const create = vi.spyOn(workerApiClient, 'createJourney').mockResolvedValue('j9');
    const { router } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'New journey' }));
    fireEvent.click(await screen.findByPlaceholderText('Pick an album'));
    fireEvent.click(await screen.findByRole('option', { name: 'Conowingo Dam' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/journeys/j9'));
    expect(create).toHaveBeenCalledWith(blankJourney(['Conowingo Dam']));
  });

  it('delete asks first', async () => {
    const del = vi.spyOn(workerApiClient, 'deleteJourney').mockResolvedValue();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete New York trip' }));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('j1'));
  });
});
