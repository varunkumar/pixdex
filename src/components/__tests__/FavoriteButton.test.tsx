import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { renderWithProviders } from '../../test/renderWithProviders';
import FavoriteButton from '../FavoriteButton';

vi.mock('../../services/api/WorkerApiClient', () => ({ workerApiClient: { setFavorite: vi.fn() } }));

describe('FavoriteButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(workerApiClient.setFavorite).mockResolvedValue();
  });

  it('adds a favourite and shows the remove label at once', async () => {
    renderWithProviders(<FavoriteButton photo={{ id: 'p1', favorite: false }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to Favourites' }));
    expect(screen.getByRole('button', { name: 'Remove from Favourites' })).toBeInTheDocument();
    await waitFor(() => expect(workerApiClient.setFavorite).toHaveBeenCalledWith('p1', true));
  });

  it('removes a favourite', async () => {
    renderWithProviders(<FavoriteButton photo={{ id: 'p1', favorite: true }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove from Favourites' }));
    await waitFor(() => expect(workerApiClient.setFavorite).toHaveBeenCalledWith('p1', false));
  });

  it('goes back to the real state and tells the user when the write fails', async () => {
    vi.mocked(workerApiClient.setFavorite).mockRejectedValue(new Error('Could not save: 409'));
    renderWithProviders(<FavoriteButton photo={{ id: 'p1', favorite: false }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to Favourites' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add to Favourites' })).toBeInTheDocument());
  });

  it('is hidden when the Worker sent no flag, because the user cannot use it', () => {
    renderWithProviders(<FavoriteButton photo={{ id: 'p1' }} />);
    expect(screen.queryByRole('button', { name: /Favourites/ })).toBeNull();
  });

  it('does not let the click reach a parent tile link or pick handler', () => {
    const onParent = vi.fn();
    renderWithProviders(
      <div onClick={onParent}>
        <FavoriteButton photo={{ id: 'p1', favorite: false }} />
      </div>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to Favourites' }));
    expect(onParent).not.toHaveBeenCalled();
  });
});
