import { Button, Group, Loader, Stack, Text, VisuallyHidden } from '@mantine/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { MdClose, MdDownload, MdPhotoCamera } from 'react-icons/md';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useHistoryState } from '../../hooks/useHistoryState';
import { useMe } from '../../hooks/useMe';
import { usePageTitle } from '../../hooks/usePageTitle';
import { boardFor } from '../../mosaic/board';
import { fileName, PICTURE_PX, saveBlob, takePicture } from '../../mosaic/capture';
import { createComposer } from '../../mosaic/music/composer';
import { createSoundtrack, type Soundtrack } from '../../mosaic/music/soundtrack';
import { createPlayer, type PlayerState } from '../../mosaic/player';
import {
  deleteSaved,
  listSaved,
  readSaved,
  REGENERATE_AFTER_MS,
  writeSaved,
  type SavedMosaic,
} from '../../mosaic/saved';
import { readShow, writeShow, type ShowSettings } from '../../mosaic/settings';
import { hasWebGpu, videoChoice, type VideoChoice } from '../../mosaic/support';
import { faceOf, HOLD_MS, momentAt } from '../../mosaic/timeline';
import { removeVideoFiles } from '../../mosaic/videoStore';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { personOptions } from '../../services/peopleKeys';
import type { PersonSummary } from '../../types/api';
import FaceTile from '../FaceTile';
import { Control, MosaicToolbar } from './MosaicControls';
import MosaicStage, { type Picked, type StageHandle } from './MosaicStage';
import PlayerBar from './PlayerBar';
import SavedList from './SavedList';
import ShowControls from './ShowControls';
import TileCard from './TileCard';
import { useFullView } from './useFullView';
import VideoProgress, { type VideoJob } from './VideoProgress';

/** The person of the page and the people they can add. */
const MAX_ADDED = 3;
/** How often the page looks if "Regenerate" can show. */
const CLOCK_MS = 30_000;
/** The time left shows after this much time and share of the frames: before that, the estimate jumps. */
const ESTIMATE_AFTER_MS = 1500;
const ESTIMATE_AFTER_SHARE = 0.05;
/** The wait after each video frame on a phone or tablet. It makes the work slower, and gentler on memory. */
const PHONE_PAUSE_MS = 25;
const pauseForPhone = () => new Promise<void>((done) => window.setTimeout(done, PHONE_PAUSE_MS));
/** A touch screen as the main pointer: a phone or a tablet. */
const isPhone = () => window.matchMedia('(pointer: coarse)').matches;
const videoFile = (file: { blob: Blob; name: string }) => new File([file.blob], file.name, { type: 'video/mp4' });

type Mosaic = SavedMosaic & { ids: string[] };
type Failure = 'pictures' | 'device';

const FAILURES: Record<Failure, string> = {
  device: 'The mosaic cannot show on this device.',
  pictures: 'The photos did not load.',
};
const TOO_MANY = 'Too many requests. Try again in one minute.';
const isLimited = (error: unknown) => (error as { status?: number } | null)?.status === 429;

/** A new list from the server, saved in this browser for a known viewer. */
async function makeMosaic(viewer: string | null, ids: string[]): Promise<Mosaic> {
  const photos = await workerApiClient.getMosaicPhotos(ids);
  const saved = viewer ? writeSaved(viewer, ids, photos, Date.now()) : { photos, savedAt: Date.now() };
  return { ...saved, ids };
}

/** A message in the middle of the dark page. */
const Notice = ({ children, onRetry, retrying }: { children: ReactNode; onRetry?: () => void; retrying?: boolean }) => (
  <Stack className="pdx-mosaic-notice" align="center" justify="center">
    <Text role="alert">{children}</Text>
    {onRetry && (
      <Button onClick={onRetry} loading={retrying}>
        Retry
      </Button>
    )}
  </Stack>
);

const selectFace = (s: PlayerState) => faceOf(momentAt(s.t, s.faces, s.holds));
const NO_CHOICES: ShowSettings = { track: null, holds: {} };
/** The time of each face: the faces of a show are places in the list of people. */
const holdsFor = (people: PersonSummary[], settings: ShowSettings) => people.map((p) => settings.holds[p.id] ?? HOLD_MS);

/** The running show: it exists from the first photo list until the page closes or fails. */
function MosaicShow(props: {
  mosaic: Mosaic;
  people: PersonSummary[];
  nameOf: (id: string) => string;
  toolbar: Parameters<typeof MosaicToolbar>[0];
  fixed: string;
  /** Null if the viewer is not known: then nothing is saved. */
  viewer: string | null;
  onRemove: (id: string) => void;
  onError: (kind: Failure) => void;
}) {
  const { mosaic, people, nameOf, fixed, viewer } = props;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Named by the page person: another saved group starts from the beginning.
  const [timeBefore, setTime] = useHistoryState(`mosaic-time:${fixed}`, 0);
  const [pausedBefore, setPaused] = useHistoryState(`mosaic-paused:${fixed}`, false);
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // The people and photos change together, one step after the face has its new place in the list.
  const [cast, setCast] = useState({ people, photos: mosaic.photos });
  const indexOf = (list: PersonSummary[], id: string) => Math.max(0, list.findIndex((p) => p.id === id));
  const peopleKey = people.map((p) => p.id).join(',');
  /** The music and the time for each person, saved for these people. */
  const [settings, setSettings] = useState(() => (viewer && readShow(viewer, peopleKey.split(','))) || NO_CHOICES);
  const [player] = useState(() =>
    createPlayer({ faces: people.length, t: timeBefore, paused: pausedBefore, reduced, holds: holdsFor(people, settings) })
  );
  // Reduced motion has no timed show, so no music.
  const track = reduced ? null : settings.track;
  const soundtrack = useRef<Soundtrack | null>(null);
  useEffect(() => {
    const made = createSoundtrack(player);
    soundtrack.current = made;
    return () => made.destroy();
  }, [player]);
  useEffect(() => soundtrack.current!.setTrack(track), [track, player]);

  const choose = (next: ShowSettings) => {
    // In the tap itself: a browser allows sound only then.
    soundtrack.current!.setTrack(next.track);
    player.setHolds(holdsFor(cast.people, next), Date.now());
    setSettings(next);
    if (viewer) writeShow(viewer, peopleKey.split(','), next, Date.now());
  };

  // A known set of people brings its choices. A new set keeps the current ones.
  const [settingsFor, setSettingsFor] = useState(peopleKey);
  if (settingsFor !== peopleKey) {
    setSettingsFor(peopleKey);
    const known = viewer && readShow(viewer, peopleKey.split(','));
    if (known) setSettings(known);
  }
  useEffect(() => {
    const chosen = settings.track !== null || holdsFor(people, settings).some((ms) => ms !== HOLD_MS);
    if (viewer && chosen && !readShow(viewer, peopleKey.split(',')))
      writeShow(viewer, peopleKey.split(','), settings, Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for a new set of people; `choose` saves each change
  }, [peopleKey]);
  // Only the parts that change the controls: the time changes in each frame.
  const face = useSyncExternalStore(player.subscribe, () => selectFace(player.get()));
  const paused = useSyncExternalStore(player.subscribe, () => player.get().paused);
  const started = useSyncExternalStore(player.subscribe, () => player.get().started);
  const [picked, setPicked] = useState<Picked | null>(null);
  const stage = useRef<StageHandle>(null);
  const showElement = useRef<HTMLDivElement>(null);
  const view = useFullView(showElement);
  /** Every photo and portrait is on screen, so the mosaic can be saved. */
  const [complete, setComplete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failedExport, setFailedExport] = useState<string | null>(null);
  const [cover] = useState(() => {
    if (timeBefore > 0) return null;
    const size = boardFor(window.innerWidth, window.innerHeight).size;
    return { face: { ...people[0].cover!, personName: null }, size };
  });

  const current = cast.people[face] ?? cast.people[0];

  useLayoutEffect(() => {
    const holds = holdsFor(people, settings);
    if (cast.people === people && cast.photos === mosaic.photos) return player.setHolds(holds, Date.now());
    player.setFaces(people.length, indexOf(people, current.id), Date.now(), holds);
    // The stage draws in the next frame, after React has the new list.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCast({ people, photos: mosaic.photos });
  }, [people, mosaic.photos, cast, current.id, player, settings]);

  // Back restores the time and the pause.
  useEffect(() => {
    setPaused(paused);
    setTime(player.get().t);
  }, [paused, player, setPaused, setTime]);

  const savePicture = async () => {
    const t = player.get().t;
    setFailedExport(null);
    setSaving(true);
    try {
      const source = stage.current?.frames(PICTURE_PX);
      if (source) saveBlob(await takePicture(source, t), fileName('png', new Date()));
    } catch {
      setFailedExport('Could not save the picture.');
    } finally {
      setSaving(false);
    }
  };

  // A saved video of an earlier visit can still be in browser storage.
  useEffect(() => void removeVideoFiles(), []);
  const [choice, setChoice] = useState<VideoChoice | null>(null);
  useEffect(() => {
    let closed = false;
    void videoChoice().then((found) => {
      if (!closed) setChoice(found);
    });
    return () => {
      closed = true;
    };
  }, []);
  /** The video that is made now, or the one that was just saved. */
  const [video, setVideo] = useState<VideoJob | null>(null);
  const making = video !== null && video.stage !== 'saved';
  const job = useRef<AbortController | null>(null);
  const cancelVideo = useCallback(() => {
    job.current?.abort();
    job.current = null;
    // The message of a saved video stays.
    setVideo((now) => (now?.stage === 'saved' ? now : null));
  }, []);
  // A video belongs to the choices, people and photos that it started with. Close ends it too.
  const timesKey = holdsFor(people, settings).join();
  useEffect(() => cancelVideo, [peopleKey, mosaic.photos, track, timesKey, cancelVideo]);

  const downloadVideo = async (chosen: VideoChoice) => {
    const abort = new AbortController();
    job.current = abort;
    setFailedExport(null);
    setVideo({ stage: 'preparing', percent: 0, left: null });
    const show = (next: VideoJob) => {
      if (!abort.signal.aborted) setVideo(next);
    };
    /** When the first frame was ready, and its share. */
    let first: { at: number; share: number } | null = null;
    let made: VideoJob['file'];
    try {
      // The video library loads only now.
      const { makeVideo } = await import('../../mosaic/video');
      abort.signal.throwIfAborted();
      const source = stage.current?.frames(chosen.size, !reduced);
      if (!source) return;
      const faces = cast.people.length;
      const { holds } = player.get();
      const { blob, silent } = await makeVideo({
        source,
        faces,
        holds,
        sound:
          track === null
            ? undefined
            : async () => {
                show({ stage: 'music', percent: 0, left: null });
                const composer = createComposer();
                try {
                  return await composer.show(track, faces, holds);
                } finally {
                  composer.close();
                }
              },
        choice: chosen,
        signal: abort.signal,
        pause: isPhone() ? pauseForPhone : undefined,
        onProgress: (share) => {
          if (share >= 1) return show({ stage: 'saving', percent: 100, left: null });
          const at = performance.now();
          first ??= { at, share };
          const known = at - first.at >= ESTIMATE_AFTER_MS && share - first.share >= ESTIMATE_AFTER_SHARE;
          const left = known ? Math.max(1, Math.round(((at - first.at) * (1 - share)) / (share - first.share) / 1000)) : null;
          show({ stage: 'frames', percent: Math.floor(share * 100), left });
        },
      });
      if (abort.signal.aborted) return;
      const name = fileName('mp4', new Date());
      // A computer saves at once. A phone waits for a tap on the panel.
      if (!isPhone()) saveBlob(blob, name);
      made = { blob, name, started: !isPhone() };
      if (silent) setFailedExport('The video has no sound. This browser cannot encode it.');
    } catch {
      if (!abort.signal.aborted) setFailedExport('Could not make the video.');
    } finally {
      if (job.current === abort) {
        job.current = null;
        setVideo(made ? { stage: 'saved', percent: 100, left: null, file: made } : null);
      }
    }
  };

  const shareVideo = async (file: { blob: Blob; name: string }) => {
    setFailedExport(null);
    try {
      await navigator.share({ files: [videoFile(file)] });
    } catch (error) {
      // The viewer closed the sheet: that is not a failure.
      if ((error as Error).name !== 'AbortError') setFailedExport('Could not share the video. Select Download.');
    }
  };
  const ready = video?.file;
  const canShare = ready !== undefined && (navigator.canShare?.({ files: [videoFile(ready)] }) ?? false);

  const open = async (id: string) => {
    setTime(player.get().t);
    // With the photo data ready, the card picture can grow into the photo page.
    await queryClient.prefetchQuery({ queryKey: ['photo', id], queryFn: () => workerApiClient.getPhoto(id) });
    navigate(`/photos/${id}`, { state: { mosaic: true }, viewTransition: true });
  };

  const name = nameOf(current.id);

  // On the window: the focus can be on the dialog, outside this component.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (picked || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as Element;
      // Escape leaves the full screen first. A list has closed itself by now.
      if (event.key === 'Escape' && view.full && !event.defaultPrevented) {
        event.preventDefault();
        view.leave();
      }
      // A list has its own keys. The timeline passes its keys on.
      if (target.closest('[role="menu"], .pdx-mosaic-list, input:not([type="range"])')) return;
      // Space on a button presses that button.
      if (event.key === ' ' && !target.closest('button')) {
        event.preventDefault();
        player.toggle(Date.now());
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        player.step(event.key === 'ArrowLeft' ? -1 : 1, Date.now());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div ref={showElement} className="pdx-mosaic-show" data-quiet={view.quiet || undefined}>
      {/* While a video is made, the screen holds still and the music stops, to leave its memory for the video. */}
      <MosaicStage
        ref={stage}
        onComplete={setComplete}
        people={cast.people}
        photos={cast.photos}
        player={player}
        locked={picked !== null || making}
        full={view.full}
        quiet={view.quiet}
        label={`Mosaic of ${name}`}
        onPick={setPicked}
        onError={props.onError}
      />
      {cover && (
        <div className="pdx-mosaic-cover" data-gone={started || undefined} aria-hidden>
          <span style={{ viewTransitionName: 'pdx-mosaic-cover' }}>
            <FaceTile face={cover.face} size={cover.size} />
          </span>
        </div>
      )}
      <MosaicToolbar
        {...props.toolbar}
        full={view.full}
        onFull={view.toggle}
        onRegenerate={
          props.toolbar.onRegenerate &&
          (() => {
            cancelVideo();
            props.toolbar.onRegenerate!();
          })
        }
      />
      <PlayerBar
        player={player}
        people={cast.people}
        nameOf={nameOf}
        fixed={fixed}
        onRemove={props.onRemove}
        actions={
          <>
            {!reduced && (
              <ShowControls
                settings={settings}
                people={cast.people.map((p) => ({ id: p.id, name: nameOf(p.id) }))}
                onChange={choose}
              />
            )}
            {complete && (
            <>
              <Control label="Save picture" onClick={() => void savePicture()} loading={saving}>
                <MdPhotoCamera size={22} />
              </Control>
              {choice && !making && (
                <Control label="Download video" onClick={() => void downloadVideo(choice)}>
                  <MdDownload size={24} />
                </Control>
              )}
            </>
            )}
          </>
        }
      />
      {video && (
        <VideoProgress
          job={video}
          onCancel={cancelVideo}
          onClose={() => setVideo(null)}
          onDownload={() => saveBlob(ready!.blob, ready!.name)}
          onShare={canShare ? () => void shareVideo(ready) : undefined}
        />
      )}
      {failedExport && (
        <Group className="pdx-mosaic-warning">
          <Text role="alert" size="sm">
            {failedExport}
          </Text>
        </Group>
      )}
      <TileCard picked={picked} onClose={() => setPicked(null)} onOpen={(id) => void open(id)} />
    </div>
  );
}

/** The full-screen mosaic of a person, with up to 3 more people from the address (`with=`). */
export default function MosaicPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const me = useMe();
  const peopleQuery = useQuery({ queryKey: ['people'], queryFn: () => workerApiClient.getPeople() });
  const people = peopleQuery.data;
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [supported] = useState(hasWebGpu);

  const usable = useMemo(() => (people ?? []).filter((p) => p.cover), [people]);
  const person = usable.find((p) => p.id === id);
  const withParam = searchParams.get('with') ?? '';
  // A hand-written address can name anyone: keep only other people that this viewer can see.
  const added = useMemo(
    () =>
      [...new Set(withParam.split(','))]
        .filter((other) => other !== id && usable.some((p) => p.id === other))
        .slice(0, MAX_ADDED),
    [withParam, id, usable]
  );
  const ids = useMemo(() => [id, ...added], [id, added]);
  const names = useMemo(() => new Map(personOptions(people ?? []).map((o) => [o.value, o.label])), [people]);
  const nameOf = useCallback((personId: string) => names.get(personId) ?? '', [names]);
  const title = person ? `Mosaic of ${nameOf(person.id)}` : 'Mosaic';
  usePageTitle(title);

  const queryKey = ['mosaic', me.email, [...ids].sort().join(',')];
  const query = useQuery({
    queryKey,
    // The saved list comes first: only a new set of people, or "Regenerate", asks the server.
    queryFn: async (): Promise<Mosaic> => {
      const saved = me.email ? readSaved(me.email, ids) : null;
      return saved ? { ...saved, ids } : makeMosaic(me.email, ids);
    },
    enabled: supported && person !== undefined && !me.loading,
    staleTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
  });
  // A cached list can have the order of an earlier address.
  const mosaic = query.data && !query.isPlaceholderData ? { ...query.data, ids } : query.data;
  const regenerate = useMutation({
    mutationFn: (request: { key: unknown[]; viewer: string | null; ids: string[] }) => makeMosaic(request.viewer, request.ids),
    onSuccess: (made, request) => queryClient.setQueryData(request.key, made),
  });

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => window.clearInterval(clock);
  }, []);

  // The people of the list on screen. While a new list loads, these are the people of the old one.
  const shownIds = mosaic?.ids.join(',');
  const cast = useMemo(
    () => (shownIds ? shownIds.split(',').flatMap((shown) => usable.filter((p) => p.id === shown)) : []),
    [shownIds, usable]
  );

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.focus();
    return () => element.close();
  }, []);

  const close = () => {
    // Back keeps the state of the person page, if the viewer came from there.
    if ((location.state as { fromPerson?: boolean } | null)?.fromPerson) navigate(-1);
    else navigate(`/people/${id}`, { replace: true, viewTransition: true });
  };
  const select = (next: string[]) => {
    regenerate.reset();
    const params = new URLSearchParams(searchParams);
    if (next.length > 0) params.set('with', next.join(','));
    else params.delete('with');
    setSearchParams(params, { replace: true, state: location.state });
  };

  // The saved groups change when a list is made or deleted.
  const [deleted, setDeleted] = useState(0);
  const savedAt = query.data?.savedAt;
  const open = [...ids].sort().join(',');
  const groups = useMemo(
    () =>
      (me.email ? listSaved(me.email) : []).flatMap((group) => {
        const members = group.ids.flatMap((member) => usable.filter((p) => p.id === member));
        const other = [...group.ids].sort().join(',') !== open;
        return other && members.length === group.ids.length ? [{ ...group, people: members }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storage is read again after each save and delete
    [me.email, usable, open, savedAt, deleted]
  );
  const openSaved = ([page, ...others]: string[]) => {
    regenerate.reset();
    navigate(
      { pathname: `/people/${page}/mosaic`, search: others.length > 0 ? `?with=${others.join(',')}` : '' },
      // Another person: "Close" goes to that person page, not back.
      { replace: true, state: page === id ? location.state : null }
    );
  };

  const closeOnly = (
    <Group className="pdx-mosaic-toolbar">
      <Control label="Close mosaic" onClick={close}>
        <MdClose size={26} />
      </Control>
    </Group>
  );
  const retry = async () => {
    // The photos of a saved list can be gone for this viewer, so ask for a new list. The server limits the calls.
    // A failed request keeps the old list and shows the warning.
    if (failure === 'pictures') await regenerate.mutateAsync({ key: queryKey, viewer: me.email, ids }).catch(() => {});
    setFailure(null);
    setAttempt((n) => n + 1);
  };

  const problem = !supported
    ? { text: 'This browser cannot show the mosaic.' }
    : peopleQuery.isError
      ? { text: 'Could not load the people.', onRetry: () => void peopleQuery.refetch() }
      : people && !person
        ? { text: 'This person was not found.' }
        : failure
          ? { text: FAILURES[failure], onRetry: () => void retry() }
          : query.isError && !mosaic
            ? { text: isLimited(query.error) ? TOO_MANY : 'Could not load the photos.', onRetry: () => void query.refetch() }
            : null;

  const fresh = mosaic && !query.isPlaceholderData ? now - mosaic.savedAt < REGENERATE_AFTER_MS : true;
  const warning = regenerate.isError
    ? isLimited(regenerate.error)
      ? TOO_MANY
      : 'Could not make a new mosaic.'
    : query.isError && mosaic
      ? isLimited(query.error)
        ? TOO_MANY
        : 'Could not load the photos.'
      : null;

  return (
    <dialog
      ref={dialog}
      className="pdx-mosaic"
      aria-label="Mosaic"
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <VisuallyHidden>
        <h1>{title}</h1>
      </VisuallyHidden>
      {problem ? (
        <>
          <Notice onRetry={problem.onRetry} retrying={regenerate.isPending}>
            {problem.text}
          </Notice>
          {closeOnly}
        </>
      ) : person && mosaic && cast.length > 0 ? (
        <MosaicShow
          key={`${attempt}:${mosaic.ids[0]}`}
          mosaic={mosaic}
          people={cast}
          nameOf={nameOf}
          fixed={mosaic.ids[0]}
          viewer={me.email}
          onRemove={(other) => select(added.filter((a) => a !== other))}
          onError={setFailure}
          toolbar={{
            candidates: added.length < MAX_ADDED ? usable.filter((p) => !ids.includes(p.id)) : [],
            nameOf,
            onAdd: (other) => select([...added, other]),
            onRegenerate: fresh ? undefined : () => regenerate.mutate({ key: queryKey, viewer: me.email, ids }),
            regenerating: regenerate.isPending,
            onClose: close,
            saved: (
              <SavedList
                groups={groups}
                nameOf={nameOf}
                onOpen={openSaved}
                onDelete={(members) => {
                  deleteSaved(me.email!, members);
                  setDeleted((n) => n + 1);
                }}
              />
            ),
          }}
        />
      ) : (
        <>
          <Stack className="pdx-mosaic-notice" align="center" justify="center">
            <Loader color="gray" aria-label="Loading the mosaic" />
          </Stack>
          {closeOnly}
        </>
      )}
      {warning && !problem && (
        <Group className="pdx-mosaic-warning" gap="xs">
          <Text role="alert" size="sm">
            {warning}
          </Text>
          {query.isError && (
            <Button size="xs" onClick={() => void query.refetch()}>
              Retry
            </Button>
          )}
        </Group>
      )}
    </dialog>
  );
}
