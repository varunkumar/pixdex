import { Group, Text } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { MdClose, MdDownload, MdFullscreen, MdFullscreenExit, MdPhotoCamera } from 'react-icons/md';
import { useNavigate } from 'react-router-dom';
import { HOME, type Camera } from '../../galaxy/camera';
import { findGroups } from '../../galaxy/groups';
import { layoutGalaxy, type Point } from '../../galaxy/layout';
import { closest, yearsOf } from '../../galaxy/model';
import type { Hit } from '../../galaxy/pick';
import type { Selection } from '../../galaxy/scene';
import { readGalaxyShow, writeGalaxyShow, type GalaxyShow as Choices } from '../../galaxy/settings';
import {
  CARD_MS, galaxySpans, momentOf, playerHolds, sameMoment, showMs, stepYear, videoHolds, videoMs, YEAR_MS,
} from '../../galaxy/timeline';
import { useHistoryState } from '../../hooks/useHistoryState';
import { withCards } from '../../mosaic/cards';
import { createSoundtrack, type Soundtrack } from '../../mosaic/music/soundtrack';
import { createPlayer } from '../../mosaic/player';
import { INTRO_MS } from '../../mosaic/timeline';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import type { GalaxyData, PersonSummary } from '../../types/api';
import { Control } from '../mosaic/MosaicControls';
import type { Picked } from '../mosaic/MosaicStage';
import { MusicPanel } from '../mosaic/ShowControls';
import TileCard from '../mosaic/TileCard';
import { useFullView } from '../mosaic/useFullView';
import LeaveDialog from '../mosaic/LeaveDialog';
import { useShowExport } from '../mosaic/useShowExport';
import VideoProgress from '../mosaic/VideoProgress';
import GalaxyBar from './GalaxyBar';
import GalaxyStage, { type GalaxyStageHandle } from './GalaxyStage';
import LinkView from './LinkView';
import PersonCard from './PersonCard';

const NOBODY: Selection = { kind: 'none' };
const NO_CHOICES: Choices = { track: null, yearMs: YEAR_MS };
const joins = (link: { a: string; b: string }, a: string, b: string) =>
  (link.a === a && link.b === b) || (link.a === b && link.b === a);
const present = (data: GalaxyData, selection: Selection) =>
  selection.kind === 'none' ||
  (selection.kind === 'person'
    ? data.people.some((p) => p.id === selection.id)
    : data.links.some((l) => joins(l, selection.a, selection.b)));
/** The year in the top left corner of a picture or video. */
const drawYear = (year: number) => (context: OffscreenCanvasRenderingContext2D, size: number) => {
  context.textAlign = 'left';
  context.textBaseline = 'top';
  context.fillStyle = '#fff';
  context.font = `700 ${Math.round(size * 0.08)}px 'Bricolage Grotesque', system-ui, sans-serif`;
  context.fillText(String(year), size * 0.05, size * 0.05);
};

/** The running galaxy: it exists from the first data until the page closes or fails. */
export default function GalaxyShow(props: {
  data: GalaxyData;
  /** The people of the data, with the names that this viewer sees. */
  people: PersonSummary[];
  nameOf: (id: string) => string;
  viewer: string | null;
  /** The person of the address, selected at the start. */
  initial: string | null;
  onClose: () => void;
  onError: () => void;
}): ReactElement {
  const { data, nameOf, viewer, initial } = props;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const groups = useMemo(() => findGroups(data), [data]);
  const layout = useMemo(() => layoutGalaxy(data, groups), [data, groups]);
  const years = useMemo(() => yearsOf(data), [data]);
  const cast = useMemo(
    () =>
      data.people.map(({ id }) => ({
        id,
        name: nameOf(id),
        cover: props.people.find((p) => p.id === id)?.cover ?? null,
      })),
    [data, props.people, nameOf]
  );
  /** The music and the time for each year, saved for this viewer. */
  const [choices, setChoices] = useState<Choices>(() => (viewer && readGalaxyShow(viewer)) || NO_CHOICES);
  const { yearMs } = choices;
  const [timeBefore, setTime] = useHistoryState<number | null>('galaxy:time', null);
  const [pausedBefore, setPaused] = useHistoryState('galaxy:paused', initial !== null);
  const [stored, setSelection] = useHistoryState<Selection>(
    'galaxy:selection',
    initial === null ? NOBODY : { kind: 'person', id: initial }
  );
  // Back can bring a selection of a person or link that the galaxy of today does not have.
  const selection = present(data, stored) ? stored : NOBODY;
  const [camera, setCamera] = useHistoryState<Camera>('galaxy:camera', initial === null ? HOME : { ...HOME, zoom: 1.8 });
  const [player] = useState(() =>
    createPlayer({
      faces: 1,
      // A person of the address shows in the finished galaxy.
      t: timeBefore ?? (initial === null ? 0 : showMs(years.length, yearMs)),
      paused: pausedBefore,
      reduced,
      holds: playerHolds(years.length, yearMs),
    })
  );
  const paused = useSyncExternalStore(player.subscribe, () => player.get().paused);
  /** True while the show rests on one year. */
  const onOneYear = useSyncExternalStore(
    player.subscribe,
    () => !reduced && momentOf(player.get().t, years.length, yearMs).kind === 'year'
  );

  /** The places that the viewer gave to faces, for this visit. */
  const [moved, setMoved] = useHistoryState<Record<string, Point>>('galaxy:moved', {});
  const [picked, setPicked] = useState<Picked | null>(null);
  /** Every face picture is there, so the galaxy can be saved. */
  const [ready, setReady] = useState(false);
  const stage = useRef<GalaxyStageHandle>(null);
  const showElement = useRef<HTMLDivElement>(null);
  const view = useFullView(showElement);

  // Reduced motion has no timed show, so no music.
  const track = reduced ? null : choices.track;
  const soundtrack = useRef<Soundtrack | null>(null);
  useEffect(() => {
    // One hold holds all years, so the parts of the music come from its length.
    const made = createSoundtrack(player, { spans: (state) => galaxySpans(INTRO_MS + state.holds[0]) });
    soundtrack.current = made;
    return () => made.destroy();
  }, [player]);
  useEffect(() => soundtrack.current!.setTrack(track), [track, player]);
  const choose = (next: Choices) => {
    // In the tap itself: a browser allows sound only then.
    soundtrack.current!.setTrack(next.track);
    if (next.yearMs !== yearMs) {
      const t = player.get().t;
      player.setHolds(playerHolds(years.length, next.yearMs), Date.now());
      // The same year and the same share of it: only the years change their length.
      player.seek(sameMoment(t, years.length, yearMs, next.yearMs), Date.now());
    }
    setChoices(next);
    if (viewer) writeGalaxyShow(viewer, next);
  };

  const changes = useMemo(() => ({ data, track, yearMs, moved }), [data, track, yearMs, moved]);
  const total = showMs(years.length, yearMs);
  const exports = useShowExport({
    frames: ({ width: size }, forVideo) => {
      const source = stage.current?.frames(size, forVideo);
      if (!source) return null;
      const over = (context: OffscreenCanvasRenderingContext2D, t: number, side: number) => {
        const moment = momentOf(t, years.length, yearMs);
        if (moment.kind === 'year' && !(reduced && !forVideo)) drawYear(years[moment.index])(context, side);
      };
      // Only a video has the cards.
      const cards = forVideo ? { introMs: CARD_MS, endMs: CARD_MS, subtitle: 'People Galaxy' } : {};
      return withCards(source, { showMs: total, ...cards, over });
    },
    time: () => player.get().t,
    video: () => ({ faces: 1, holds: videoHolds(years.length, yearMs) }),
    sound:
      track === null
        ? undefined
        : (composer) => composer.spans(track, galaxySpans(videoMs(total)), videoMs(total)),
    prefix: 'pixdex-galaxy',
    changes,
  });
  const { video, making, choice } = exports;

  const select = (hit: Hit | null) => {
    if (hit && !player.get().paused) player.toggle(Date.now());
    setSelection(hit ?? NOBODY);
  };

  // Back restores the time and the pause.
  useEffect(() => {
    setPaused(paused);
    setTime(player.get().t);
  }, [paused, selection, player, setPaused, setTime]);

  // Play shows the whole galaxy again.
  const wasPaused = useRef(paused);
  useEffect(() => {
    if (wasPaused.current && !paused) setSelection(NOBODY);
    wasPaused.current = paused;
  }, [paused, setSelection]);

  const person = selection.kind === 'person' ? data.people.find((p) => p.id === selection.id) : undefined;
  const link = selection.kind === 'link' ? data.links.find((l) => joins(l, selection.a, selection.b)) : undefined;
  const photosOf = (id: string) => data.people.find((p) => p.id === id)?.photos ?? 0;

  const open = async (id: string) => {
    setTime(player.get().t);
    // With the photo data ready, the card picture can grow into the photo page.
    await queryClient.prefetchQuery({ queryKey: ['photo', id], queryFn: () => workerApiClient.getPhoto(id) });
    navigate(`/photos/${id}`, { state: { mosaic: true }, viewTransition: true });
  };

  // On the window: the focus can be on the dialog, outside this component.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (picked || exports.guard.asking || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as Element;
      // Escape goes back one level: the selection, then full screen, then the page. A list has closed itself by now.
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        if (selection.kind !== 'none') setSelection(NOBODY);
        else if (view.full) view.leave();
        else props.onClose();
        return;
      }
      // A list has its own keys. The timeline passes its keys on.
      if (target.closest?.('[role="menu"], .pdx-mosaic-list, input:not([type="range"])')) return;
      // Space on a button presses that button.
      if (event.key === ' ' && !target.closest?.('button')) {
        event.preventDefault();
        player.toggle(Date.now());
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const by = event.key === 'ArrowLeft' ? -1 : 1;
        player.seek(stepYear(player.get().t, by, years.length, yearMs), Date.now());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div ref={showElement} className="pdx-mosaic-show" data-quiet={view.quiet || undefined}>
      <GalaxyStage
        ref={stage}
        data={data}
        layout={layout}
        groups={groups}
        people={cast}
        years={years}
        yearMs={yearMs}
        player={player}
        selection={selection}
        camera={camera}
        moved={moved}
        onMove={(id, place) => setMoved({ ...moved, [id]: place })}
        locked={picked !== null || making}
        full={view.full}
        quiet={view.quiet}
        reduced={reduced}
        label="People Galaxy"
        onPick={select}
        onCamera={setCamera}
        onReady={setReady}
        onError={props.onError}
      />
      <Group gap={4} className="pdx-mosaic-toolbar">
        <Control label={view.full ? 'Exit full screen' : 'Full screen'} onClick={view.toggle}>
          {view.full ? <MdFullscreenExit size={26} /> : <MdFullscreen size={26} />}
        </Control>
        <Control label="Close galaxy" onClick={props.onClose}>
          <MdClose size={26} />
        </Control>
      </Group>
      {person && (
        <PersonCard
          name={nameOf(person.id)}
          photos={person.photos}
          closest={closest(data, person.id).map(nameOf)}
          onOpen={() => navigate(`/people/${person.id}`)}
          onClose={() => select(null)}
        />
      )}
      {link && (
        <LinkView
          key={`${link.a}|${link.b}`}
          viewer={viewer}
          ask={photosOf(link.b) < photosOf(link.a) ? [link.b, link.a] : [link.a, link.b]}
          title={`${nameOf(link.a)} and ${nameOf(link.b)}`}
          photos={link.photos}
          since={link.years.length > 0 ? Math.min(...link.years.map(([y]) => y)) : null}
          allYears={onOneYear}
          onPick={setPicked}
          onSeeAll={() => navigate(`/timeline?people=${encodeURIComponent(link.a)},${encodeURIComponent(link.b)}`)}
          onClose={() => select(null)}
        />
      )}
      <GalaxyBar
        player={player}
        years={years}
        yearMs={yearMs}
        people={cast.map((p) => ({ ...p, photos: photosOf(p.id) }))}
        onSelect={(id) => select({ kind: 'person', id })}
        onYearMs={(ms) => choose({ ...choices, yearMs: ms })}
        actions={
          <>
            {!reduced && <MusicPanel track={choices.track} onChange={(next) => choose({ ...choices, track: next })} />}
            {ready && (
              <>
                {exports.savePicture && (
                  <Control label="Save picture" onClick={() => void exports.savePicture?.()} loading={exports.saving}>
                    <MdPhotoCamera size={22} />
                  </Control>
                )}
                {choice && !making && (
                  <Control label="Download video" onClick={() => exports.downloadVideo(choice)}>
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
          onCancel={exports.cancelVideo}
          onClose={exports.closeVideo}
          onDownload={exports.download}
          onShare={exports.share}
        />
      )}
      {exports.failed && (
        <Group className="pdx-mosaic-warning">
          <Text role="alert" size="sm">
            {exports.failed}
          </Text>
        </Group>
      )}
      <TileCard picked={picked} onClose={() => setPicked(null)} onOpen={(id) => void open(id)} />
      <LeaveDialog guard={exports.guard} />
    </div>
  );
}
