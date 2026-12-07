import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { recordAlbum } from '../../services/recentAlbums';
import { renderWithRouter } from '../../test/renderWithProviders';
import { AlbumJumpButton } from '../AlbumJump';

vi.mock('../../services/api/WorkerApiClient', () => ({
  workerApiClient: { getMe: vi.fn(), getAlbums: vi.fn() },
}));

const open = () => {
  const utils = renderWithRouter(
    [
      { path: '/', element: <AlbumJumpButton /> },
      { path: '/albums/:name', element: <p>album page</p> },
    ],
    ['/']
  );
  fireEvent.click(screen.getByRole('button', { name: 'Go to album' }));
  return utils;
};
const box = () => screen.findByRole('textbox', { name: 'Album name' });
const names = () => screen.queryAllByRole('option').map((o) => o.textContent);

describe('Go to album', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(workerApiClient.getMe).mockResolvedValue({ email: 'u@example.com', admin: false });
    vi.mocked(workerApiClient.getAlbums).mockReset().mockResolvedValue(['A/B #1', 'Diwali', 'Kabini', 'Old Kabini', 'Ünrelated']);
  });

  it('asks for the names only when it opens', () => {
    renderWithRouter([{ path: '/', element: <AlbumJumpButton /> }], ['/']);
    expect(workerApiClient.getAlbums).not.toHaveBeenCalled();
  });

  it('lists recent albums first, without a name that is not visible', async () => {
    recordAlbum('u@example.com', 'Gone');
    recordAlbum('u@example.com', 'Kabini');
    open();
    await waitFor(() => expect(names()).toEqual(['Kabini', 'A/B #1', 'Diwali', 'Old Kabini', 'Ünrelated']));
    expect(screen.getByText('Recent')).toBeInTheDocument();
  });

  it('filters from the first character, names that start with it first', async () => {
    open();
    await screen.findByRole('option', { name: 'Diwali' });
    fireEvent.change(await box(), { target: { value: 'k' } });
    expect(names()).toEqual(['Kabini', 'Old Kabini']);
    fireEvent.change(await box(), { target: { value: 'unrel' } });
    expect(names()).toEqual(['Ünrelated']);
  });

  it('opens the first match with Enter', async () => {
    const { router } = open();
    await screen.findByRole('option', { name: 'Diwali' });
    fireEvent.change(await box(), { target: { value: 'a/b' } });
    fireEvent.keyDown(await box(), { key: 'Enter', code: 'Enter' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/albums/A%2FB%20%231'));
  });

  it('selects another album with the arrow keys', async () => {
    const { router } = open();
    await screen.findByRole('option', { name: 'Diwali' });
    fireEvent.change(await box(), { target: { value: 'kab' } });
    fireEvent.keyDown(await box(), { key: 'ArrowDown', code: 'ArrowDown' });
    fireEvent.keyDown(await box(), { key: 'Enter', code: 'Enter' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/albums/Old%20Kabini'));
  });

  it('closes with Escape', async () => {
    open();
    fireEvent.keyDown(await box(), { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Album name' })).toBeNull());
  });

  it('says when no album matches', async () => {
    open();
    await screen.findByRole('option', { name: 'Diwali' });
    fireEvent.change(await box(), { target: { value: 'zzz' } });
    expect(screen.getByText('No album matches')).toBeInTheDocument();
  });

  it('says when the names do not load', async () => {
    vi.mocked(workerApiClient.getAlbums).mockRejectedValue(new Error('no'));
    open();
    expect(await screen.findByText('Could not load albums')).toBeInTheDocument();
  });
});
