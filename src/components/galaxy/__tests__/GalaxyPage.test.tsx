import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { leaveAndGoBack, renderWithRouter } from '../../../test/renderWithProviders';
import type { GalaxyData, PersonSummary } from '../../../types/api';
import GalaxyPage from '../GalaxyPage';
import type GalaxyStage from '../GalaxyStage';

const support = vi.hoisted(() => ({ hasWebGpu: vi.fn(), videoChoice: vi.fn() }));
vi.mock('../../../mosaic/support', () => support);
type StageProps = Parameters<typeof GalaxyStage>[0];
const stage = vi.hoisted(() => ({ props: null as unknown, mounts: 0 }));
vi.mock('../GalaxyStage', async () => {
  const { useEffect } = await import('react');
  function FakeStage(props: StageProps) {
    stage.props = props;
    useEffect(() => void stage.mounts++, []);
    return <div data-testid="galaxy" />;
  }
  return { default: FakeStage };
});

const props = () => stage.props as StageProps;
const person = (id: string, name: string | null, photoCount: number): PersonSummary => ({
  id, name, photoCount, faceCount: photoCount, canEdit: true, cover: null,
});
const PEOPLE = [person('a', 'Asha', 40), person('b', 'Bina', 12), person('c', null, 9), person('d', 'Dev', 7)];
const DATA: GalaxyData = {
  people: [...PEOPLE.map((p) => ({ id: p.id, photos: p.photoCount, years: [[2019, 2], [2021, p.photoCount - 2]] as [number, number][] })), { id: 'gone', photos: 9, years: [] }],
  links: [
    { a: 'a', b: 'b', photos: 8, years: [[2019, 2], [2021, 6]] },
    { a: 'a', b: 'c', photos: 3, years: [[2021, 3]] },
    { a: 'a', b: 'gone', photos: 3, years: [] },
  ],
};
const TOGETHER = { total: 8, photos: [{ id: 'p1', thumbnailUrl: '/thumbnails/h1', year: 2019 }, { id: 'p2', thumbnailUrl: '/thumbnails/h2', year: 2021 }] };

function show(address = '/people/galaxy') {
  return renderWithRouter(
    [
      { path: '/people/galaxy', element: <GalaxyPage /> },
      { path: '*', element: <p>elsewhere</p> },
    ],
    [address]
  );
}
const ready = () => screen.findByTestId('galaxy');
const select = (hit: Parameters<StageProps['onPick']>[0]) => act(() => props().onPick(hit));
const key = (name: string) => act(() => void fireEvent.keyDown(window, { key: name }));
const refused = (status: number) => Object.assign(new Error('no'), { status });

beforeEach(() => {
  vi.restoreAllMocks();
  stage.props = null;
  stage.mounts = 0;
  support.hasWebGpu.mockReturnValue(true);
  support.videoChoice.mockResolvedValue(null);
  vi.spyOn(workerApiClient, 'getMe').mockResolvedValue({ email: 'v@x', admin: false });
  vi.spyOn(workerApiClient, 'getPeople').mockResolvedValue(PEOPLE);
  vi.spyOn(workerApiClient, 'getGalaxy').mockResolvedValue(DATA);
  vi.spyOn(workerApiClient, 'getTogether').mockResolvedValue(TOGETHER);
  vi.spyOn(workerApiClient, 'getPhoto').mockResolvedValue({} as never);
});

describe('GalaxyPage', () => {
  it('shows the galaxy of the people that the viewer can see', async () => {
    show();
    await ready();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('People Galaxy');
    expect(document.title).toContain('People Galaxy');
    expect(props().data.people.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(props().data.links).toHaveLength(2);
    expect(props().people.map((p) => p.name)).toEqual(['Asha', 'Bina', 'Unnamed person', 'Dev']);
    expect(props().years).toEqual([2019, 2021]);
    expect(props().player.get()).toMatchObject({ t: 0, paused: false });
  });

  it('opens with the person of the address, at the finished galaxy', async () => {
    show('/people/galaxy?person=b');
    await ready();
    expect(props().selection).toEqual({ kind: 'person', id: 'b' });
    expect(props().player.get()).toMatchObject({ t: 12500, paused: true });
  });

  it('selects nobody for a person outside the galaxy', async () => {
    show('/people/galaxy?person=gone');
    await ready();
    expect(props().selection).toEqual({ kind: 'none' });
  });

  it('says that the browser cannot show it, and sends no request', async () => {
    support.hasWebGpu.mockReturnValue(false);
    show();
    expect(await screen.findByText('This browser cannot show the galaxy.')).toBeInTheDocument();
    expect(workerApiClient.getGalaxy).not.toHaveBeenCalled();
  });

  it('offers a retry after a failure, and names the limit', async () => {
    vi.mocked(workerApiClient.getGalaxy).mockRejectedValueOnce(refused(429));
    show();
    expect(await screen.findByText('Too many requests. Try again in one minute.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await ready();
  });

  it('needs 2 people', async () => {
    vi.mocked(workerApiClient.getGalaxy).mockResolvedValue({ people: [DATA.people[0]], links: [] });
    show();
    expect(await screen.findByText('The galaxy needs 2 or more people with 5 photos each.')).toBeInTheDocument();
  });

  it('shows a stage failure with a retry that mounts a new stage', async () => {
    show();
    await ready();
    act(() => props().onError());
    expect(screen.getByText('The galaxy cannot show on this device.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await ready();
    expect(stage.mounts).toBe(2);
  });

  it('shows the card of a selected person and pauses the show', async () => {
    const { router } = show();
    await ready();
    select({ kind: 'person', id: 'a' });
    expect(props().player.get().paused).toBe(true);
    expect(screen.getByRole('heading', { name: 'Asha' })).toBeInTheDocument();
    expect(screen.getByText('40 photos')).toBeInTheDocument();
    expect(screen.getByText('Closest: Bina, Unnamed person')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open person' }));
    expect(router.state.location.pathname).toBe('/people/a');
  });

  it('says that a lone star shares no photos', async () => {
    show();
    await ready();
    select({ kind: 'person', id: 'd' });
    expect(screen.getByText('No shared photos')).toBeInTheDocument();
  });

  it('shows the photos of a link, asking with the smaller person first, once', async () => {
    const { router } = show();
    await ready();
    select({ kind: 'link', a: 'a', b: 'b' });
    expect(await screen.findByRole('button', { name: 'Photo of 2019' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Asha and Bina' })).toBeInTheDocument();
    expect(screen.getByText('8 photos together, since 2019')).toBeInTheDocument();
    select(null);
    select({ kind: 'link', a: 'a', b: 'b' });
    await screen.findByRole('button', { name: 'Photo of 2021' });
    expect(workerApiClient.getTogether).toHaveBeenCalledExactlyOnceWith('b', 'a');
    fireEvent.click(screen.getByRole('button', { name: 'See all' }));
    expect(router.state.location.pathname + router.state.location.search).toBe('/timeline?people=a,b');
  });

  it('says "all years" for a link while the show is paused on a year', async () => {
    show();
    await ready();
    act(() => props().player.seek(3000, 0));
    select({ kind: 'link', a: 'a', b: 'b' });
    expect(await screen.findByText('8 photos together, since 2019 (all years)')).toBeInTheDocument();
  });

  it('opens the preview card of a tile', async () => {
    show();
    await ready();
    select({ kind: 'link', a: 'a', b: 'b' });
    fireEvent.click(await screen.findByRole('button', { name: 'Photo of 2019' }));
    expect(screen.getByRole('button', { name: 'Open photo' })).toBeInTheDocument();
    expect(props().locked).toBe(true);
  });

  it('offers a retry when the photos of a link fail', async () => {
    vi.mocked(workerApiClient.getTogether).mockRejectedValueOnce(new Error('no'));
    show();
    await ready();
    select({ kind: 'link', a: 'a', b: 'b' });
    expect(await screen.findByText('Could not load the photos.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Photo of 2019' })).toBeInTheDocument();
  });

  it('goes back one level with Escape, then closes', async () => {
    const { router } = show();
    await ready();
    select({ kind: 'person', id: 'a' });
    key('Escape');
    expect(props().selection).toEqual({ kind: 'none' });
    expect(router.state.location.pathname).toBe('/people/galaxy');
    key('Escape');
    await waitFor(() => expect(router.state.location.pathname).toBe('/people'));
  });

  it('plays with space, which drops the selection, and steps years with the arrows', async () => {
    show();
    await ready();
    select({ kind: 'person', id: 'a' });
    key(' ');
    expect(props().player.get().paused).toBe(false);
    expect(props().selection).toEqual({ kind: 'none' });
    key('ArrowRight');
    expect(props().player.get().t).toBe(2500);
    key('ArrowRight');
    expect(props().player.get().t).toBe(4500);
    key('ArrowLeft');
    expect(props().player.get().t).toBe(2500);
  });

  it.each([
    ['a person', { kind: 'person', id: 'gone' }],
    ['a link', { kind: 'link', a: 'a', b: 'gone' }],
  ] as const)('drops a restored selection of %s that is not in the galaxy', async (_name, hit) => {
    show();
    await ready();
    select(hit);
    expect(props().selection).toEqual({ kind: 'none' });
  });

  it('brings back the time, pause, selection and camera after Back', async () => {
    const { router } = show();
    await ready();
    act(() => props().player.seek(4500, 0));
    select({ kind: 'person', id: 'b' });
    const camera = { yaw: 1, pitch: 0.2, zoom: 2, target: [0, 0, 0] as [number, number, number] };
    act(() => props().onCamera(camera));
    await leaveAndGoBack(router);
    await ready();
    expect(props().selection).toEqual({ kind: 'person', id: 'b' });
    expect(props().player.get()).toMatchObject({ t: 4500, paused: true });
    expect(props().camera).toEqual(camera);
  });
});
