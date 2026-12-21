import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { loadHero } from '../../../services/heroImage';
import { renderWithProviders } from '../../../test/renderWithProviders';
import SpeciesCoverEditor from '../SpeciesCoverEditor';

vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    setSpeciesCoverFraming: vi.fn(),
    thumbnailUrl: vi.fn((f: { thumbnailUrl: string }) => `/api${f.thumbnailUrl}`),
  },
}));
vi.mock('../../../services/heroImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/heroImage')>()),
  loadHero: vi.fn(),
}));

const IMAGE = new Blob(['x'], { type: 'image/jpeg' });
const cover = { photoId: 'p1', thumbnailUrl: '/thumbnails/h1', framing: { x: 20, y: 70, zoom: 1.5 } };
const SCIENTIFIC = 'Panthera tigris';

const show = (onDone = vi.fn(), over = {}) => {
  renderWithProviders(<SpeciesCoverEditor scientific={SCIENTIFIC} cover={{ ...cover, ...over }} label="Tiger" onDone={onDone} />);
  return onDone;
};
const picture = () => screen.getByRole('img', { name: 'Cover photo of Tiger' });
/** The picture reports its size and loads (jsdom does neither). */
function load(img: HTMLElement) {
  Object.defineProperties(img, { naturalWidth: { configurable: true, value: 3000 }, naturalHeight: { configurable: true, value: 2000 } });
  fireEvent.load(img);
}

beforeEach(() => {
  vi.mocked(loadHero).mockReset().mockResolvedValue(IMAGE);
  vi.mocked(workerApiClient.setSpeciesCoverFraming).mockReset().mockResolvedValue();
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:original');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

describe('SpeciesCoverEditor', () => {
  it('asks for the original under a species key and shows it with the saved framing', async () => {
    show();
    await waitFor(() => expect(picture()).toHaveAttribute('src', 'blob:original'));
    expect(loadHero).toHaveBeenCalledWith(`species:${SCIENTIFIC}`, 'h1', 'p1');
    expect(picture().style.objectPosition).toBe('20% 70%');
    expect(picture().style.transform).toBe('scale(1.5)');
  });

  it('saves the photo and the framing, then is done', async () => {
    const onDone = show();
    await waitFor(() => expect(picture()).toHaveAttribute('src', 'blob:original'));
    load(picture());
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(workerApiClient.setSpeciesCoverFraming).toHaveBeenCalledWith(SCIENTIFIC, 'p1', { x: 50, y: 50, zoom: 1 });
  });

  it('does not save on Cancel', async () => {
    const onDone = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(onDone).toHaveBeenCalled();
    expect(workerApiClient.setSpeciesCoverFraming).not.toHaveBeenCalled();
  });

  it('stays open and shows the error when the save fails', async () => {
    vi.mocked(workerApiClient.setSpeciesCoverFraming).mockRejectedValue(new Error('Could not save'));
    const onDone = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('works on the thumbnail when the original is not available', async () => {
    vi.mocked(loadHero).mockResolvedValue(null);
    const onDone = show();
    await waitFor(() => expect(loadHero).toHaveBeenCalled());
    expect(picture()).toHaveAttribute('src', '/api/thumbnails/h1');
    load(picture());
    expect(screen.getByRole('application')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(workerApiClient.setSpeciesCoverFraming).toHaveBeenCalledWith(SCIENTIFIC, 'p1', { x: 20, y: 70, zoom: 1.5 });
  });
});
