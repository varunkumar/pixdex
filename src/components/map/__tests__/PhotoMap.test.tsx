import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { ReactElement, ReactNode } from 'react';
import { PhotoMap } from '../PhotoMap';
import { PIN_ZOOM, type MapPoint } from '../../../map/points';

type Handler = (...args: unknown[]) => void;
type FakeMap = {
  handlers: Map<string, Handler[]>;
  fire: (event: string, ...args: unknown[]) => void;
  addSource: ReturnType<typeof vi.fn>;
  addLayer: ReturnType<typeof vi.fn>;
  getSource: ReturnType<typeof vi.fn>;
  setData: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  jumpTo: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  setStyle: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};
const maps = vi.hoisted(() => [] as FakeMap[]);
vi.mock('../../../map/maplibreWorker', () => ({}));
vi.mock('maplibre-gl', () => {
  class Map {
    handlers = new globalThis.Map<string, Handler[]>();
    sources = new globalThis.Map<string, unknown>();
    setData = vi.fn();
    addSource = vi.fn((id: string) => this.sources.set(id, { setData: this.setData }));
    addLayer = vi.fn();
    getSource = vi.fn((id: string) => this.sources.get(id));
    fitBounds = vi.fn(() => this.fire('moveend'));
    jumpTo = vi.fn(() => this.fire('moveend'));
    easeTo = vi.fn();
    setStyle = vi.fn();
    remove = vi.fn();
    getBounds = () => ({
      getWest: () => 1,
      getSouth: () => 2,
      getEast: () => 3,
      getNorth: () => 4,
    });
    getCenter = () => ({ lat: 5, lng: 6 });
    getZoom = () => 7;
    getStyle = () => ({ glyphs: 'https://g/{fontstack}/{range}.pbf' });
    on = (event: string, a: Handler | string, b?: Handler) => {
      const key = typeof a === 'string' ? `${event}:${a}` : event;
      const fn = (typeof a === 'string' ? b : a) as Handler;
      this.handlers.set(key, [...(this.handlers.get(key) ?? []), fn]);
    };
    fire = (event: string, ...args: unknown[]) => (this.handlers.get(event) ?? []).forEach((h) => h(...args));
    constructor() {
      maps.push(this as unknown as FakeMap);
    }
  }
  return { Map };
});
vi.mock('../../../journey/services', () => ({
  pickStyle: vi.fn(async () => ({
    provider: 'openfreemap',
    style: {
      version: 8,
      glyphs: 'https://g/{fontstack}/{range}.pbf',
      sources: {},
      layers: [],
    },
  })),
}));

const points: MapPoint[] = [
  { id: 'a', lat: 10, lon: 20 },
  { id: 'b', lat: -5, lon: 40 },
];

const Wrap = ({ children }: { children: ReactNode }) => <MantineProvider env="test">{children}</MantineProvider>;
const renderMap = (ui: ReactElement) => render(ui, { wrapper: Wrap });

const layerTypes = (m: FakeMap) => m.addLayer.mock.calls.map(([l]) => l);

describe('PhotoMap', () => {
  beforeEach(() => {
    maps.length = 0;
  });

  it('adds a heatmap layer and a clustered pin source', async () => {
    renderMap(<PhotoMap points={points} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps).toHaveLength(1));
    act(() => maps[0].fire('style.load'));
    const sources = Object.fromEntries(maps[0].addSource.mock.calls.map(([id, s]) => [id, s]));
    expect(Object.values(sources).some((s) => (s as { cluster?: boolean }).cluster === true)).toBe(true);
    expect(Object.values(sources).some((s) => !(s as { cluster?: boolean }).cluster)).toBe(true);
    const layers = layerTypes(maps[0]);
    expect(layers.find((l) => l.type === 'heatmap')).toBeTruthy();
    expect(layers.find((l) => l.type === 'circle')).toMatchObject({
      minzoom: PIN_ZOOM,
    });
    expect(layers.find((l) => l.type === 'symbol')).toBeTruthy();
  });

  it('fits all points when there is no view', async () => {
    const onMove = vi.fn();
    renderMap(<PhotoMap points={points} view={null} onMove={onMove} />);
    await waitFor(() => expect(maps[0]?.fitBounds).toHaveBeenCalled());
    expect(maps[0].fitBounds.mock.calls[0][0]).toEqual([
      [20, -5],
      [40, 10],
    ]);
    expect(maps[0].fitBounds.mock.calls[0][1]).toMatchObject({
      maxZoom: 14,
      padding: 40,
    });
    expect(maps[0].jumpTo).not.toHaveBeenCalled();
  });

  it('jumps to the view when there is one', async () => {
    renderMap(<PhotoMap points={points} view={{ lat: 1, lon: 2, zoom: 9 }} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0]?.jumpTo).toHaveBeenCalledWith({ center: [2, 1], zoom: 9 }));
    expect(maps[0].fitBounds).not.toHaveBeenCalled();
  });

  it('waits for points before it fits', async () => {
    const { rerender } = renderMap(<PhotoMap points={[]} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps).toHaveLength(1));
    expect(maps[0].fitBounds).not.toHaveBeenCalled();
    rerender(<PhotoMap points={points} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0].fitBounds).toHaveBeenCalledTimes(1));
  });

  it('fits the new points when the view is cleared (a filter change)', async () => {
    const { rerender } = renderMap(<PhotoMap points={points} view={{ lat: 1, lon: 2, zoom: 9 }} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0]?.jumpTo).toHaveBeenCalledTimes(1));
    rerender(<PhotoMap points={[]} view={null} onMove={vi.fn()} />);
    expect(maps[0].fitBounds).not.toHaveBeenCalled();
    rerender(<PhotoMap points={points.slice(1)} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0].fitBounds).toHaveBeenCalledTimes(1));
    expect(maps[0].fitBounds.mock.calls[0][0]).toEqual([
      [40, -5],
      [40, -5],
    ]);
  });

  it('does not move the map again for the same points', async () => {
    const { rerender } = renderMap(<PhotoMap points={points} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0]?.fitBounds).toHaveBeenCalledTimes(1));
    rerender(<PhotoMap points={points} view={{ lat: 5, lon: 6, zoom: 7 }} onMove={vi.fn()} />);
    rerender(<PhotoMap points={points} view={null} onMove={vi.fn()} />);
    expect(maps[0].fitBounds).toHaveBeenCalledTimes(1);
    expect(maps[0].jumpTo).not.toHaveBeenCalled();
  });

  it('jumps to a view that the map did not report (Back or Forward)', async () => {
    const { rerender } = renderMap(<PhotoMap points={points} view={{ lat: 1, lon: 2, zoom: 9 }} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0]?.jumpTo).toHaveBeenCalledTimes(1));
    rerender(<PhotoMap points={points} view={{ lat: 5, lon: 6, zoom: 7 }} onMove={vi.fn()} />);
    expect(maps[0].jumpTo).toHaveBeenCalledTimes(1);
    rerender(<PhotoMap points={points} view={{ lat: -3, lon: 30, zoom: 4 }} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0].jumpTo).toHaveBeenCalledTimes(2));
    expect(maps[0].jumpTo).toHaveBeenLastCalledWith({ center: [30, -3], zoom: 4 });
  });

  it('reports bounds and view on moveend', async () => {
    const onMove = vi.fn();
    renderMap(<PhotoMap points={points} view={null} onMove={onMove} />);
    await waitFor(() => expect(onMove).toHaveBeenCalled());
    expect(onMove).toHaveBeenLastCalledWith({ west: 1, south: 2, east: 3, north: 4 }, { lat: 5, lon: 6, zoom: 7 });
  });

  it('updates the sources when the points change', async () => {
    const { rerender } = renderMap(<PhotoMap points={points} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps).toHaveLength(1));
    act(() => maps[0].fire('style.load'));
    maps[0].setData.mockClear();
    rerender(<PhotoMap points={points.slice(0, 1)} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps[0].setData).toHaveBeenCalled());
    expect(maps[0].setData.mock.lastCall?.[0].features).toHaveLength(1);
    expect(maps).toHaveLength(1);
  });

  it('zooms in on a pin when a pin is selected', async () => {
    renderMap(<PhotoMap points={points} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps).toHaveLength(1));
    act(() => maps[0].fire('style.load'));
    act(() =>
      maps[0].fire('click:pins', {
        features: [{ geometry: { type: 'Point', coordinates: [20, 10] } }],
      }),
    );
    expect(maps[0].easeTo).toHaveBeenCalledWith({ center: [20, 10], zoom: 9 });
  });

  it('removes the map on unmount', async () => {
    const { unmount } = renderMap(<PhotoMap points={points} view={null} onMove={vi.fn()} />);
    await waitFor(() => expect(maps).toHaveLength(1));
    unmount();
    expect(maps[0].remove).toHaveBeenCalled();
  });
});
