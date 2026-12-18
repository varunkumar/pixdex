import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithRouter } from '../../test/renderWithProviders';
import Honeycomb from './Honeycomb';

vi.mock('./board', () => ({ board: () => ({ show: vi.fn(), dispose: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());

const photo = {
  id: 'a',
  album: 'Forest',
  source: 'local',
  thumbnailUrl: '/thumbnails/a',
  common: 'Tiger',
  scientific: 'Panthera tigris',
  rating: 9,
  confidence: 1,
};

it.each(['Tiger', 'Leopard'])('keeps the game inline and gives feedback without points for %s', async (choice) => {
  vi.stubGlobal(
    'Image',
    class {
      onload?: () => void;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
  );
  const game = [{ photo, choices: ['Tiger', 'Leopard'] }];
  renderWithRouter([{ path: '/wildlife', element: <Honeycomb game={game} close={vi.fn()} /> }], ['/wildlife']);
  const slider = await screen.findByRole('slider', { name: 'Reveal level' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/points|reveal more/i)).toBeNull();
  fireEvent.keyDown(slider, { key: 'End' });
  expect(screen.getByText('Clue 2 of 16')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Guess now' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByText(choice));
  expect(screen.getByText(choice === 'Tiger' ? 'Correct' : 'Your guess · Leopard')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Tiger' })).toBeInTheDocument();
  expect(screen.queryByText(/points/i)).toBeNull();
  fireEvent.keyDown(slider, { key: 'Home' });
  expect(screen.getByText('Clue 16 of 16')).toBeInTheDocument();
  expect(screen.queryByText('Guess now')).toBeNull();
});
