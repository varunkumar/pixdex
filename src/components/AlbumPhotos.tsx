import { usePageTitle } from '../hooks/usePageTitle';
import { Badge, Button, Group, Stack, Tabs, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { IconType } from 'react-icons';
import { TbCalendar, TbStar } from 'react-icons/tb';
import { useNavigate, useParams } from 'react-router-dom';
import { useLastAddress } from '../hooks/useLastAddress';
import { PAGE_SIZES, useListParams } from '../hooks/useListParams';
import { useMe } from '../hooks/useMe';
import { hasWebGpu } from '../mosaic/support';
import { togglePick, usePicks, MAX_PICKS } from '../slideshow/picks';
import { filterPatch, parseAlbumFilter, type AlbumFilter } from '../services/albumFilter';
import { workerApiClient, type PhotoSort } from '../services/api/WorkerApiClient';
import { albumLabel, FAVOURITES_ALBUM } from '../services/favorites';
import { recordAlbum } from '../services/recentAlbums';
import { photoCaption } from '../services/text';
import AlbumFilterChip from './AlbumFilterChip';
import AlbumHero from './AlbumHero';
import BackLink from './BackLink';
import { PeopleTiles, SpeciesTiles } from './AlbumTiles';
import ColumnsToggle from './ColumnsToggle';
import CoverBadge from './CoverBadge';
import ListPagination from './ListPagination';
import PageLoading from './PageLoading';
import PhotoGrid from './PhotoGrid';
import SetCoverButton from './SetCoverButton';
import ShareAlbumModal from './ShareAlbumModal';
import PickBar from './slideshow/PickBar';
import SlideshowMenu from './slideshow/SlideshowMenu';
import SortIcons from './SortIcons';
import { AvatarStack, UserAvatar } from './UserAvatar';

const SORT_OPTIONS: { value: PhotoSort; label: string; icon?: IconType; text?: string }[] = [
  { value: 'rating', label: 'Best rated', icon: TbStar },
  { value: 'date', label: 'Newest first', icon: TbCalendar },
  { value: 'name', label: 'Alphabetical', text: 'A-Z' },
];

const AlbumPhotos = () => {
  const { name = '' } = useParams();
  const albumsList = useLastAddress('/albums');
  const label = albumLabel(name);
  usePageTitle(label);
  const { params, page, size, offset, update } = useListParams();

  const requestedSort = params.get('sort');
  const sort = SORT_OPTIONS.find((o) => o.value === requestedSort)?.value ?? 'rating';
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const me = useMe();
  const [picks, setPicks] = usePicks(me.email ?? '', name);
  // Pick mode is in the address, so pages, filters and Back keep it. It waits for the viewer, whose picks it shows.
  const picking = params.get('pick') === '1' && !me.loading && hasWebGpu();

  // One filter at a time from the URL (people, then known, then species).
  const filter = useMemo(() => parseAlbumFilter(params), [params]);

  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ['album-photos', name, page, size, sort, filter?.kind ?? null, filter?.value ?? null],
    queryFn: () =>
      workerApiClient.searchPage({
        album: name,
        ...(filter?.kind === 'people' && { people: [filter.value] }),
        ...(filter?.kind === 'known' && { known: [filter.value] }),
        ...(filter?.kind === 'species' && { species: filter.value }),
        sort,
        limit: size,
        offset,
      }),
    enabled: name !== '',
    placeholderData: keepPreviousData,
  });

  // For "Go to album": only an album that loaded counts as opened.
  const loaded = data !== undefined;
  useEffect(() => {
    if (loaded && me.email && name !== FAVOURITES_ALBUM) recordAlbum(me.email, name);
  }, [loaded, me.email, name]);

  const { data: contents, isError: contentsError } = useQuery({
    queryKey: ['album-contents', name],
    queryFn: () => workerApiClient.getAlbumContents(name),
    staleTime: 5 * 60 * 1000,
    enabled: name !== '' && data !== undefined,
  });
  const people = contents?.people ?? [];
  const known = contents?.known ?? [];
  const species = contents?.species ?? [];
  const peopleCount = people.length + known.length;
  const requestedTab = params.get('tab');
  const tab =
    (requestedTab === 'people' && peopleCount > 0) || (requestedTab === 'species' && species.length > 0)
      ? requestedTab
      : 'photos';
  const pickFilter = (picked: AlbumFilter) => update({ ...filterPatch(picked), tab: null }, { resetPage: true });
  const chipLabel = !filter
    ? ''
    : filter.kind === 'people'
      ? people.find((p) => p.id === filter.value)
        ? (people.find((p) => p.id === filter.value)?.name ?? 'Unnamed')
        : 'Person'
      : filter.kind === 'known'
        ? (known.find((k) => k.id === filter.value)?.name ?? 'Person')
        : (species.find((s) => s.scientific === filter.value)?.common ?? filter.value);

  // "View all photos of" for a person the user created (canEdit) or a species in this album; never for known, nor
  // before contents load.
  const allPhotosHref =
    filter?.kind === 'people' && people.find((p) => p.id === filter.value)?.canEdit === true
      ? `/people/${encodeURIComponent(filter.value)}`
      : filter?.kind === 'species' && species.some((s) => s.scientific === filter.value)
        ? `/species/${encodeURIComponent(filter.value)}`
        : undefined;

  const { data: summary } = useQuery({
    queryKey: ['album-summary', name],
    queryFn: async () => (await workerApiClient.getAlbumsPage({ limit: 1, name })).albums[0] ?? null,
    enabled: name !== '',
  });
  const coverId = summary?.coverPhotoId;
  // The role comes from the same summary query (GET /albums?name=&limit=1); until it loads, no owner controls show.
  const isOwner = summary?.role === 'owner';
  // With a cover the hero carries the album name and its photo count; the row then counts only filtered results.
  const heroCover = summary?.coverPhotoId ? summary.coverThumbnailUrl : null;
  const [sharing, setSharing] = useState(false);

  const setCover = useMutation({
    mutationFn: (photoId: string) => workerApiClient.setAlbumCover(name, photoId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['album-summary', name] });
      void queryClient.invalidateQueries({ queryKey: ['albums-page'] });
    },
    onError: (e) =>
      notifications.show({ color: 'red', message: e instanceof Error ? e.message : 'Could not set cover' }),
  });

  const onPage = useCallback(
    (p: number, replace?: boolean) => update({ page: p }, { replace }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params]
  );

  return (
    <Stack gap="lg">
      <BackLink to={albumsList}>All albums</BackLink>
      {summary && heroCover && (
        <AlbumHero
          name={name}
          label={label}
          photoCount={summary.photoCount}
          coverPhotoId={summary.coverPhotoId!}
          coverThumbnailUrl={heroCover}
          framing={summary.coverFraming}
          canEdit={isOwner}
        />
      )}
      <Group justify="space-between" align={heroCover ? 'center' : 'baseline'}>
        <Group gap="sm" align="center">
          {!heroCover && <Title order={1} size="h2">{label}</Title>}
          {isOwner && (summary?.sharedWith?.length ?? 0) > 0 && <AvatarStack emails={summary?.sharedWith ?? []} size="md" />}
          {summary?.role === 'viewer' && (
            <Badge
              variant="light"
              color="grape"
              leftSection={summary.ownerEmail ? <UserAvatar email={summary.ownerEmail} size={18} tooltip={false} /> : undefined}
            >
              {summary.ownerEmail ? `Shared by ${summary.ownerEmail}` : 'Shared with you'}
            </Badge>
          )}
          {isOwner && !summary?.virtual && (
            <Button size="xs" variant="light" onClick={() => setSharing(true)}>
              Share
            </Button>
          )}
        </Group>
        <Group gap="md" align="center">
          {data && (!heroCover || filter) && (
            <Text c="dimmed">
              {data.total} {data.total === 1 ? 'photo' : 'photos'}
            </Text>
          )}
          <SortIcons
            label="Sort photos"
            options={SORT_OPTIONS}
            value={sort}
            onChange={(value) => update({ sort: value === 'rating' ? null : value }, { resetPage: true })}
          />
          <ColumnsToggle />
          {!picking && (
            <SlideshowMenu
              album={name}
              photoCount={summary?.photoCount ?? 0}
              hasGps={contents?.hasGps}
              onCreate={() => update({ pick: '1', tab: null })}
            />
          )}
        </Group>
      </Group>
      {contentsError && <Text c="dimmed">Could not load people and species.</Text>}
      {/* A tab change adds a history entry, so arrow keys only move focus; Enter or Space selects. */}
      <Tabs
        value={tab}
        keepMounted={false}
        activateTabWithKeyboard={false}
        onChange={(v) => update({ tab: v === 'photos' ? null : v })}
      >
        {(peopleCount > 0 || species.length > 0) && (
          <Tabs.List mb="lg" aria-label="Album views">
            <Tabs.Tab value="photos">Photos</Tabs.Tab>
            {peopleCount > 0 && <Tabs.Tab value="people">People ({peopleCount})</Tabs.Tab>}
            {species.length > 0 && <Tabs.Tab value="species">Species ({species.length})</Tabs.Tab>}
          </Tabs.List>
        )}
        <Tabs.Panel value="people">
          <PeopleTiles people={people} known={known} onPick={pickFilter} />
        </Tabs.Panel>
        <Tabs.Panel value="species">
          <SpeciesTiles species={species} onPick={pickFilter} />
        </Tabs.Panel>
        <Tabs.Panel value="photos">
          <Stack gap="lg">
            {filter && (
              <AlbumFilterChip
                label={chipLabel}
                kind={filter.kind}
                href={allPhotosHref}
                onClear={() => update(filterPatch(null), { resetPage: true })}
              />
            )}
            {error && <Text c="red">{error instanceof Error ? error.message : 'An error occurred'}</Text>}
            {!data && !error && <PageLoading label="Loading photos" />}
            {data && data.results.length === 0 && (
              <Text c="dimmed">
                {filter
                  ? 'No photos in this album match this filter.'
                  : summary?.virtual
                    ? 'No favourites yet. Select the heart on a photo to add it here.'
                    : 'This album has no photos.'}
              </Text>
            )}
            {data && data.results.length > 0 && (
              <PhotoGrid
                photos={data.results}
                picking={
                  picking
                    ? (photo) => {
                        const hash = photo.thumbnailUrl?.replace('/thumbnails/', '');
                        const at = picks.findIndex((p) => p.id === photo.id);
                        // A photo with no thumbnail cannot show in the slideshow.
                        return hash
                          ? {
                              number: at < 0 ? null : at + 1,
                              full: picks.length >= MAX_PICKS,
                              onToggle: () => setPicks(togglePick(picks, { id: photo.id, hash })),
                            }
                          : undefined;
                      }
                    : undefined
                }
                badges={(photo) =>
                  !picking && isOwner && photo.id === coverId ? <CoverBadge /> : null
                }
                actions={(photo) =>
                  !picking && isOwner && photo.id !== coverId ? (
                    <SetCoverButton
                      label={photoCaption(photo)}
                      loading={setCover.isPending && setCover.variables === photo.id}
                      onClick={() => setCover.mutate(photo.id)}
                    />
                  ) : null
                }
              />
            )}
            {data && (
              <ListPagination
                page={page}
                size={size}
                total={data.total}
                settled={!isPlaceholderData}
                sizes={PAGE_SIZES}
                onPage={onPage}
                onSize={(s) => update({ size: s }, { resetPage: true })}
              />
            )}
          </Stack>
        </Tabs.Panel>
      </Tabs>

      {picking && (
        <PickBar
          picks={picks}
          onChange={setPicks}
          onDone={() => update({ pick: null }, { keepScroll: true })}
          onPlay={() => navigate(`/albums/${encodeURIComponent(name)}/slideshow`, { state: { fromApp: true } })}
        />
      )}

      {sharing && summary && (
        <ShareAlbumModal album={name} sharedWith={summary.sharedWith ?? []} opened onClose={() => setSharing(false)} />
      )}
    </Stack>
  );
};

export default AlbumPhotos;
