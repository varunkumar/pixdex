import { Button, Checkbox, Group, Stack, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import * as maplibregl from 'maplibre-gl';
import '../../map/maplibreWorker';
import { useEffect, useRef, useState } from 'react';
import { parseLatLon, pickStyle, searchPlace } from '../../journey/services';
import { ATTRIBUTION, plainStyle } from '../../journey/style';
import type { AlbumPlace, LngLat } from '../../journey/types';
import { workerApiClient } from '../../services/api/WorkerApiClient';

const pinPlace = (lat: number, lon: number): AlbumPlace => ({ name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon });

/** A small map: a click drops the pin. It starts on the plain style, so it works with no tile server. */
function PinMap({ center, onPin }: { center: LngLat | null; onPin: (p: AlbumPlace) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const pin = useRef(onPin);
  useEffect(() => {
    pin.current = onPin;
  }, [onPin]);
  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: plainStyle('light'),
      center: center ?? [0, 20],
      zoom: center ? 10 : 1,
      attributionControl: { compact: true, customAttribution: ATTRIBUTION },
    });
    let live = true;
    void pickStyle('light').then(({ style }) => live && map.setStyle(style));
    const marker = new maplibregl.Marker({ color: '#e8202a' });
    map.on('click', (e) => {
      marker.setLngLat(e.lngLat).addTo(map);
      pin.current(pinPlace(e.lngLat.lat, e.lngLat.lng));
    });
    return () => {
      live = false;
      map.remove();
    };
    // The map is made once; the centre is only its start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={el} style={{ height: 220, borderRadius: 8, overflow: 'hidden' }} />;
}

interface Props {
  /** The text the box starts with, for example the stop name. */
  initial: string;
  /** The album of an album stop: its owner can also save the place on the album. */
  album: string | null;
  /** Where the pin map starts, for example the stop before. */
  near: LngLat | null;
  onPick: (place: AlbumPlace, alsoOnAlbum: boolean) => void;
  onSearchDown: (down: boolean) => void;
}

/** Find a place: search (Photon), "lat, lon" text, or a pin on a map. Search is called only on "Search". */
export function PlaceFinder({ initial, album, near, onPick, onSearchDown }: Props) {
  const [text, setText] = useState(initial);
  const [results, setResults] = useState<AlbumPlace[] | null>(null);
  const [down, setDown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [pinned, setPinned] = useState<AlbumPlace | null>(null);
  const [alsoOnAlbum, setAlsoOnAlbum] = useState(true);
  const role = useQuery({
    queryKey: ['album-role', album],
    queryFn: () => workerApiClient.getAlbumsPage({ name: album!, limit: 1 }),
    enabled: !!album,
    staleTime: 5 * 60_000,
  });
  const owner = !!album && role.data?.albums[0]?.role === 'owner';
  const typed = parseLatLon(text);

  const search = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const r = await searchPlace(text);
    setBusy(false);
    setDown(r.status === 'down');
    onSearchDown(r.status === 'down');
    setResults(r.results);
  };
  const use = (p: AlbumPlace) => onPick(p, owner && alsoOnAlbum);
  const placeButton = (p: AlbumPlace, i = 0) => (
    <Button key={`${i}:${p.lat},${p.lon}`} size="xs" variant="light" onClick={() => use(p)} aria-label={`Use ${p.name}`} justify="start">
      {p.name}
    </Button>
  );

  return (
    <Stack gap="xs">
      <Group align="end" gap="xs" wrap="nowrap">
        <TextInput
          label="Place"
          description="A name, or lat, lon"
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && !typed && void search()}
          style={{ flex: 1 }}
        />
        {!typed && text.trim() && (
          <Button size="sm" loading={busy} onClick={() => void search()}>
            Search
          </Button>
        )}
      </Group>
      {typed && placeButton(typed)}
      {down && <Text size="sm" c="orange">Search is not reachable. Type lat, lon or drop a pin.</Text>}
      {results?.length === 0 && !down && <Text size="sm" c="dimmed">No place found.</Text>}
      {results?.map(placeButton)}
      {pinning ? (
        <>
          <PinMap center={near} onPin={setPinned} />
          {pinned ? placeButton(pinned) : <Text size="sm" c="dimmed">Click the map to drop a pin.</Text>}
        </>
      ) : (
        <Button size="xs" variant="subtle" onClick={() => setPinning(true)} w="fit-content">
          Drop a pin
        </Button>
      )}
      {owner && (
        <Checkbox
          label="Also save on the album"
          checked={alsoOnAlbum}
          onChange={(e) => setAlsoOnAlbum(e.currentTarget.checked)}
        />
      )}
    </Stack>
  );
}
