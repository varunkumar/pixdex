import { useQueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPromptApiStatus } from '../../services/aiSearch/promptApi';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { matchQueueFor } from '../../services/matchQueue';
import { renderWithProviders, renderWithRouter } from '../../test/renderWithProviders';
import Layout from '../Layout';

vi.mock('../../services/aiSearch/promptApi', () => ({ getPromptApiStatus: vi.fn() }));
vi.mock('../../services/api/WorkerApiClient', () => ({
  workerApiClient: { getMe: vi.fn(), matchPersonAll: vi.fn(), getAlbums: vi.fn().mockResolvedValue([]) },
}));

describe('Layout', () => {
  beforeEach(() => {
    vi.mocked(getPromptApiStatus).mockReset();
    vi.mocked(getPromptApiStatus).mockResolvedValue('unsupported');
    vi.mocked(workerApiClient.getMe).mockReset();
    vi.mocked(workerApiClient.getMe).mockResolvedValue({ email: 'u@example.com', admin: false });
  });

  it('shows the PixdeX brand linking home', () => {
    renderWithProviders(<Layout />);
    const brand = screen.getAllByRole('link', { name: 'PixdeX' })[0];
    expect(brand).toHaveAttribute('href', '/');
  });

  it('lists the pages in order, with Species before Journeys and Daily pick last', () => {
    renderWithProviders(<Layout />);
    const nav = document.querySelector('.mantine-AppShell-navbar')!;
    const labels = Array.from(nav.querySelectorAll('a')).map((a) => a.textContent?.trim());
    expect(labels.slice(0, 9)).toEqual([
      'Dashboard', 'Albums', 'Timeline', 'Map', 'Search', 'People', 'Species', 'Journeys', 'Daily pick',
    ]);
    expect(labels).not.toContain('Wildlife');
  });

  it('shows the PixdeX version in the account menu', async () => {
    renderWithProviders(<Layout />);
    fireEvent.click(await screen.findByRole('button', { name: 'Account menu for u@example.com' }));
    const pkg = await import('../../../package.json');
    expect(await screen.findByTestId('app-version')).toHaveTextContent(`PixdeX ${pkg.version}`);
  });

  it('starts with a skip link that moves focus to the main area without changing the address', () => {
    renderWithProviders(<Layout />);
    const skip = screen.getAllByRole('link')[0];
    expect(skip).toHaveAccessibleName('Skip to main content');
    // fireEvent returns false when the default (a hash navigation) was prevented.
    expect(fireEvent.click(skip)).toBe(false);
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('keeps the closed drawer out of reach of the keyboard and screen readers', () => {
    renderWithProviders(<Layout />);
    const drawer = document.querySelector('.mantine-AppShell-navbar')!;
    expect(drawer).toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle navigation' }));
    expect(drawer).not.toHaveAttribute('inert');
  });

  it('keeps the album box in the drawer closed until you ask for it, each time', () => {
    renderWithProviders(<Layout />);
    const drawer = within(document.querySelector<HTMLElement>('.mantine-AppShell-navbar')!);
    const burger = screen.getByRole('button', { name: 'Toggle navigation' });
    const box = () => drawer.queryByRole('textbox', { name: 'Album name' });
    fireEvent.click(burger);
    expect(box()).toBeNull();
    fireEvent.click(drawer.getByRole('button', { name: 'Go to album' }));
    expect(box()).not.toBeNull();
    fireEvent.click(burger);
    fireEvent.click(burger);
    expect(box()).toBeNull();
  });

  it('links to every section', () => {
    renderWithProviders(<Layout />);
    const hrefFor = (name: string) =>
      screen.getAllByRole('link', { name }).map((l) => l.getAttribute('href'));
    expect(hrefFor('Dashboard')).toContain('/');
    expect(hrefFor('Albums')).toContain('/albums');
    expect(hrefFor('Timeline')).toContain('/timeline');
    expect(hrefFor('Search')).toContain('/search');
    expect(hrefFor('People')).toContain('/people');
    expect(hrefFor('Daily pick')).toContain('/daily');
  });

  it('offers log out and a burger for narrow screens', () => {
    renderWithProviders(<Layout />);
    expect(screen.getAllByRole('link', { name: /log out/i })[0]).toHaveAttribute(
      'href',
      '/cdn-cgi/access/logout'
    );
    expect(screen.getByRole('button', { name: /toggle navigation/i })).toBeInTheDocument();
  });

  it('shows background matching progress on every page', async () => {
    vi.mocked(workerApiClient.matchPersonAll).mockReturnValue(new Promise(() => {}));
    const Start = () => {
      const client = useQueryClient();
      useEffect(() => matchQueueFor(client).enqueue('a'), [client]);
      return null;
    };
    renderWithProviders(
      <>
        <Layout />
        <Start />
      </>
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Looking for more matches');
  });

  it('has a colour scheme toggle', () => {
    renderWithProviders(<Layout />);
    expect(screen.getByRole('button', { name: /toggle colour scheme/i })).toBeInTheDocument();
  });

  it.each(['unsupported', 'available'] as const)('has no AI Search link when the Prompt API is %s', async (status) => {
    vi.mocked(getPromptApiStatus).mockResolvedValue(status);
    renderWithProviders(<Layout />);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('link', { name: 'AI Search' })).toBeNull();
    expect(screen.queryByText('AI Search')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Search' }).length).toBeGreaterThanOrEqual(1);
  });

  it('hides the Access link for a non-admin', async () => {
    renderWithProviders(<Layout />);
    await screen.findByRole('button', { name: /account menu/i });
    expect(screen.queryByRole('link', { name: 'Access' })).toBeNull();
  });

  it('shows the Access link in the header and the drawer for an admin', async () => {
    vi.mocked(workerApiClient.getMe).mockResolvedValue({ email: 'a@example.com', admin: true });
    renderWithProviders(<Layout />);
    const links = await screen.findAllByRole('link', { name: 'Access' });
    expect(links).toHaveLength(2);
    for (const l of links) expect(l).toHaveAttribute('href', '/admin/access');
  });

  const withPlatform = (platform: string) => vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  const openAt = (url: string) =>
    renderWithRouter(
      [
        {
          element: <Layout />,
          children: [
            { path: '/', element: <p>home</p> },
            { path: '/search', element: <input aria-label="Search" data-search-box /> },
          ],
        },
      ],
      [url]
    );

  it.each([
    ['MacIntel', { metaKey: true }],
    ['Win32', { ctrlKey: true }],
  ])('opens Search with the box in focus from the shortcut on %s', async (platform, keys) => {
    withPlatform(platform);
    const { router } = openAt('/');
    expect(fireEvent.keyDown(window, { key: 'k', ...keys })).toBe(false);
    await waitFor(() => expect(router.state.location.pathname).toBe('/search'));
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
  });

  it('only focuses the box when Search is already open', () => {
    withPlatform('MacIntel');
    const { router } = openAt('/search?q=lion&page=2');
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(router.state.location.search).toBe('?q=lion&page=2');
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
  });

  it('leaves Ctrl+K alone on a Mac', () => {
    withPlatform('MacIntel');
    const { router } = openAt('/');
    expect(fireEvent.keyDown(window, { key: 'k', ctrlKey: true })).toBe(true);
    expect(router.state.location.pathname).toBe('/');
  });
});
