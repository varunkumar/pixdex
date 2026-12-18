import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { renderWithRouter } from '../../../test/renderWithProviders';
import type { HoneycombRound } from '../../../types/api';
import HoneycombPage from '../HoneycombPage';

vi.mock('../board', () => ({ board: () => ({ show: vi.fn(), dispose: vi.fn() }) }));
vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: {
    honeycombRounds: vi.fn(),
    thumbnailUrl: vi.fn((f: { thumbnailUrl: string }) => `/api${f.thumbnailUrl}`),
  },
}));
vi.mock('../../../services/originals', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/originals')>()),
  getOriginalUrl: vi.fn(() => null),
}));

const round = (answer: string, choices: string[], id = 'a'): HoneycombRound => ({
  photo: { id, album: 'Forest', source: 'local', thumbnailUrl: `/thumbnails/${id}`, rating: 9 },
  answer,
  choices,
});
const species = [round('Tiger', ['Tiger', 'Leopard', 'Lion', 'Bear'])];
const albums = [round('Forest', ['Forest', 'Coast', 'Desert', 'City'])];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(workerApiClient.thumbnailUrl).mockImplementation((f) => `/api${f.thumbnailUrl}`);
  vi.stubGlobal(
    'Image',
    class {
      onload?: () => void;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = (route: string) =>
  renderWithRouter(
    [
      { path: '/species', element: <div>species list</div> },
      { path: '/species/honeycomb', element: <HoneycombPage /> },
      { path: '/species/:name', element: <div>species detail</div> },
      { path: '/species/:name/honeycomb', element: <HoneycombPage /> },
    ],
    [route],
  );

async function guessNow() {
  fireEvent.click(await screen.findByRole('button', { name: 'Guess now' }));
  return within(screen.getByRole('dialog'));
}

it('starts the random game at once, with no setup screen, and asks for random rounds', async () => {
  vi.mocked(workerApiClient.honeycombRounds).mockResolvedValue(species);
  show('/species/honeycomb');
  expect(await screen.findByText('Which animal is it?')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /choose|start|setup/i })).toBeNull();
  expect(workerApiClient.honeycombRounds).toHaveBeenCalledWith(undefined);
});

it('shows four species names to choose from', async () => {
  vi.mocked(workerApiClient.honeycombRounds).mockResolvedValue(species);
  show('/species/honeycomb');
  const dialog = await guessNow();
  for (const name of ['Tiger', 'Leopard', 'Lion', 'Bear']) expect(dialog.getByRole('button', { name })).toBeInTheDocument();
});

it('asks which album and shows four album names on a species page', async () => {
  vi.mocked(workerApiClient.honeycombRounds).mockResolvedValue(albums);
  show('/species/Panthera%20tigris/honeycomb');
  expect(await screen.findByText('Which album is it?')).toBeInTheDocument();
  expect(workerApiClient.honeycombRounds).toHaveBeenCalledWith('Panthera tigris');
  const dialog = await guessNow();
  for (const name of ['Forest', 'Coast', 'Desert', 'City']) expect(dialog.getByRole('button', { name })).toBeInTheDocument();
});

it('says there are not enough photos, with a way back', async () => {
  vi.mocked(workerApiClient.honeycombRounds).mockResolvedValue([]);
  show('/species/honeycomb');
  expect(await screen.findByText('Not enough photos to play yet.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /All species/ })).toHaveAttribute('href', '/species');
});

it('ends with Play again, which loads new rounds, and Back to Species', async () => {
  vi.mocked(workerApiClient.honeycombRounds).mockResolvedValue(species);
  const { router } = show('/species/honeycomb');
  const dialog = await guessNow();
  fireEvent.click(dialog.getByRole('button', { name: 'Tiger' }));
  expect(await screen.findByText('Correct')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(await screen.findByRole('heading', { name: 'Round over' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
  await waitFor(() => expect(workerApiClient.honeycombRounds).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('Which animal is it?')).toBeInTheDocument();
  const dialog2 = await guessNow();
  fireEvent.click(dialog2.getByRole('button', { name: 'Leopard' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Finish' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Back to Species' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/species'));
});

it('goes back to the species page after an album game', async () => {
  vi.mocked(workerApiClient.honeycombRounds).mockResolvedValue(albums);
  const { router } = show('/species/Panthera%20tigris/honeycomb');
  const dialog = await guessNow();
  fireEvent.click(dialog.getByRole('button', { name: 'Coast' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Finish' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Back to species page' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/species/Panthera%20tigris'));
});
