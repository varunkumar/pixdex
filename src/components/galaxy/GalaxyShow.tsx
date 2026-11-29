import { Group } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { MdClose, MdFullscreen, MdFullscreenExit } from 'react-icons/md';
import { useNavigate } from 'react-router-dom';
import { HOME, type Camera } from '../../galaxy/camera';
import { findGroups } from '../../galaxy/groups';
import { layoutGalaxy } from '../../galaxy/layout';
import { closest, yearsOf } from '../../galaxy/model';
import type { Hit } from '../../galaxy/pick';
import type { Selection } from '../../galaxy/scene';
import { momentOf, playerHolds, showMs, stepYear, YEAR_MS } from '../../galaxy/timeline';
import { useHistoryState } from '../../hooks/useHistoryState';
import { createPlayer } from '../../mosaic/player';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import type { GalaxyData, PersonSummary } from '../../types/api';
import { Control } from '../mosaic/MosaicControls';
import type { Picked } from '../mosaic/MosaicStage';
import TileCard from '../mosaic/TileCard';
import { useFullView } from '../mosaic/useFullView';
import GalaxyStage, { type GalaxyStageHandle } from './GalaxyStage';
import LinkView from './LinkView';
import PersonCard from './PersonCard';

const NOBODY: Selection = { kind: 'none' };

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
  const yearMs = YEAR_MS;
  const [timeBefore, setTime] = useHistoryState<number | null>('galaxy:time', null);
  const [pausedBefore, setPaused] = useHistoryState('galaxy:paused', initial !== null);
  const [selection, setSelection] = useHistoryState<Selection>(
    'galaxy:selection',
    initial === null ? NOBODY : { kind: 'person', id: initial }
  );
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

  const [picked, setPicked] = useState<Picked | null>(null);
  const [, setReady] = useState(false);
  const stage = useRef<GalaxyStageHandle>(null);
  const showElement = useRef<HTMLDivElement>(null);
  const view = useFullView(showElement);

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
  const link =
    selection.kind === 'link'
      ? data.links.find(
          (l) => (l.a === selection.a && l.b === selection.b) || (l.a === selection.b && l.b === selection.a)
        )
      : undefined;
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
      if (picked || event.altKey || event.ctrlKey || event.metaKey) return;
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
        locked={picked !== null}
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
      <TileCard picked={picked} onClose={() => setPicked(null)} onOpen={(id) => void open(id)} />
    </div>
  );
}
