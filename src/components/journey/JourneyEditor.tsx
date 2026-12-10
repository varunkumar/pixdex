import { Alert, Anchor, Button, Grid, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { addManualStop, placeStop, setCard } from '../../journey/edit';
import { dateSpan, overlayText } from '../../journey/overlay';
import { retryApproxRoutes, ROUTE_RETRY_AFTER, routeAll, type StyleProvider } from '../../journey/services';
import { creditOf } from '../../journey/style';
import { addAlbum, addSpot, buildStops, relink, removeAlbum, spareSpots } from '../../journey/stops';
import { buildTimeline, cardsOf } from '../../journey/timeline';
import { MAX_ALBUMS, type AlbumPlace, type JourneyAlbumPhotos, type JourneyData, type JourneyPhoto, type JourneyStop } from '../../journey/types';
import { TRACKS, type TrackId } from '../../mosaic/music/tracks';
import { thumbUrl } from '../../journey/thumb';
import { useJourney } from '../../journey/useJourney';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import PageLoading from '../PageLoading';
import { AddStopMenu } from './AddStopMenu';
import { AlbumPicker } from './AlbumPicker';
import { CardRow, type CardPhoto } from './CardRow';
import { JourneyStage } from './JourneyStage';
import { JourneyVideo } from './JourneyVideo';
import { ServiceStatus } from './ServiceStatus';
import { StopList } from './StopList';

const hasPos = (s: JourneyStop) => s.lat !== null && s.lon !== null;
/** Legs that need a route: no line yet and both ends placed. */
const unrouted = (d: JourneyData) =>
  d.legs.flatMap((l, i) => (!l.line.length && hasPos(d.stops[i]) && d.stops[i + 1] && hasPos(d.stops[i + 1]) ? [`${d.stops[i].id}>${d.stops[i + 1].id}:${l.mode}`] : []));

/** The journey editor: albums, stops, legs, look, and the stage that plays it. Each change saves (debounced). */
export default function JourneyEditor() {
  const { id = '' } = useParams();
  const { body, hiddenAlbums, setHiddenAlbums, error, save, update, saveNow } = useJourney(id);
  const [photos, setPhotos] = useState<Map<string, JourneyAlbumPhotos>>(new Map());
  const [extraUrls, setExtraUrls] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [provider, setProvider] = useState<StyleProvider | null>(null);
  const [searchDown, setSearchDown] = useState(false);
  const [track, setTrack] = useState<TrackId | null>(TRACKS[0].id);
  const toAdd = useRef(new Set<string>());
  const asked = useRef(new Set<string>());

  const editData = useCallback(
    (fn: (d: JourneyData) => JourneyData) =>
      update((b) => {
        const data = fn(b.data);
        return data === b.data ? b : { ...b, data };
      }),
    [update]
  );
  const allNames = useQuery({ queryKey: ['albums', 'names'], queryFn: () => workerApiClient.getAlbums() });

  // Photos of the visible albums: one call for all the albums that are not loaded yet.
  const visible = useMemo(() => (body ? body.albums.filter((a) => !hiddenAlbums.includes(a)) : []), [body, hiddenAlbums]);
  const missingKey = visible.filter((a) => !photos.has(a)).join('\n');
  useEffect(() => {
    const names = missingKey ? missingKey.split('\n').filter((n) => !asked.current.has(n)) : [];
    if (!names.length) return;
    names.forEach((n) => asked.current.add(n));
    workerApiClient.getJourneyPhotos(names).then(
      (list) => setPhotos((m) => new Map([...m, ...list.map((a) => [a.name, a] as const)])),
      () => {
        names.forEach((n) => asked.current.delete(n));
        notifications.show({ color: 'red', message: 'Could not load the album photos.' });
      }
    );
  }, [missingKey]);

  // Every loaded photo by id: the times of the stops, and the photos of the cards.
  const byId = useMemo(() => {
    const m = new Map<string, JourneyPhoto>();
    photos.forEach((a) => [...a.gps, ...a.top].forEach((p) => m.set(p.id, p)));
    return m;
  }, [photos]);
  // First open: build the stops once all album photos are here. Later adds merge the new album's stops.
  const ready = visible.every((a) => photos.has(a));
  useEffect(() => {
    if (!body || !ready) return;
    if (!body.data.stops.length && visible.length) {
      const stops = buildStops(visible.map((a) => photos.get(a)!));
      editData((d) => ({ ...d, stops, legs: relink(d, stops) }));
      toAdd.current.clear();
      return;
    }
    for (const name of [...toAdd.current]) {
      const album = photos.get(name);
      if (!album) continue;
      toAdd.current.delete(name);
      editData((d) => addAlbum(d, album, byId));
    }
  }, [body, ready, visible, photos, byId, editData]);

  // Routes: legs with no line are fetched one at a time. A result is kept only if its leg did not change meanwhile.
  const pending = body ? unrouted(body.data) : [];
  const pendingKey = pending.join(',');
  const routed = useRef('');
  useEffect(() => {
    if (!body || !pendingKey || routed.current === pendingKey) return;
    routed.current = pendingKey;
    const ids = body.data.stops.map((s) => s.id);
    void routeAll(body.data, (i, leg) =>
      editData((d) => {
        const same = d.stops[i]?.id === ids[i] && d.stops[i + 1]?.id === ids[i + 1] && d.legs[i] && !d.legs[i].line.length && d.legs[i].mode === leg.mode;
        return same ? { ...d, legs: d.legs.map((l, k) => (k === i ? leg : l)) } : d;
      })
    );
    // Only a new set of legs to route starts a run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  // Approximate routes: tried again in the background after 30 s, 2 min and 10 min. A road route replaces the line.
  const approxKey = body ? body.data.legs.flatMap((l, i) => (l.approx && l.line.length ? [`${body.data.stops[i]?.id}>${body.data.stops[i + 1]?.id}:${l.mode}`] : [])).join(',') : '';
  const latest = useRef<JourneyData | null>(null);
  useEffect(() => {
    latest.current = body?.data ?? null;
  });
  // The tries of each approximate leg, so a change to the other legs does not start its tries again.
  const routeTries = useRef(new Map<string, number>());
  useEffect(() => {
    if (!approxKey) return;
    const keys = approxKey.split(',');
    const tries = routeTries.current;
    let stopped = false;
    let timer = 0;
    const next = (n: number) => {
      if (n >= ROUTE_RETRY_AFTER.length) return;
      timer = window.setTimeout(async () => {
        const d = latest.current;
        if (!d || stopped) return;
        const ids = d.stops.map((s) => s.id);
        await retryApproxRoutes(d, (i, leg) => {
          if (stopped) return;
          editData((now) => {
            const same = now.stops[i]?.id === ids[i] && now.stops[i + 1]?.id === ids[i + 1] && now.legs[i]?.approx && now.legs[i].mode === leg.mode;
            return same ? { ...now, legs: now.legs.map((l, k) => (k === i ? leg : l)) } : now;
          });
        });
        for (const k of keys) tries.set(k, (tries.get(k) ?? 0) + 1);
        if (!stopped) next(n + 1);
      }, ROUTE_RETRY_AFTER[n]);
    };
    next(Math.min(...keys.map((k) => tries.get(k) ?? 0)));
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [approxKey, editData]);

  const urls = useMemo(() => {
    const out: Record<string, string> = { ...extraUrls };
    photos.forEach((a) => [...a.gps, ...a.top].forEach((p) => (out[p.id] = thumbUrl(p.contentHash))));
    return out;
  }, [photos, extraUrls]);
  const addUrls = useCallback((list: { id: string; url: string }[]) => {
    setExtraUrls((u) => (list.every((c) => u[c.id] === c.url) ? u : { ...u, ...Object.fromEntries(list.map((c) => [c.id, c.url])) }));
  }, []);

  // A pick that is not among the loaded photos (a manual pick from deeper in an album): one photo read each, once.
  const fetched = useRef(new Set<string>());
  const lostKey = body && ready ? body.data.stops.flatMap((s) => s.picks.map((p) => p.photoId)).filter((pid) => !urls[pid]).join(',') : '';
  useEffect(() => {
    if (!lostKey) return;
    for (const pid of lostKey.split(',').filter((id) => !fetched.current.has(id))) {
      fetched.current.add(pid);
      workerApiClient.getPhoto(pid).then(
        (p) => {
          const url = p.thumbnailUrl ? workerApiClient.thumbnailUrl(p) : p.contentHash ? thumbUrl(p.contentHash) : null;
          if (url) addUrls([{ id: pid, url }]);
        },
        () => undefined
      );
    }
  }, [lostKey, addUrls]);

  const timeline = useMemo(() => (body ? buildTimeline(body.data) : null), [body]);
  // One object for each change of the picks, so the stage and the video do not load their images again.
  const stops = body?.data.stops;
  const stagePhotos = useMemo(() => {
    const m: Record<string, string> = {};
    stops?.forEach((s) => s.picks.forEach((p) => urls[p.photoId] && (m[p.photoId] = urls[p.photoId])));
    return m;
  }, [stops, urls]);
  // The GPS spots of the visible albums that are not stops yet, for "Add stop".
  const spots = useMemo(
    () => (stops ? spareSpots(stops, visible.flatMap((a) => photos.get(a) ?? [])) : []),
    [stops, visible, photos]
  );
  // The dates of the picked photos: the line under the title, and the days on the closing card.
  const span = useMemo(() => {
    const times = (stops ?? []).flatMap((s) => s.picks.map((p) => byId.get(p.photoId)?.dateTime ?? null)).filter((t): t is string => t !== null);
    return dateSpan(times);
  }, [stops, byId]);
  // The picked photos, in stop order: the opening card shows one of them.
  const cardPhotos = useMemo<CardPhoto[]>(
    () =>
      (stops ?? []).flatMap((s, i) =>
        s.picks.map((p) => {
          const hash = byId.get(p.photoId)?.contentHash;
          return { id: p.photoId, url: urls[p.photoId] ?? (hash ? thumbUrl(hash) : ''), label: `stop ${i + 1}` };
        })
      ),
    [stops, byId, urls]
  );
  if (error) return <Alert color="red">Could not load the journey.</Alert>;
  if (!body || !timeline) return <PageLoading label="Loading the journey" />;

  const full = body.albums.length >= MAX_ALBUMS;
  const checked = [...body.albums].sort((a, b) => (photos.get(a)?.date ?? '￿').localeCompare(photos.get(b)?.date ?? '￿'));
  const approx = body.data.legs.filter((l) => l.approx && l.line.length).length;
  const cards = cardsOf(body.data);
  const cardText = overlayText(body.data, body.title, span.sub, { days: span.days });

  const setAlbum = (name: string, on: boolean) => {
    if (on) {
      if (full) return;
      toAdd.current.add(name);
      update((b) => ({ ...b, albums: [...b.albums, name] }));
    } else {
      toAdd.current.delete(name);
      update((b) => ({ ...b, albums: b.albums.filter((a) => a !== name), data: removeAlbum(b.data, name) }));
      setHiddenAlbums((h) => h.filter((a) => a !== name));
    }
  };
  const onPlace = (stop: JourneyStop, place: AlbumPlace, alsoOnAlbum: boolean) => {
    editData((d) => placeStop(d, stop.id, place));
    if (alsoOnAlbum && stop.album) {
      workerApiClient.setAlbumPlace(stop.album, place).catch(() => notifications.show({ color: 'red', message: 'Could not save the place on the album.' }));
    }
  };

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Anchor component={Link} to="/journeys" size="sm">
          ← Journeys
        </Anchor>
        <Text size="xs" c={save === 'failed' ? 'red' : 'dimmed'}>
          {save === 'saved' ? 'Saved' : save === 'pending' ? 'Saving…' : 'Not saved. It tries again on the next change.'}
        </Text>
      </Group>
      {hiddenAlbums.map((a) => (
        <Alert key={a} color="yellow" p="xs">
          <Group justify="space-between">
            <Text size="sm">Album {a} is no longer visible. Its photos are not shown.</Text>
            <Button size="compact-xs" variant="light" onClick={() => setAlbum(a, false)}>
              Remove from journey
            </Button>
          </Group>
        </Alert>
      ))}
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, md: 'content' }}>
          <Stack gap="xs" maw={360} style={{ position: 'sticky', top: 16 }}>
            <JourneyStage
              data={body.data}
              title={body.title}
              sub={span.sub}
              days={span.days}
              photos={stagePhotos}
              track={track}
              onTrack={setTrack}
              onLook={(look) => editData((d) => ({ ...d, look }))}
              onPace={(pace) => editData((d) => ({ ...d, pace }))}
              onPlay={() => void saveNow()}
              onProvider={setProvider}
            />
            <ServiceStatus map={provider} approx={approx} searchDown={searchDown} />
            {body.data.stops.length <= 10 && (
              <JourneyVideo
                data={body.data}
                title={body.title}
                sub={span.sub}
                days={span.days}
                credit={creditOf(provider ?? 'plain')}
                track={track}
                photos={stagePhotos}
                onStart={() => void saveNow()}
              />
            )}
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 'auto' }}>
          <Stack gap="lg">
            <TextInput label="Title" value={body.title} onChange={(e) => { const title = e.currentTarget.value; update((b) => ({ ...b, title })); }} />
            <Stack gap={6}>
              <Title order={2} size="h5">
                Albums
              </Title>
              <AlbumPicker
                albums={checked}
                names={allNames.data ?? []}
                loaded={photos}
                max={MAX_ALBUMS}
                onAdd={(a) => setAlbum(a, true)}
                onRemove={(a) => setAlbum(a, false)}
              />
            </Stack>
            <Stack gap={6}>
              <Group justify="space-between">
                <Title order={2} size="h5">
                  Stops
                </Title>
                {body.data.stops.length < 10 && (
                  <AddStopMenu
                    spots={spots}
                    urls={urls}
                    onSpot={(spot) => editData((d) => addSpot(d, spot, byId))}
                    onEmpty={() => editData((d) => addManualStop(d, selected))}
                  />
                )}
              </Group>
              {body.data.stops.length > 10 && <Alert color="yellow" p="xs">More than 10 stops. Remove stops to make a video.</Alert>}
              <CardRow which="open" card={cards.open} title={body.title} sub={span.sub} stats={cardText.stats} photos={cardPhotos} onChange={(patch) => editData((d) => setCard(d, 'open', patch))} />
              <StopList
                data={body.data}
                albums={visible.flatMap((a) => photos.get(a) ?? [])}
                urls={urls}
                selected={selected}
                onSelect={setSelected}
                onChange={editData}
                onPlace={onPlace}
                onSearchDown={setSearchDown}
                onPhotos={addUrls}
              />
              <CardRow which="close" card={cards.close} title={body.title} sub="" stats={cardText.closeStats} photos={[]} onChange={(patch) => editData((d) => setCard(d, 'close', patch))} />
            </Stack>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
