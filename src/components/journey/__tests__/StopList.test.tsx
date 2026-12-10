import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_LOOK } from '../../../journey/stops';
import type { JourneyAlbumPhotos, JourneyData, JourneyPhoto, JourneyStop } from '../../../journey/types';
import { workerApiClient } from '../../../services/api/WorkerApiClient';
import { renderWithProviders } from '../../../test/renderWithProviders';
import { StopList } from '../StopList';

const photo = (id: string): JourneyPhoto => ({ id, contentHash: `h-${id}`, dateTime: '2012-06-23T09:12:00', lat: null, lon: null, place: null, score: 5 });
const albums: JourneyAlbumPhotos[] = [{ name: 'Dam', date: '2012-06-23', place: null, gps: [], top: [photo('d1'), photo('d2'), photo('d3')] }];
const stop = (id: string, over: Partial<JourneyStop> = {}): JourneyStop => ({ id, kind: 'album', name: id, lat: 40, lon: -74, album: 'Dam', picks: [], seconds: null, ...over });
const leg = (over = {}) => ({ mode: 'car' as const, seconds: 4, km: 14.2, approx: false, line: [[-74, 40], [-74.1, 40.1]] as [number, number][], ...over });
const start: JourneyData = { version: 1, stops: [stop('One'), stop('Two'), stop('Three')], legs: [leg(), leg({ approx: true })], look: DEFAULT_LOOK, pace: 1 };

let latest: JourneyData = start;
function Harness({ initial = start }: { initial?: JourneyData }) {
  const [data, setData] = useState(initial);
  return (
    <StopList
      data={data}
      albums={albums}
      urls={{}}
      selected={null}
      onSelect={vi.fn()}
      onChange={(fn) => {
        latest = fn(latest);
        setData(latest);
      }}
      onPlace={vi.fn()}
      onSearchDown={vi.fn()}
      onPhotos={vi.fn()}
    />
  );
}

const head = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}\\b`) });
const names = () => screen.getAllByText(/^(One|Two|Three)$/).map((e) => e.textContent);

describe('StopList', () => {
  it('rows are closed by default and show the leg line, the approximate note and the last stop', () => {
    latest = start;
    renderWithProviders(<Harness />);
    expect(screen.queryByLabelText('Stop name')).toBeNull();
    expect(screen.queryByLabelText('Mode of leg 1')).toBeNull();
    expect(head('One')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('🚗 14 km · 4 s to the next stop')).toBeInTheDocument();
    expect(screen.getByText('🚗 ~14 km · 4 s to the next stop · approximate route, trying again…')).toBeInTheDocument();
    expect(screen.getByText('Last stop')).toBeInTheDocument();
    expect(screen.getAllByText('Dam · 23 Jun 2012')).toHaveLength(3);
  });

  it('an open row has the name, the place, the time, the photos and the leg to the next stop', () => {
    latest = start;
    renderWithProviders(<Harness />);
    fireEvent.click(head('One'));
    expect(head('One')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Stop name')).toHaveValue('One');
    expect(screen.getByRole('button', { name: 'Change place of One' })).toBeInTheDocument();
    expect(screen.getAllByLabelText('Time at One')[0]).toBeInTheDocument();
    expect(screen.getByText('To stop 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Mode of leg 1')).toBeInTheDocument();
    expect(screen.getByText('Pick 1 or 2 (0 picked)')).toBeInTheDocument();
    expect(screen.queryByText('🚗 14 km · 4 s to the next stop')).toBeNull();
  });

  it('the grip moves a stop with the arrow keys', () => {
    latest = start;
    renderWithProviders(<Harness />);
    const grip = screen.getByRole('button', { name: 'Move Three. Use arrow keys to move.' });
    fireEvent.keyDown(grip, { key: 'ArrowUp' });
    expect(names()).toEqual(['One', 'Three', 'Two']);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Three. Use arrow keys to move.' }), { key: 'ArrowUp' });
    expect(names()).toEqual(['Three', 'One', 'Two']);
    expect(latest.legs).toHaveLength(2);
  });

  it('a photo opens a preview to page through and pick; a third pick replaces the second', () => {
    latest = { ...start, stops: [stop('One', { picks: [{ photoId: 'd1', album: 'Dam' }, { photoId: 'd2', album: 'Dam' }] }), stop('Two'), stop('Three')] };
    renderWithProviders(<Harness initial={latest} />);
    fireEvent.click(head('One'));
    fireEvent.click(screen.getByRole('button', { name: 'Photo 3 of 3' }));
    const dialog = screen.getByRole('dialog', { name: 'Photo preview' });
    expect(within(dialog).getByText('3 of 3')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pick (replaces the 2nd)' }));
    expect(latest.stops[0].picks.map((p) => p.photoId)).toEqual(['d1', 'd3']);
    expect(within(dialog).getByRole('button', { name: 'Remove pick' })).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(within(dialog).getByText('2 of 3')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Previous photo' }));
    expect(within(dialog).getByText('1 of 3')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Remove pick' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Photo 3 of 3, pick 2' })).toBeInTheDocument();
  });

  it('the preview keeps its photo when a pick from another album is removed', () => {
    latest = { ...start, stops: [stop('One', { picks: [{ photoId: 'x9', album: 'Other' }, { photoId: 'd1', album: 'Dam' }] }), stop('Two'), stop('Three')] };
    renderWithProviders(<Harness initial={latest} />);
    fireEvent.click(head('One'));
    fireEvent.click(screen.getByRole('button', { name: 'Photo 1 of 4, pick 1' }));
    const dialog = screen.getByRole('dialog', { name: 'Photo preview' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove pick' }));
    expect(latest.stops[0].picks.map((p) => p.photoId)).toEqual(['d1']);
    expect(within(dialog).getByText('1 of 4')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Pick for this stop' })).toBeInTheDocument();
  });

  it('an arrow key move tells the new place of the stop', () => {
    latest = start;
    renderWithProviders(<Harness />);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Move One/ }), { key: 'ArrowDown' });
    expect(screen.getByRole('status')).toHaveTextContent('One moved to stop 2 of 3');
  });

  it('All photos of the album lists every page and picks a photo from deep in the album', async () => {
    latest = start;
    const page = vi.spyOn(workerApiClient, 'getCarouselPage').mockImplementation(async (_album, after) =>
      after ? { total: 3, photos: [{ id: 'deep', hash: 'h-deep' }], next: null } : { total: 3, photos: [{ id: 'd1', hash: 'h-d1' }, { id: 'd9', hash: 'h-d9' }], next: 'c1' },
    );
    renderWithProviders(<Harness />);
    fireEvent.click(head('One'));
    fireEvent.click(screen.getByRole('button', { name: 'All photos of the album' }));
    expect(await screen.findByText('3 photos, oldest first')).toBeInTheDocument();
    expect(page).toHaveBeenCalledWith('Dam', undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Photo 3' }));
    await waitFor(() => expect(latest.stops[0].picks).toEqual([{ photoId: 'deep', album: 'Dam' }]));
    expect(screen.getByRole('button', { name: 'Photo 3, pick 1' })).toHaveAttribute('aria-pressed', 'true');
    page.mockRestore();
  });

  it('a leg can be a train', () => {
    latest = start;
    renderWithProviders(<Harness />);
    fireEvent.click(head('One'));
    fireEvent.click(screen.getByRole('radio', { name: 'Train' }));
    expect(latest.legs[0]).toMatchObject({ mode: 'train', line: [], approx: false });
  });
});
