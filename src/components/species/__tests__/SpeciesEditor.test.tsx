import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { makePhoto } from '../../../test/fixtures';
import { renderWithProviders } from '../../../test/renderWithProviders';
import SpeciesEditor from '../SpeciesEditor';

vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    suggestSpecies: vi.fn(),
    setPhotoSpecies: vi.fn(),
    resetPhotoSpecies: vi.fn(),
  },
}));

const tiger = { common: 'Tiger', scientific: 'Panthera tigris' };
const photo = (over = {}) => makePhoto({ id: 'ph1', canEdit: true, ...over });
const show = (p = photo()) => renderWithProviders(<SpeciesEditor photo={p} />);

describe('SpeciesEditor', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(workerApiClient.suggestSpecies).mockResolvedValue([tiger]);
    vi.mocked(workerApiClient.setPhotoSpecies).mockResolvedValue(1);
    vi.mocked(workerApiClient.resetPhotoSpecies).mockResolvedValue(1);
  });

  it('hides the edit button from a viewer', () => {
    show(photo({ canEdit: false }));
    expect(screen.queryByRole('button', { name: 'Edit species' })).toBeNull();
  });

  it('saves a picked suggestion for this photo only', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit species' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search species' }), { target: { value: 'tig' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Tiger (Panthera tigris)' }));
    await waitFor(() => expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['ph1'], tiger));
  });

  it('needs both names for another species', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit species' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use other name' }));
    const save = screen.getByRole('button', { name: 'Save species' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Common name' }), { target: { value: 'Okapi' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Scientific name' }), { target: { value: 'Okapia johnstoni' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['ph1'], { common: 'Okapi', scientific: 'Okapia johnstoni' }),
    );
  });

  it('marks the photo as not an animal after a confirm', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit species' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not an animal' }));
    expect(workerApiClient.setPhotoSpecies).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['ph1'], null));
  });

  it('offers "Reset to model" only for an edited photo, and calls reset', async () => {
    const { unmount } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit species' }));
    expect(screen.queryByRole('button', { name: 'Reset to model' })).toBeNull();
    unmount();
    show(photo({ overrides: { shortCaption: null, subjects: null, tags: null, species: [{ ...tiger, score: 1 }] } }));
    expect(screen.getByText('edited')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit species' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to model' }));
    await waitFor(() => expect(workerApiClient.resetPhotoSpecies).toHaveBeenCalledWith(['ph1']));
  });

  it('shows the error and stays open when saving fails', async () => {
    vi.mocked(workerApiClient.setPhotoSpecies).mockRejectedValue(new Error('Could not save: 403'));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit species' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not an animal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('You can only change species in albums you own')).toBeInTheDocument();
  });
});
