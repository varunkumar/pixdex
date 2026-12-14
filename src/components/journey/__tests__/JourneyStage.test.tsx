import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../../test/renderWithProviders';
import { JourneyStage } from '../JourneyStage';
import { TimePanel } from '../JourneyPanels';
import { DEFAULT_LOOK } from '../../../journey/stops';
import { buildTimeline, DEFAULT_CARDS } from '../../../journey/timeline';
import { CARD_MS } from '../../../mosaic/cards';
import type { JourneyData } from '../../../journey/types';

const maps = vi.hoisted(() => [] as { setStyle: ReturnType<typeof vi.fn>; jumpTo: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }[]);
vi.mock('../../../map/maplibreWorker', () => ({}));
vi.mock('maplibre-gl', () => {
  class Map {
    setStyle = vi.fn();
    jumpTo = vi.fn();
    remove = vi.fn();
    on = vi.fn();
    project = ([x, y]: [number, number]) => ({ x: x * 10, y: y * 10 });
    constructor() {
      maps.push(this);
    }
  }
  return { Map };
});
vi.mock('../../../journey/services', () => ({
  pickStyle: vi.fn(async () => ({ provider: 'openfreemap', style: { version: 8, sources: {}, layers: [] } })),
}));

const data: JourneyData = {
  version: 1,
  stops: [
    { id: 'a', kind: 'manual', name: 'Monterey', lat: 36.6, lon: -121.9, album: null, picks: [], seconds: null },
    { id: 'b', kind: 'manual', name: 'Carmel', lat: 36.55, lon: -121.92, album: null, picks: [], seconds: null },
  ],
  legs: [{ mode: 'car', seconds: null, km: 6, approx: false, line: [[-121.9, 36.6], [-121.92, 36.55]] }],
  look: DEFAULT_LOOK,
  pace: 1,
  cards: { open: { ...DEFAULT_CARDS.open, on: false }, close: { ...DEFAULT_CARDS.close, on: false } },
};

const props = { data, title: 'Coast', photos: {}, track: null, onTrack: vi.fn(), onLook: vi.fn(), onPace: vi.fn() };

describe('JourneyStage', () => {
  beforeEach(() => {
    maps.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('makes one map and sets the picked style once', async () => {
    renderWithProviders(<JourneyStage {...props} />);
    await waitFor(() => expect(maps[0]?.setStyle).toHaveBeenCalledTimes(1));
    expect(maps).toHaveLength(1);
    await waitFor(() => expect(maps[0].jumpTo).toHaveBeenCalled());
  });

  it('plays and pauses, and moves the time with the timeline', async () => {
    renderWithProviders(<JourneyStage {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    const timeline = screen.getByRole('slider', { name: 'Timeline' });
    fireEvent.change(timeline, { target: { value: '3000' } });
    expect(screen.getByText(/^0:03 \/ 0:\d\d$/)).toBeInTheDocument();
  });

  it('reports the map provider and tells when play starts', async () => {
    const onProvider = vi.fn();
    const onPlay = vi.fn();
    renderWithProviders(<JourneyStage {...props} onProvider={onProvider} onPlay={onPlay} />);
    await waitFor(() => expect(onProvider).toHaveBeenCalledWith('openfreemap'));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it('shows one timeline block for each stop, and the cards as card blocks', () => {
    const { container } = renderWithProviders(<JourneyStage {...props} data={{ ...data, cards: DEFAULT_CARDS }} />);
    expect(container.querySelectorAll('.pdx-mosaic-blocks > span')).toHaveLength(4);
    expect(container.querySelectorAll('.pdx-mosaic-blocks > span[data-card]')).toHaveLength(2);
  });

  it('changes the map theme and the pace from their panels', async () => {
    const onLook = vi.fn();
    const onPace = vi.fn();
    renderWithProviders(<JourneyStage {...props} onLook={onLook} onPace={onPace} />);
    fireEvent.click(screen.getByRole('button', { name: 'Map and colours' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dark' }));
    expect(onLook).toHaveBeenCalledWith({ ...DEFAULT_LOOK, theme: 'dark' });
    fireEvent.click(screen.getByRole('button', { name: 'Video time' }));
    expect(await screen.findByText(/fits a Reel \(90 s at most\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Slow' }));
    expect(onPace).toHaveBeenCalledWith(1.4);
  });

  it('the video time counts the two PixdeX cards', async () => {
    renderWithProviders(<JourneyStage {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Video time' }));
    const seconds = Math.round(buildTimeline(data).total + (2 * CARD_MS) / 1000);
    expect(await screen.findByText(new RegExp(`^${seconds} s ·`))).toBeInTheDocument();
  });

  it('warns when the video is too long for a Reel', async () => {
    renderWithProviders(<TimePanel pace={1} total={95} onPace={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Video time' }));
    expect(await screen.findByText(/95 s · too long for a Reel/)).toBeInTheDocument();
  });

  it('names the drawn map for screen readers: the title and the stops in order', () => {
    renderWithProviders(<JourneyStage {...props} />);
    expect(screen.getByRole('img', { name: 'Journey map: Coast. Stops: 1 Monterey, 2 Carmel.' })).toBeInTheDocument();
  });

  it('shows the picked colour with a check, not with a focus-like outline', async () => {
    renderWithProviders(<JourneyStage {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Map and colours' }));
    const picked = (await screen.findAllByRole('button', { pressed: true })).filter((b) => b.classList.contains('pdx-journey-swatch'));
    expect(picked.length).toBeGreaterThan(0);
    picked.forEach((b) => expect(b.querySelector('svg')).not.toBeNull());
  });

  it('stops drawing while the browser skips the stage, and draws again when it shows', async () => {
    const { container } = renderWithProviders(<JourneyStage {...props} />);
    await waitFor(() => expect(maps[0].jumpTo).toHaveBeenCalled());
    const frame = container.querySelector('.pdx-journey-frame')!;
    fireEvent(frame, Object.assign(new Event('contentvisibilityautostatechange'), { skipped: true }));
    maps[0].jumpTo.mockClear();
    fireEvent.change(screen.getByRole('slider', { name: 'Timeline' }), { target: { value: '2000' } });
    await new Promise((r) => setTimeout(r, 50));
    expect(maps[0].jumpTo).not.toHaveBeenCalled();
    fireEvent(frame, Object.assign(new Event('contentvisibilityautostatechange'), { skipped: false }));
    await waitFor(() => expect(maps[0].jumpTo).toHaveBeenCalled());
  });

  it('has a full screen button', () => {
    renderWithProviders(<JourneyStage {...props} />);
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
  });
});
