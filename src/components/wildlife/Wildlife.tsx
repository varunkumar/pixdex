import { Alert, Button, Group, Loader, Modal, Paper, Select, Stack, Text, TextInput, Title } from '@mantine/core';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useHistoryState } from '../../hooks/useHistoryState';
import { usePageTitle } from '../../hooks/usePageTitle';
import { workerApiClient as api } from '../../services/api/WorkerApiClient';
import { getOriginalUrl } from '../../services/originals';
import { type Cursor, type Sighting, visibleMatches, MIN_CONFIDENCE, groupSpecies, rounds } from './library';
import './wildlife.css';

const Honeycomb = lazy(() => import('./Honeycomb'));

function usePhotos(album: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: ['wildlife', album],
    enabled,
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) => api.wildlife(album, pageParam).then(visibleMatches),
    getNextPageParam: (page) => page.next,
    staleTime: 300000,
  });
}

function Status({ query, empty }: { query: ReturnType<typeof usePhotos>; empty: boolean }) {
  if (query.isError)
    return (
      <Alert color="red">
        Could not load photos.{' '}
        <Button onClick={() => (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}>Retry</Button>
      </Alert>
    );
  if (query.isFetching) return <Loader aria-label="Loading wildlife" />;
  return (
    <>
      {empty && <Text>No matching species in the loaded photos.</Text>}
      {query.hasNextPage && (
        <Button variant="light" onClick={() => query.fetchNextPage()}>
          Load more wildlife
        </Button>
      )}
    </>
  );
}

type Picks = { picked: Sighting[]; toggle: (p: Sighting) => void };
function Picker({ albums, picked, toggle }: { albums: string[] } & Picks) {
  const [album, setAlbum] = useState<string | null>(null);
  const query = usePhotos(album ?? '', !!album);
  const photos = query.data?.pages.flatMap((p) => p.photos) ?? [];
  return (
    <Stack>
      <Select label="Album" placeholder="Choose an album" searchable data={albums} value={album} onChange={setAlbum} />
      <Text>{picked.length} selected across albums</Text>
      {album && (
        <>
          <div className="wild-grid">
            {photos.map((p) => {
              const selected = picked.some((q) => p.id === q.id);
              return (
                <button key={p.id} aria-pressed={selected} onClick={() => toggle(p)}>
                  <img loading="lazy" src={api.thumbnailUrl(p)} alt="" />
                  {selected ? '✓ ' : ''}
                  {p.common}
                </button>
              );
            })}
          </div>
          <Status query={query} empty={!photos.length} />
        </>
      )}
    </Stack>
  );
}

function Species({ list, picked, toggle }: { list: Sighting[] } & Picks) {
  const [photo, setPhoto] = useState(list[0]);
  const chosen = picked.some((p) => p.id === photo.id);
  return (
    <Stack>
      <img
        className="wild-large"
        alt={photo.common}
        key={photo.id}
        src={getOriginalUrl(photo) ?? api.thumbnailUrl(photo)}
        onError={(e) => {
          if (e.currentTarget.getAttribute('src') !== api.thumbnailUrl(photo))
            e.currentTarget.src = api.thumbnailUrl(photo);
        }}
      />
      <Group justify="space-between">
        <Text>{photo.album}</Text>
        <Button variant="light" onClick={() => toggle(photo)}>
          {chosen ? 'Remove from game' : 'Add to game'}
        </Button>
      </Group>
      <div className="wild-strip">
        {list.map((p) => (
          <button key={p.id} title={p.album} aria-pressed={photo.id === p.id} onClick={() => setPhoto(p)}>
            <img loading="lazy" src={api.thumbnailUrl(p)} alt={p.album} />
          </button>
        ))}
      </div>
    </Stack>
  );
}

export default function Wildlife() {
  usePageTitle('Wildlife');
  const [params, setParams] = useSearchParams();
  const album = params.get('album') ?? '',
    search = params.get('q') ?? '';
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === 'q' });
  }
  const names = useQuery({ queryKey: ['albums', 'names'], queryFn: () => api.getAlbums() });
  const query = usePhotos(album);
  const photos = query.data?.pages.flatMap((p) => p.photos) ?? [];
  const groups = groupSpecies(photos).filter(([p]) =>
    (p.common + ' ' + p.scientific).toLowerCase().includes(search.trim().toLowerCase())
  );
  const [picked, setPicked] = useHistoryState<Sighting[]>('wildlife-picks', []);
  const [picker, setPicker] = useState(false);
  const [species, setSpecies] = useState('');
  const [game, setGame] = useState<ReturnType<typeof rounds>>([]);
  const list = groups.find((g) => g[0].scientific === species);
  if (game.length)
    return (
      <Suspense fallback={<Loader />}>
        <Honeycomb game={game} close={() => setGame([])} />
      </Suspense>
    );
  const picks = {
    picked,
    toggle: (p: Sighting) =>
      setPicked((prev) => (prev.some((q) => q.id === p.id) ? prev.filter((q) => q.id !== p.id) : [...prev, p])),
  };
  return (
    <Stack>
      <Group justify="space-between">
        <Title>Explore wildlife</Title>
        {!!names.data?.length && (
          <Button variant="light" onClick={() => setPicker(true)}>
            Choose from albums
          </Button>
        )}
      </Group>
      <Group grow>
        <TextInput
          label="Find a species"
          placeholder="Common or scientific name"
          value={search}
          onChange={(e) => filter('q', e.currentTarget.value)}
        />
        <Select
          label="Filter by album"
          clearable
          searchable
          data={names.data ?? []}
          value={album || null}
          placeholder="All albums"
          onChange={(v) => filter('album', v ?? '')}
        />
      </Group>
      {names.isError && (
        <Alert>
          Could not load albums. <Button onClick={() => names.refetch()}>Retry</Button>
        </Alert>
      )}
      <Text size="sm" c="dimmed">
        {groups.length} species in {photos.length} loaded photos. Matches are model suggestions with at least{' '}
        {MIN_CONFIDENCE * 100}% confidence.
      </Text>
      <div className="wild-grid">
        {groups.map((g) => {
          const p = g[0],
            n = new Set(g.map((s) => s.album)).size;
          return (
            <button key={p.scientific} onClick={() => setSpecies(p.scientific)}>
              <img loading="lazy" src={api.thumbnailUrl(p)} alt="" />
              <strong>{p.common}</strong>
              <small>
                {g.length} photo{g.length === 1 ? '' : 's'} · {n} album{n === 1 ? '' : 's'}
              </small>
            </button>
          );
        })}
      </div>
      <Status query={query} empty={!groups.length} />
      {(picked.length > 0 || groups.length > 0) && (
        <Paper className="wild-bar" withBorder shadow="sm" p="sm">
          <Group justify="space-between">
            <span>{picked.length ? picked.length + ' selected' : 'Random species from these results'}</span>
            {picked.length > 0 && (
              <Button variant="subtle" onClick={() => setPicked([])}>
                Clear picks
              </Button>
            )}
            <Button onClick={() => setGame(rounds(groups.flat(), picked, photos))}>Play Honeycomb</Button>
          </Group>
        </Paper>
      )}
      <Modal opened={picker} onClose={() => setPicker(false)} title="Choose photos" size="xl">
        {picker && <Picker albums={names.data ?? []} {...picks} />}
        <Button mt="md" onClick={() => setPicker(false)}>
          Done
        </Button>
      </Modal>
      <Modal opened={!!list} onClose={() => setSpecies('')} size="xl" title={list && list[0].common + ' · ' + species}>
        {list && <Species list={list} {...picks} />}
      </Modal>
    </Stack>
  );
}
