import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blankJourney } from '../../../journey/stops';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { renderWithRouter } from '../../../test/renderWithProviders';
import SlideshowMenu from '../SlideshowMenu';

vi.mock('../../../mosaic/support', () => ({ hasWebGpu: () => false }));

const show = (photoCount: number, album = 'Central Park', hasGps = false) =>
  renderWithRouter(
    [
      { path: '/albums/:name', element: <SlideshowMenu album={album} photoCount={photoCount} hasGps={hasGps} onCreate={() => {}} /> },
      { path: '/map', element: <p>map page</p> },
      { path: '/journeys/:id', element: <p>editor</p> },
    ],
    ['/albums/Central%20Park']
  );

describe('SlideshowMenu', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('"Journey video" posts a journey with the album and opens it', async () => {
    const create = vi.spyOn(workerApiClient, 'createJourney').mockResolvedValue('j5');
    const { router } = show(4);
    fireEvent.click(screen.getByRole('button', { name: 'Slideshow' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Journey video' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/journeys/j5'));
    expect(create).toHaveBeenCalledWith(blankJourney(['Central Park']));
  });

  it('hides "Journey video" on Favourites (the Worker refuses it)', async () => {
    show(4, '@favourites');
    fireEvent.click(screen.getByRole('button', { name: 'Slideshow' }));
    await screen.findByRole('menuitem', { name: 'Play all photos' });
    expect(screen.queryByRole('menuitem', { name: 'Journey video' })).toBeNull();
  });

  it('is hidden for an empty album', () => {
    show(0);
    expect(screen.queryByRole('button', { name: 'Slideshow' })).toBeNull();
  });

  it('hides Map without hasGps', async () => {
    show(4);
    fireEvent.click(screen.getByRole('button', { name: 'Slideshow' }));
    await screen.findByRole('menuitem', { name: 'Play all photos' });
    expect(screen.queryByRole('menuitem', { name: 'Map' })).toBeNull();
  });

  it('"Map" goes to /map with the album', async () => {
    const { router } = show(4, 'Central Park & Zoo', true);
    fireEvent.click(screen.getByRole('button', { name: 'Slideshow' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Map' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/map'));
    expect(new URLSearchParams(router.state.location.search).get('album')).toBe('Central Park & Zoo');
  });
});
