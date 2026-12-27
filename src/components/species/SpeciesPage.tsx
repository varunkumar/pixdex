import { ActionIcon, Button, Group, Paper, Stack, Text, Title, Tooltip } from '@mantine/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import type { IconType } from 'react-icons';
import { TbCalendar, TbHexagons, TbStar } from 'react-icons/tb';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useHistoryState } from '../../hooks/useHistoryState';
import { useLastAddress, useRememberAddress } from '../../hooks/useLastAddress';
import { PAGE_SIZES, useListParams } from '../../hooks/useListParams';
import { usePageTitle } from '../../hooks/usePageTitle';
import { hasWebGl } from '../../mosaic/support';
import { workerApiClient, type PhotoSort } from '../../services/api/WorkerApiClient';
import { refreshSpecies, speciesError } from '../../services/speciesKeys';
import { photoCaption } from '../../services/text';
import type { SpeciesChoice } from '../../types/api';
import BackLink from '../BackLink';
import ColumnsToggle from '../ColumnsToggle';
import CoverBadge from '../CoverBadge';
import InlineConfirm from '../InlineConfirm';
import ListPagination from '../ListPagination';
import PageLoading from '../PageLoading';
import PhotoGrid from '../PhotoGrid';
import SetCoverButton from '../SetCoverButton';
import SortIcons from '../SortIcons';
import SpeciesCover from './SpeciesCover';
import SpeciesCoverEditor from './SpeciesCoverEditor';
import SpeciesPicker from './SpeciesPicker';

const SORT_OPTIONS: { value: PhotoSort; label: string; icon?: IconType; text?: string }[] = [
  { value: 'date', label: 'Newest first', icon: TbCalendar },
  { value: 'rating', label: 'Best rated', icon: TbStar },
  { value: 'name', label: 'Alphabetical', text: 'A-Z' },
];

/** The game needs photos from two albums, to have a choice of albums. */
const GAME_MIN_ALBUMS = 2;

/** One species: its cover, sorted photos, and for an album owner the bulk change of species. Like the person page. */
const SpeciesPage = () => {
  useRememberAddress();
  const speciesList = useLastAddress('/species');
  const { name = '' } = useParams();
  const queryClient = useQueryClient();
  const { params, page, size, offset, update } = useListParams();
  const sort = SORT_OPTIONS.find((o) => o.value === params.get('sort'))?.value ?? 'date';
  // Kept with the history entry, like the review ticks: opening a photo and going back keeps the selection.
  const [selected, setSelected] = useHistoryState<string[]>(`species-selected:${name}`, []);
  const [selecting, setSelecting] = useHistoryState<boolean>(`species-selecting:${name}`, false);
  const [changing, setChanging] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [repositioning, setRepositioning] = useState(false);
  const navigate = useNavigate();

  const info = useQuery({
    queryKey: ['species', 'one', name],
    queryFn: () => workerApiClient.getSpecies(name),
    enabled: name !== '',
    retry: (count, err) => (err as { status?: number }).status !== 404 && count < 2,
  });
  const species = info.data;
  usePageTitle(species?.common);
  const notFound = (info.error as { status?: number } | null)?.status === 404;

  const photoQuery = useQuery({
    queryKey: ['species-photos', name, size, offset, sort],
    queryFn: () => workerApiClient.searchPage({ species: name, sort, limit: size, offset }),
    enabled: name !== '' && !notFound,
    placeholderData: keepPreviousData,
  });
  const photos = photoQuery.data?.results;
  const onPage = useCallback((p: number, replace?: boolean) => update({ page: p }, { replace }), [update]);

  const setCover = useMutation({
    mutationFn: (photoId: string) => workerApiClient.setSpeciesCover(name, photoId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['species'] }),
  });
  const change = useMutation({
    // Only this page's species changes: a photo with other species keeps them.
    mutationFn: (to: SpeciesChoice | null) => workerApiClient.setPhotoSpecies(selected, to, name),
    onSuccess: () => {
      setSelected([]);
      setChanging(false);
      setConfirming(false);
      refreshSpecies(queryClient);
    },
  });

  const remove = useMutation({
    mutationFn: () => workerApiClient.removeSpecies(name),
    onSuccess: () => {
      refreshSpecies(queryClient);
      navigate(speciesList);
    },
  });

  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
    setChanging(false);
    setConfirming(false);
    change.reset();
  };

  return (
    <Stack gap="lg">
      <BackLink to={speciesList}>All species</BackLink>
      {notFound && (
        <Title order={1} fz="md" fw={400} c="dimmed">
          This species was not found.
        </Title>
      )}
      {info.isError && !notFound && <Text c="red">Could not load this species.</Text>}
      {species && (
        <Group justify="space-between" align="center">
          <Group gap="md" wrap="nowrap">
            <SpeciesCover cover={species.cover} size={72} />
            <Stack gap={0}>
              <Title order={1} size="h2">
                {species.common}
              </Title>
              <Text size="sm" c="dimmed">
                <i>{species.scientific}</i>
                {' · '}
                {species.photoCount} {species.photoCount === 1 ? 'photo' : 'photos'}
              </Text>
            </Stack>
          </Group>
          <Group gap="xs" ml="auto" wrap="nowrap">
            {species.albumCount >= GAME_MIN_ALBUMS && hasWebGl() && (
              <Tooltip label="Play Honeycomb">
                <ActionIcon
                  component={Link}
                  to={`/species/${encodeURIComponent(species.scientific)}/honeycomb`}
                  state={{ fromApp: true }}
                  size="lg"
                  variant="light"
                  aria-label="Play Honeycomb"
                >
                  <TbHexagons size={20} />
                </ActionIcon>
              </Tooltip>
            )}
            {!selecting && !removing && !repositioning && (
              <Button size="xs" variant="light" onClick={() => setRepositioning(true)}>
                Reposition
              </Button>
            )}
            {species.canEdit && !selecting && (
              <Button size="xs" variant="light" onClick={() => setSelecting(true)}>
                Select photos
              </Button>
            )}
            {species.canEdit && !selecting && !removing && (
              <Button size="xs" variant="light" color="red" onClick={() => setRemoving(true)}>
                Remove species
              </Button>
            )}
          </Group>
        </Group>
      )}

      {species && repositioning && (
        <SpeciesCoverEditor
          scientific={species.scientific}
          cover={species.cover}
          label={species.common}
          onDone={() => setRepositioning(false)}
        />
      )}

      {species?.canEdit && removing && (
        <Paper withBorder p="sm">
          <InlineConfirm
            message={`Remove this species from all ${species.photoCount} ${species.photoCount === 1 ? 'photo' : 'photos'}?`}
            confirmLabel="Confirm"
            loading={remove.isPending}
            onConfirm={() => remove.mutate()}
            onCancel={() => {
              setRemoving(false);
              remove.reset();
            }}
          />
          {remove.error != null && (
            <Text size="xs" c="red" role="alert">
              {speciesError(remove.error)}
            </Text>
          )}
        </Paper>
      )}

      {species?.canEdit && selecting && (
        <Paper withBorder p="sm">
          <Stack gap="xs">
            <Group gap="xs">
              <Text size="sm">{selected.length} selected</Text>
              <Button
                size="xs"
                variant="light"
                disabled={!photos || photos.length === 0 || change.isPending}
                onClick={() => setSelected(photos?.map((p) => p.id) ?? [])}
              >
                Select all
              </Button>
              <Button size="xs" variant="light" disabled={selected.length === 0 || change.isPending} onClick={() => setChanging((v) => !v)}>
                Change species
              </Button>
              <Button
                size="xs"
                variant="light"
                color="red"
                disabled={selected.length === 0 || change.isPending}
                onClick={() => setConfirming(true)}
              >
                Remove from photos
              </Button>
              <Button size="xs" variant="subtle" onClick={stopSelecting}>
                Done
              </Button>
            </Group>
            {changing && <SpeciesPicker disabled={change.isPending} onPick={(s) => change.mutate(s)} />}
            {confirming && (
              <InlineConfirm
                message={`Remove this species from ${selected.length} ${selected.length === 1 ? 'photo' : 'photos'}?`}
                confirmLabel="Confirm"
                loading={change.isPending}
                onConfirm={() => change.mutate(null)}
                onCancel={() => setConfirming(false)}
              />
            )}
            {change.error != null && (
              <Text size="xs" c="red" role="alert">
                {speciesError(change.error)}
              </Text>
            )}
          </Stack>
        </Paper>
      )}

      {photoQuery.error && <Text c="red">Could not load photos.</Text>}
      {!photos && !photoQuery.error && !notFound && <PageLoading label="Loading photos" />}
      {photos && photos.length === 0 && <Text c="dimmed">No photos for this species.</Text>}
      {species && (
        <Group gap="xs" justify="flex-end">
          <SortIcons
            label="Sort photos"
            options={SORT_OPTIONS}
            value={sort}
            onChange={(value) => update({ sort: value === 'date' ? null : value }, { resetPage: true })}
          />
          <ColumnsToggle />
        </Group>
      )}
      {photos && photos.length > 0 && (
        <PhotoGrid
          photos={photos}
          showAlbum
          badges={(photo) => (species?.cover.photoId === photo.id ? <CoverBadge /> : null)}
          actions={(photo) =>
            !selecting && species?.cover.photoId !== photo.id ? (
              <SetCoverButton
                label={photoCaption(photo)}
                loading={setCover.isPending && setCover.variables === photo.id}
                onClick={() => setCover.mutate(photo.id)}
              />
            ) : null
          }
          picking={
            selecting
              ? (photo) =>
                  photo.canEdit
                    ? {
                        number: selected.includes(photo.id) ? selected.indexOf(photo.id) + 1 : null,
                        full: false,
                        onToggle: () => toggle(photo.id),
                      }
                    : undefined
              : undefined
          }
        />
      )}
      {photoQuery.data && (
        <ListPagination
          page={page}
          size={size}
          total={photoQuery.data.total}
          settled={!photoQuery.isPlaceholderData}
          sizes={PAGE_SIZES}
          onPage={onPage}
          onSize={(s) => update({ size: s }, { resetPage: true })}
        />
      )}
    </Stack>
  );
};

export default SpeciesPage;
