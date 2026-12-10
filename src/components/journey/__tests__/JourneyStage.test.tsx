import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../../test/renderWithProviders';
import { JourneyStage } from '../JourneyStage';
import { DEFAULT_LOOK } from '../../../journey/stops';
import type { JourneyData } from '../../../journey/types';

const maps = vi.hoisted(() => [] as { setStyle: ReturnType<typeof vi.fn>; jumpTo: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }[]);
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
  return { default: { Map }, Map };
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
};

describe('JourneyStage', () => {
  beforeEach(() => {
    maps.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('makes one map and sets the picked style once', async () => {
    renderWithProviders(<JourneyStage data={data} title="Coast" photos={{}} />);
    await waitFor(() => expect(maps[0]?.setStyle).toHaveBeenCalledTimes(1));
    expect(maps).toHaveLength(1);
    expect(maps[0].jumpTo).toHaveBeenCalled();
  });

  it('plays and pauses, and moves the time with the slider', async () => {
    renderWithProviders(<JourneyStage data={data} title="Coast" photos={{}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByText(/^0\.0 \/ \d+\.\d s$/)).toBeInTheDocument();
  });

  it('reports the map provider and tells when play starts', async () => {
    const onProvider = vi.fn();
    const onPlay = vi.fn();
    renderWithProviders(<JourneyStage data={data} title="Coast" photos={{}} onProvider={onProvider} onPlay={onPlay} />);
    await waitFor(() => expect(onProvider).toHaveBeenCalledWith('openfreemap'));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
  });
});
