import { useEffect, useRef, useState } from 'react';
import { Box, Text } from '@mantine/core';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { pickStyle, type StyleProvider } from '../../journey/services';
import { creditOf, plainStyle } from '../../journey/style';
import '../../map/maplibreWorker';
import { formatAt, PIN_ZOOM, toFeatureCollection, type Bounds, type MapPoint, type MapView } from '../../map/points';

type Props = {
  points: MapPoint[];
  /** The view from the URL. With null, the map fits all points once they arrive. */
  view: MapView | null;
  /** Called after the first fit and after each move. */
  onMove: (bounds: Bounds, view: MapView) => void;
};

const HEAT = 'photo-heat';
const PINS = 'photo-pins';

/** Adds the two sources and three layers. A style change removes them, so this runs on each style load. */
function addLayers(map: maplibregl.Map, points: MapPoint[]) {
  const data = toFeatureCollection(points);
  map.addSource(HEAT, { type: 'geojson', data });
  map.addSource(PINS, {
    type: 'geojson',
    data,
    cluster: true,
    clusterRadius: 50,
    clusterMaxZoom: 16,
  });
  map.addLayer({
    id: 'heat',
    type: 'heatmap',
    source: HEAT,
    maxzoom: 12,
    paint: {
      // Low intensity at world zoom, so that dense places do not all saturate.
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 0.3, 12, 1.5],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 6, 12, 24],
      'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 9, 1, 12, 0],
      'heatmap-color': [
        'interpolate',
        ['linear'],
        ['heatmap-density'],
        0,
        'rgba(0,0,0,0)',
        0.15,
        '#4dd0e1',
        0.35,
        '#7bd389',
        0.55,
        '#ffd43b',
        0.75,
        '#ff922b',
        1,
        '#f03e3e',
      ],
    },
  });
  map.addLayer({
    id: 'pins',
    type: 'circle',
    source: PINS,
    minzoom: PIN_ZOOM,
    paint: {
      'circle-color': '#228be6',
      'circle-radius': ['step', ['coalesce', ['get', 'point_count'], 1], 10, 10, 14, 100, 18],
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 2,
    },
  });
  // A text layer needs glyphs. The plain style has none, so the pins show without a count there.
  if (map.getStyle()?.glyphs) {
    map.addLayer({
      id: 'pin-count',
      type: 'symbol',
      source: PINS,
      minzoom: PIN_ZOOM,
      layout: {
        'text-field': ['coalesce', ['get', 'point_count_abbreviated'], '1'],
        'text-size': 12,
        'text-font': ['Noto Sans Regular'],
      },
      paint: { 'text-color': '#fff' },
    });
  }
}

/** The bounds of all points as [[west, south], [east, north]]. */
function extent(points: MapPoint[]): [[number, number], [number, number]] {
  let [w, s, e, n] = [180, 90, -180, -90];
  for (const p of points) {
    w = Math.min(w, p.lon);
    e = Math.max(e, p.lon);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
  }
  return [
    [w, s],
    [e, n],
  ];
}

/** A heatmap of photo places that turns into count pins from PIN_ZOOM. */
export function PhotoMap({ points, view, onMove }: Props) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pointsRef = useRef(points);
  const moveRef = useRef(onMove);
  // The map position as an `at=` value: the last view that the map jumped to or reported. Null before placement.
  const here = useRef<string | null>(null);
  const fitted = useRef<MapPoint[] | null>(null);
  const [provider, setProvider] = useState<StyleProvider | null>(null);

  useEffect(() => {
    pointsRef.current = points;
    moveRef.current = onMove;
  });

  // One map for the life of the component. It starts on the plain style, so it shows at once.
  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: plainStyle('light'),
      attributionControl: false,
      renderWorldCopies: true,
    });
    mapRef.current = map;
    map.on('style.load', () => addLayers(map, pointsRef.current));
    map.on('moveend', () => {
      const b = map.getBounds();
      const c = map.getCenter();
      here.current = formatAt({ lat: c.lat, lon: c.lng, zoom: map.getZoom() });
      moveRef.current(
        {
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
        },
        { lat: c.lat, lon: c.lng, zoom: map.getZoom() },
      );
    });
    map.on('click', 'pins', (e) => {
      const f = e.features?.[0];
      if (f?.geometry.type !== 'Point') return;
      map.easeTo({
        center: f.geometry.coordinates as [number, number],
        zoom: map.getZoom() + 2,
      });
    });
    map.on('mouseenter', 'pins', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'pins', () => (map.getCanvas().style.cursor = ''));
    let live = true;
    void pickStyle('light').then(({ provider: found, style }) => {
      if (!live) return;
      map.setStyle(style);
      setProvider(found);
    });
    return () => {
      live = false;
      map.remove();
      mapRef.current = null;
      here.current = null;
      fitted.current = null;
    };
  }, []);

  const target = view ? formatAt(view) : null;
  // Place the map: the URL view, or else the bounds of the points. A URL view that differs from the map position (the
  // first render, Back or Forward) moves the map; one that our own moves wrote does not. When the view is cleared (a
  // filter change drops it), the next new points are fitted again.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (target) {
      if (target === here.current) return;
      here.current = target;
      const [lat, lon, zoom] = target.split(',').map(Number);
      map.jumpTo({ center: [lon, lat], zoom });
    } else if (points.length > 0 && points !== fitted.current) {
      fitted.current = points;
      map.fitBounds(extent(points), { maxZoom: 14, padding: 40, animate: false });
    }
  }, [points, target]);

  // New points (a filter change) go into the sources of the same map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const data = toFeatureCollection(points);
    for (const id of [HEAT, PINS]) (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  }, [points]);

  const credit = provider ? creditOf(provider) : null;
  return (
    <Box pos="relative" h="100%" w="100%">
      <Box ref={el} h="100%" w="100%" data-testid="photo-map" />
      {credit && (
        <Text
          size="xs"
          c="dimmed"
          pos="absolute"
          bottom={2}
          right={6}
          style={{
            background: 'rgba(255,255,255,0.7)',
            padding: '0 4px',
            borderRadius: 4,
          }}
        >
          {credit}
        </Text>
      )}
    </Box>
  );
}
