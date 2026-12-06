import { Group, Text } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { MdClose, MdDownload, MdFullscreen, MdFullscreenExit, MdPhotoCamera, MdPhotoLibrary } from 'react-icons/md';
import { useNavigate } from 'react-router-dom';
import { useHistoryState } from '../../hooks/useHistoryState';
import { CARD_MS, withCards } from '../../mosaic/cards';
import { createSoundtrack, type Soundtrack } from '../../mosaic/music/soundtrack';
import { createPlayer } from '../../mosaic/player';
import { WIDE_CHOICES } from '../../mosaic/support';
import { INTRO_MS } from '../../mosaic/timeline';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import type { PickedForShow } from '../../slideshow/picks';
import { readSlideshow, writeSlideshow, type SlideshowChoices } from '../../slideshow/settings';
import {
  playerHolds, scenesFor, showMs, slideSpans, stepScene, stillCount, stillTime, videoHolds,
} from '../../slideshow/timeline';
import LeaveDialog from '../mosaic/LeaveDialog';
import { Control } from '../mosaic/MosaicControls';
import type { Picked } from '../mosaic/MosaicStage';
import { MusicPanel } from '../mosaic/ShowControls';
import TileCard from '../mosaic/TileCard';
import { useFullView } from '../mosaic/useFullView';
import { useShowExport } from '../mosaic/useShowExport';
import VideoProgress from '../mosaic/VideoProgress';
import SlideshowBar, { LookPanel } from './SlideshowBar';
import SlideshowStage, { type PickedPhoto, type SlideshowStageHandle } from './SlideshowStage';

const NO_CHOICES: SlideshowChoices = { look: 'drift', track: null };
const PICTURE = { width: 3840, height: 2160 };
const newSeed = () => Math.floor(Math.random() * 0x7fff_ffff);
export default function SlideshowShow(props: {
  album: string;
  /** The picked photos, in show order. */
  photos: PickedForShow[];
  viewer: string | null;
  onClose: () => void;
  /** Goes to pick mode of the album. */
  onEdit: () => void;
  onError: (what: 'pictures' | 'device') => void;
}): ReactElement {
  const { album, photos, viewer } = props;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  /** The look and music, saved for this viewer. */
  const [choices, setChoices] = useState(() => (viewer && readSlideshow(viewer)) || NO_CHOICES);
  const { look } = choices;
  const [firstSeed] = useState(newSeed);
  const [seed] = useHistoryState('slideshow:seed', firstSeed);
  const scenes = scenesFor(photos.length);
  const thumbnails = useMemo(() => photos.map((p) => `/thumbnails/${p.hash}`), [photos]);
  const ids = useMemo(() => photos.map((p) => p.id), [photos]);

  const [timeBefore, setTime] = useHistoryState<number | null>('slideshow:time', null);
  const [pausedBefore, setPaused] = useHistoryState('slideshow:paused', false);
  const [player] = useState(() =>
    createPlayer({ faces: 1, t: timeBefore ?? 0, paused: pausedBefore, reduced, holds: playerHolds(scenes) })
  );
  const paused = useSyncExternalStore(player.subscribe, () => player.get().paused);

  // Without motion the show is a row of still moments.
  const [stored, setStill] = useHistoryState('slideshow:still', 0);
  const stills = stillCount(photos.length);
  const still = Math.min(stored, stills - 1);
  const stillAt = reduced ? stillTime(still) : null;
  const time = () => stillAt ?? player.get().t;

  const [picked, setPicked] = useState<Picked | null>(null);
  /** The first photos are there, so the show can be saved. */
  const [ready, setReady] = useState(false);
  const stage = useRef<SlideshowStageHandle>(null);
  const showElement = useRef<HTMLDivElement>(null);
  const view = useFullView(showElement);

  // Reduced motion has no timed show, so no music.
  const track = reduced ? null : choices.track;
  const soundtrack = useRef<Soundtrack | null>(null);
  useEffect(() => {
    // One hold holds all scenes, so the parts of the music come from its length.
    const made = createSoundtrack(player, { spans: (state) => slideSpans(INTRO_MS + state.holds[0]) });
    soundtrack.current = made;
    return () => made.destroy();
  }, [player]);
  useEffect(() => soundtrack.current!.setTrack(track), [track, player]);

  const save = (next: SlideshowChoices) => {
    setChoices(next);
    if (viewer) writeSlideshow(viewer, next);
  };

  const total = showMs(scenes);
  const changes = useMemo(() => ({ photos, look, track }), [photos, look, track]);
  const exports = useShowExport({
    frames: ({ width, height }, forVideo) => {
      const source = stage.current?.frames(width, height, forVideo);
      if (!source) return null;
      // Only a video has the cards. The album name is on the first one.
      return forVideo ? withCards(source, { showMs: total, introMs: CARD_MS, endMs: CARD_MS, subtitle: album }) : source;
    },
    time,
    video: () => ({ faces: 1, holds: videoHolds(scenes) }),
    sound:
      track === null
        ? undefined
        : (composer) => composer.spans(track, slideSpans(total + 2 * CARD_MS), total + 2 * CARD_MS),
    choices: WIDE_CHOICES,
    picture: PICTURE,
    prefix: 'pixdex-slideshow',
    changes,
  });
  const { video, making, choice } = exports;

  // Back restores the time and the pause.
  useEffect(() => {
    setPaused(paused);
    setTime(player.get().t);
  }, [paused, picked, player, setPaused, setTime]);

  const step = (by: 1 | -1) => {
    if (reduced) return setStill(Math.min(stills - 1, Math.max(0, still + by)));
    player.seek(stepScene(player.get().t, by, scenes), Date.now());
  };

  const pick = ({ index, x, y, size }: PickedPhoto) => {
    if (!player.get().paused) player.toggle(Date.now());
    const photo = photos[index];
    setPicked({ photo: { id: photo.id, thumbnailUrl: thumbnails[index] }, x, y, size });
  };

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
      // Escape goes back one level: full screen, then the page. A list has closed itself by now.
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        if (view.full) view.leave();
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
        step(event.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div ref={showElement} className="pdx-mosaic-show" data-quiet={view.quiet || undefined}>
      <SlideshowStage
        ref={stage}
        thumbnails={thumbnails}
        ids={ids}
        look={look}
        seed={seed}
        scenes={scenes}
        player={player}
        still={stillAt}
        locked={picked !== null || making}
        full={view.full}
        quiet={view.quiet}
        label={`Slideshow of ${album}`}
        onPick={pick}
        onStep={step}
        onReady={setReady}
        onError={props.onError}
      />
      <Group gap={4} className="pdx-mosaic-toolbar">
        <Control label={view.full ? 'Exit full screen' : 'Full screen'} onClick={view.toggle}>
          {view.full ? <MdFullscreenExit size={26} /> : <MdFullscreen size={26} />}
        </Control>
        <Control label="Close slideshow" onClick={props.onClose}>
          <MdClose size={26} />
        </Control>
      </Group>
      <SlideshowBar
        player={player}
        scenes={scenes}
        still={reduced ? { at: still, of: stills, step } : null}
        actions={
          <>
            <LookPanel look={look} onChange={(next) => save({ ...choices, look: next })} />
            {!reduced && (
              <MusicPanel
                track={choices.track}
                onChange={(next) => {
                  // In the tap itself: a browser allows sound only then.
                  soundtrack.current!.setTrack(next);
                  save({ ...choices, track: next });
                }}
              />
            )}
            <Control label="Edit photos" onClick={props.onEdit}>
              <MdPhotoLibrary size={22} />
            </Control>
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
