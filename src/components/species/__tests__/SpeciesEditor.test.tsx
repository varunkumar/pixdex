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

  it('hides the edit controls from a viewer', () => {
    show(photo({ canEdit: false }));
    expect(screen.queryByRole('button', { name: 'Add species' })).toBeNull();
  });

  it('saves a picked suggestion for this photo only', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Add species' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search species' }), { target: { value: 'tig' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Tiger (Panthera tigris)' }));
    await waitFor(() => expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['ph1'], [tiger]));
  });

  it('needs both names for another species', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Add species' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use other name' }));
    const save = screen.getByRole('button', { name: 'Save species' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Common name' }), { target: { value: 'Okapi' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Scientific name' }), { target: { value: 'Okapia johnstoni' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['ph1'], [{ common: 'Okapi', scientific: 'Okapia johnstoni' }]),
    );
  });

  const lion = { common: 'Lion', scientific: 'Panthera leo' };
  const two = () => photo({ species: [{ ...lion, score: 0.95 }, { ...tiger, score: 1 }] });

  it('removes one species and keeps the others', async () => {
    show(two());
    fireEvent.click(screen.getByRole('button', { name: 'Remove Lion' }));
    await waitFor(() => expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['ph1'], [tiger]));
  });

  it('adds a species to the ones on the photo', async () => {
    show(photo({ species: [{ ...lion, score: 0.95 }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Add species' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search species' }), { target: { value: 'tig' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Tiger (Panthera tigris)' }));
    await waitFor(() => expect(workerApiClient.setPhotoSpecies).toHaveBeenCalledWith(['ph1'], [lion, tiger]));
  });

  it('marks the remove button so that it shows on hover only', () => {
    show(two());
    const button = screen.getByRole('button', { name: 'Remove Lion' });
    expect(button).toHaveClass('pdx-chip-remove');
    expect(button.closest('.pdx-chip')).not.toBeNull();
  });

  it('shows the chips without a remove button to a viewer', () => {
    show({ ...two(), canEdit: false });
    expect(screen.getByText('Lion')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Lion' })).toBeNull();
  });

  it('offers "Reset to model" only for an edited photo, and calls reset', async () => {
    const { unmount } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Add species' }));
    expect(screen.queryByRole('button', { name: 'Reset to model' })).toBeNull();
    unmount();
    show(photo({ overrides: { shortCaption: null, subjects: null, tags: null, species: [{ ...tiger, score: 1 }] } }));
    expect(screen.getByText('edited')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add species' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to model' }));
    await waitFor(() => expect(workerApiClient.resetPhotoSpecies).toHaveBeenCalledWith(['ph1']));
  });

  it('shows the error when saving fails', async () => {
    vi.mocked(workerApiClient.setPhotoSpecies).mockRejectedValue(new Error('Could not save: 403'));
    show(two());
    fireEvent.click(screen.getByRole('button', { name: 'Remove Lion' }));
    expect(await screen.findByText('You can only change species in albums you own')).toBeInTheDocument();
  });
});
