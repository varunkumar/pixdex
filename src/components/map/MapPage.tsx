import { useMemo, useState } from 'react';
import { Affix, Box, Button, Card, Drawer, Group, Loader, Select, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useHistoryState } from '../../hooks/useHistoryState';
import { useMapParams } from '../../hooks/useMapParams';
import { usePageTitle } from '../../hooks/usePageTitle';
import { idsInBounds, MAP_POINT_CAP, toPoints, type Bounds, type MapView } from '../../map/points';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { FAVOURITES_ALBUM, FAVOURITES_LABEL } from '../../services/favorites';
import PeopleFilter from '../PeopleFilter';
import AreaGrid from './AreaGrid';
import { PhotoMap } from './PhotoMap';

const areaCount = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'photo' : 'photos'} in this area`;
// The page below the 60 px header, less the title and the filter card.
const PANE_HEIGHT = 'calc(100dvh - 280px)';

/** All photos with GPS on a heatmap. The grid shows the photos in view, best first. */
export default function MapPage() {
  usePageTitle('Map');
  const { album, people, known, at, setFilters, setAt } = useMapParams();
  const wide = useMediaQuery('(min-width: 62em)', false, { getInitialValueInEffect: false });
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [sheetOpen, setSheetOpen] = useHistoryState('map-sheet', false);
  const peopleKey = people.join(',');
  const knownKey = known.join(',');

  const { data: albums = [] } = useQuery({ queryKey: ['album-names'], queryFn: () => workerApiClient.getAlbums() });
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ['map-points', album, peopleKey, knownKey],
    queryFn: () =>
      workerApiClient.getMapPoints({
        ...(album && { album }),
        ...(people.length > 0 && { people }),
        ...(known.length > 0 && { known }),
      }),
    staleTime: 300_000,
  });
  // The viewer's Favourites album is not in the album list, so the album page "Map" link needs its own option.
  const albumOptions = useMemo(() => [{ value: FAVOURITES_ALBUM, label: FAVOURITES_LABEL }, ...albums.filter((a) => a !== FAVOURITES_ALBUM)], [albums]);
  const points = useMemo(() => (data ? toPoints(data.points) : []), [data]);
  const ids = useMemo(() => (bounds ? idsInBounds(points, bounds) : null), [points, bounds]);

  const onMove = (b: Bounds, view: MapView) => {
    setBounds(b);
    setAt(view);
  };

  const filtered = album !== '' || people.length > 0 || known.length > 0;
  const note = (() => {
    if (error && !data)
      return (
        <Group gap="sm" p="sm">
          <Text c="red">Could not load the map photos.</Text>
          <Button size="compact-sm" variant="light" loading={isFetching} onClick={() => void refetch()}>
            Retry
          </Button>
        </Group>
      );
    if (isPending)
      return (
        <Group justify="center" py="xl">
          <Loader />
        </Group>
      );
    if (points.length === 0)
      return (
        <Text c="dimmed" ta="center" py="xl">
          {filtered ? 'No photos with a location match these filters.' : 'No photos with a location.'}
        </Text>
      );
    if (ids && ids.length === 0)
      return (
        <Text c="dimmed" ta="center" py="xl">
          No photos in this area. Zoom out or move the map.
        </Text>
      );
    return null;
  })();
  const grid = note ?? (ids ? <AreaGrid ids={ids} /> : null);
  const count = ids && ids.length > 0 ? areaCount(ids.length) : null;

  return (
    <Stack gap="md">
      <Title order={1} size="h2">
        Map
      </Title>
      <Card withBorder>
        <Group align="flex-end" gap="md" grow preventGrowOverflow={false}>
          <Select
            label="Album"
            aria-label="Select photo album"
            placeholder="All albums"
            data={albumOptions}
            value={album || null}
            onChange={(value) => setFilters({ album: value ?? '' })}
            clearable
            searchable
          />
          <PeopleFilter people={people} known={known} onChange={(next) => setFilters(next)} />
        </Group>
      </Card>
      {data?.truncated && (
        <Text size="sm" c="dimmed">
          Showing the best {MAP_POINT_CAP.toLocaleString('en-US')} photos. Pick an album or a person to see the rest.
        </Text>
      )}
      {wide ? (
        <Group align="stretch" gap="md" wrap="nowrap" h={PANE_HEIGHT} mih={420}>
          <Box w="60%" style={{ borderRadius: 8, overflow: 'hidden' }}>
            <PhotoMap points={points} view={at} onMove={onMove} />
          </Box>
          <Stack w="40%" gap="xs" style={{ minHeight: 0 }}>
            {count && (
              <Text size="sm" fw={500}>
                {count}
              </Text>
            )}
            <Box style={{ flex: 1, minHeight: 0 }}>{grid}</Box>
          </Stack>
        </Group>
      ) : (
        <>
          <Box h={PANE_HEIGHT} mih={360} style={{ borderRadius: 8, overflow: 'hidden' }}>
            <PhotoMap points={points} view={at} onMove={onMove} />
          </Box>
          {count ? (
            // The handle of the sheet stays at the bottom of the screen, above the map.
            <Affix position={{ bottom: 12, left: 12, right: 12 }} zIndex={150}>
              <UnstyledButton
                onClick={() => setSheetOpen(true)}
                p="sm"
                w="100%"
                style={{ borderRadius: 12, background: 'var(--mantine-color-body)', boxShadow: 'var(--mantine-shadow-md)', border: '1px solid var(--mantine-color-default-border)' }}
              >
                <Text size="sm" fw={500} ta="center">
                  {count}
                </Text>
              </UnstyledButton>
            </Affix>
          ) : (
            note
          )}
          <Drawer opened={sheetOpen} onClose={() => setSheetOpen(false)} position="bottom" size="75%" title={count}>
            <Box h="calc(75dvh - 80px)">{grid}</Box>
          </Drawer>
        </>
      )}
    </Stack>
  );
}
