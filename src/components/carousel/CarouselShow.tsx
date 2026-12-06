import { Button, Group, Text } from '@mantine/core';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { MdClose, MdFullscreen, MdFullscreenExit, MdPause, MdPlayArrow, MdSkipNext, MdSkipPrevious } from 'react-icons/md';
import { useHistoryState } from '../../hooks/useHistoryState';
import { keepAwake } from '../../mosaic/wakeLock';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { originalPath } from '../../services/originals';
import type { CarouselPage } from '../../types/api';
import { Control } from '../mosaic/MosaicControls';
import { MusicPanel } from '../mosaic/ShowControls';
import { useFullView } from '../mosaic/useFullView';
import { useCarouselMusic } from './useCarouselMusic';
import { useOriginals } from './useOriginals';

/** A photo stays this long after it is on screen. */
export const PHOTO_MS = 5000;
/** A drag to the side of this many pixels is a step. */
const SWIPE_PX = 60;

type Photo = CarouselPage['photos'][number];

/** One photo: the thumbnail, and the original over it from the time it is decoded. */
function Layer(props: { photo: Photo; ready: boolean; leaving?: boolean; label: string }) {
  const [original, setOriginal] = useState(props.ready);
  // It keeps the original while it fades out, when the loader no longer holds it.
  if (props.ready && !original) setOriginal(true);
  return (
    <div className="pdx-carousel-layer" data-leaving={props.leaving || undefined} aria-hidden={props.leaving}>
      <img src={workerApiClient.thumbnailUrl({ thumbnailUrl: `/thumbnails/${props.photo.hash}` })} alt={props.label} draggable={false} />
      {original && <img src={originalPath(props.photo.id)} alt="" draggable={false} />}
    </div>
  );
}

/** The photos of an album, one after another, with the controls. */
export default function CarouselShow(props: {
  photos: Photo[];
  /** The photo number, from 0. */
  index: number;
  setIndex: (index: number) => void;
  total: number;
  /** More pages are to come. */
  more: boolean;
  /** Signed-in email, for the saved music. */
  viewer: string | null;
  /** The next page did not load. */
  pageFailed: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { photos, setIndex, total, more } = props;
  const at = Math.min(props.index, photos.length - 1);
  const photo = photos[at];
  const alone = total <= 1;
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [paused, setPaused] = useHistoryState('carousel:paused', reduced);

  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const look = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);

  const next = photos[at + 1];
  const original = useOriginals(next ? [photo.id, next.id] : [photo.id]);
  const state = original(photo.id);

  const playing = !paused && !hidden && !alone;
  const settled = state !== undefined;
  const loaded = photos.length;
  useEffect(() => {
    if (!playing || !settled) return;
    const timer = window.setTimeout(() => {
      if (at + 1 < loaded) setIndex(at + 1);
      // At the end of what is loaded it waits for the next page.
      else if (!more) setPaused(true);
    }, PHOTO_MS);
    return () => window.clearTimeout(timer);
  }, [playing, settled, at, loaded, more, setIndex, setPaused]);
  useEffect(() => (playing ? keepAwake() : undefined), [playing]);
  const music = useCarouselMusic(props.viewer, playing);

  // The photo before stays below the new one while it fades.
  const [layers, setLayers] = useState<{ current: Photo; before: Photo | null }>({ current: photo, before: null });
  if (layers.current.id !== photo.id) setLayers({ current: photo, before: layers.current });

  const showElement = useRef<HTMLDivElement>(null);
  const view = useFullView(showElement);

  const canBack = at > 0;
  const canOn = at + 1 < loaded;
  const step = (by: 1 | -1) => {
    if (by < 0 ? canBack : canOn) setIndex(at + by);
  };
  const toggle = () => {
    if (alone) return;
    // Play at the end starts the album again.
    if (paused && !canOn && !more) setIndex(0);
    setPaused(!paused);
  };

  // On the window: the focus can be on the dialog, outside this component.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        // A list has closed itself by now.
        if (event.defaultPrevented) return;
        event.preventDefault();
        // One level back: full screen, then the page.
        if (view.full) view.leave();
        else props.onClose();
        return;
      }
      // A list has its own keys.
      if ((event.target as Element).closest?.('.pdx-mosaic-list')) return;
      // Space on a button presses that button.
      if (event.key === ' ' && !(event.target as Element).closest?.('button')) {
        event.preventDefault();
        toggle();
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        step(event.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const from = useRef<{ x: number; y: number } | null>(null);
  const onUp = (event: PointerEvent) => {
    const start = from.current;
    from.current = null;
    if (!start) return;
    const x = event.clientX - start.x;
    if (Math.abs(x) >= SWIPE_PX && Math.abs(x) > Math.abs(event.clientY - start.y)) step(x < 0 ? 1 : -1);
  };

  const count = `${at + 1} of ${total}`;
  const hideUnless = (usable: boolean) => (usable ? undefined : { visibility: 'hidden' as const });
  return (
    <div ref={showElement} className="pdx-mosaic-show" data-quiet={view.quiet || undefined}>
      <div
        className="pdx-mosaic-stage pdx-carousel-stage"
        data-testid="carousel-stage"
        onPointerDown={(event) => {
          if (event.button === 0) from.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={onUp}
        onPointerCancel={() => (from.current = null)}
      >
        {layers.before && layers.before.id !== photo.id && <Layer key={layers.before.id} photo={layers.before} ready={false} leaving label="" />}
        <Layer key={photo.id} photo={photo} ready={state === 'ready'} label={`Photo ${count}`} />
      </div>
      <Group gap={4} className="pdx-mosaic-toolbar pdx-carousel-toolbar">
        <Control label={view.full ? 'Exit full screen' : 'Full screen'} onClick={view.toggle}>
          {view.full ? <MdFullscreenExit size={26} /> : <MdFullscreen size={26} />}
        </Control>
        <Control label="Close carousel" onClick={props.onClose}>
          <MdClose size={26} />
        </Control>
      </Group>
      <div className="pdx-mosaic-bar pdx-carousel-bar">
        {!alone && (
          <Group gap={4} wrap="nowrap">
            <span style={hideUnless(canBack)}>
              <Control label="Previous photo" onClick={() => step(-1)}>
                <MdSkipPrevious size={26} />
              </Control>
            </span>
            <Control label={paused ? 'Play' : 'Pause'} onClick={toggle}>
              {paused ? <MdPlayArrow size={28} /> : <MdPause size={28} />}
            </Control>
            <span style={hideUnless(canOn)}>
              <Control label="Next photo" onClick={() => step(1)}>
                <MdSkipNext size={26} />
              </Control>
            </span>
          </Group>
        )}
        <Text size="sm" aria-live="off">
          {count}
        </Text>
        {!alone && <MusicPanel track={music.track} onChange={music.pick} />}
      </div>
      {props.pageFailed && (
        <Group className="pdx-mosaic-warning">
          <Text role="alert" size="sm">
            Could not load more photos.
          </Text>
          <Button size="compact-sm" onClick={props.onRetry}>
            Retry
          </Button>
        </Group>
      )}
    </div>
  );
}
