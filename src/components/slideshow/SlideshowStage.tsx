import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type PointerEvent, type Ref } from 'react';
import type { FrameSource } from '../../mosaic/capture';
import { inParallel, PARALLEL } from '../../mosaic/pictures';
import type { Player } from '../../mosaic/player';
import { buildFrame, frameSize, visiblePhotos } from '../../slideshow/layout';
import { photoAt } from '../../slideshow/layout/hit';
import type { Frame, Look } from '../../slideshow/layout/types';
import { createPhotoStore, type PhotoStore } from '../../slideshow/pictures';
import { createSlideshowRenderer, type SlideshowRenderer, type SlideshowView } from '../../slideshow/renderer';
import { PER_SCENE } from '../../slideshow/timeline';

/** A picked photo: its place in the show, and where its card is on the page. */
export interface PickedPhoto {
  index: number;
  x: number;
  y: number;
  size: number;
}

export interface SlideshowStageHandle {
  /** The show at any time and size. A video moves; a picture shows the moment. Null until the first photos are there. */
  frames(width: number, height: number, forVideo: boolean): FrameSource | null;
}

/** A movement of more than this is not a tap, and one of more than `SWIPE_PX` across is a swipe. */
const TAP_PX = 6;
const SWIPE_PX = 60;
/** A picture that has not loaded has this shape. */
const ASPECT = 1.5;

/** Puts the best loaded picture of a photo into a view, unless the view has it. */
const place = async (pictures: PhotoStore, view: SlideshowView, index: number, still: () => boolean) => {
  const sharp = pictures.sharp(index);
  if (pictures.failed(index) || !still() || view.has(index, sharp)) return;
  const bitmap = await pictures.bitmap(index, view.layer);
  // A late thumbnail never replaces an original.
  if (still() && (sharp || !view.has(index, true))) view.setPhoto(index, bitmap, pictures.aspect(index)!, sharp);
  bitmap.close();
};

/** The original over the thumbnail. */
const improve = async (pictures: PhotoStore, view: SlideshowView, index: number, still: () => boolean) => {
  await pictures.load(index);
  if (pictures.failed(index) || !still()) return;
  if (await pictures.sharpen(index)) await place(pictures, view, index, still);
};

export default function SlideshowStage({
  ref,
  ...props
}: {
  ref?: Ref<SlideshowStageHandle>;
  /** The thumbnails of the picked photos, in show order. */
  thumbnails: string[];
  /** The ids of the same photos, for their originals. */
  ids: string[];
  look: Look;
  seed: number;
  scenes: number;
  player: Player;
  /** The time that shows with reduced motion. */
  still: number | null;
  /** Nothing moves: a card is open, or a video is made. */
  locked: boolean;
  full: boolean;
  /** The controls are hidden: a press that starts now picks nothing. */
  quiet?: boolean;
  label: string;
  onPick: (picked: PickedPhoto) => void;
  onStep: (by: 1 | -1) => void;
  /** The first photos are on screen. */
  onReady: (ready: boolean) => void;
  /** `pictures`: no photo of the first scenes loaded. `device`: the browser cannot draw. */
  onError: (what: 'pictures' | 'device') => void;
}) {
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const renderer = useRef<SlideshowRenderer | null>(null);
  const store = useRef<PhotoStore | null>(null);
  const size = useRef({ width: 0, height: 0 });
  const frame = useRef(0);
  const shown = useRef<Frame | null>(null);
  const ready = useRef(false);
  /** The photos that the screen asked for, as one text. */
  const wanted = useRef('');
  const request = useRef<() => void>(() => {});

  /** The frame of the show at `t` for a screen of a size. The screen, a picture and a video use this one path. */
  const frameAt = (t: number, width: number, height: number, motion: boolean) => {
    const { look, seed, scenes, thumbnails } = latest.current;
    return buildFrame({
      look, seed, t, scenes, photos: thumbnails.length, motion,
      aspect: (i) => store.current?.aspect(i) ?? ASPECT,
      ...frameSize(width, height),
    });
  };

  /** Loads the photos around the time `t` into the screen, and the files of the scene after them. */
  const feed = (t: number) => {
    const target = renderer.current;
    const pictures = store.current;
    if (!target || !pictures) return;
    const { scenes, thumbnails } = latest.current;
    const ids = visiblePhotos(t, scenes, thumbnails.length);
    const key = ids.join();
    if (key === wanted.current) return;
    wanted.current = key;
    const current = () => wanted.current === key && store.current === pictures && renderer.current === target;
    void Promise.all(
      ids.map((i) =>
        pictures
          .load(i)
          .then(() => place(pictures, target, i, current))
          .catch(() => {})
          .then(() => request.current())
      )
    ).then(() => {
      if (!current()) return;
      const last = ids[ids.length - 1];
      for (let i = last + 1; i <= Math.min(thumbnails.length - 1, last + PER_SCENE); i++) void pictures.load(i);
      // The show does not wait for the originals.
      for (const i of ids)
        void improve(pictures, target, i, current)
          .catch(() => {})
          .then(() => request.current());
      for (let i = last + 1; i <= Math.min(thumbnails.length - 1, last + PER_SCENE); i++) void pictures.sharpen(i);
      if (ready.current) return;
      if (ids.every((i) => pictures.failed(i))) return latest.current.onError('pictures');
      ready.current = true;
      latest.current.onReady(true);
      latest.current.player.start(Date.now());
      request.current();
    });
  };

  useLayoutEffect(() => {
    const loop = () => {
      frame.current = 0;
      const { player, still, locked, look } = latest.current;
      const target = renderer.current;
      if (document.hidden || !target || size.current.width === 0) return;
      player.tick(Date.now());
      const t = still ?? player.get().t;
      feed(t);
      shown.current = frameAt(t, size.current.width, size.current.height, still === null);
      target.draw(shown.current, look);
      // A show that stands still draws again only after a change.
      if (still === null && !locked && player.running(Date.now())) request.current();
    };
    request.current = () => {
      frame.current ||= requestAnimationFrame(loop);
    };
    request.current();
    const wake = () => request.current();
    document.addEventListener('visibilitychange', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      request.current = () => {};
    };
    // `feed` and `frameAt` read refs only.
  }, []);

  // Never draw inside the listener: React can still hold the old props.
  useEffect(() => props.player.subscribe(() => request.current()), [props.player]);
  useEffect(() => {
    request.current();
  }, [props.look, props.seed, props.scenes, props.still, props.locked, props.full]);

  // A new list of photos starts with an empty store.
  const list = props.thumbnails.join();
  useEffect(() => {
    store.current = createPhotoStore(latest.current.thumbnails, latest.current.ids);
    wanted.current = '';
    ready.current = false;
    latest.current.onReady(false);
    renderer.current?.clear();
    request.current();
    return () => {
      store.current?.destroy();
      store.current = null;
    };
  }, [list]);

  // The canvas is new for each renderer, so a late renderer cannot touch the canvas of the next one.
  useEffect(() => {
    const element = document.createElement('canvas');
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', latest.current.label);
    element.style.cssText = 'display:block;width:100%;height:100%';
    surface.current!.prepend(element);
    canvas.current = element;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      size.current = { width, height };
      renderer.current?.resize(width, height, Math.min(window.devicePixelRatio || 1, 2));
      request.current();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    let closed = false;
    const fail = () => {
      if (!closed) latest.current.onError('device');
    };
    createSlideshowRenderer(element, fail).then((created) => {
      if (closed) return created.destroy();
      renderer.current = created;
      wanted.current = '';
      measure();
    }, fail);
    return () => {
      closed = true;
      observer.disconnect();
      window.removeEventListener('resize', measure);
      renderer.current?.destroy();
      renderer.current = null;
      element.remove();
    };
  }, []);

  useImperativeHandle(ref, () => ({
    frames(width, height, forVideo) {
      if (!renderer.current || !ready.current) return null;
      const { look, scenes, thumbnails, still } = latest.current;
      const snapshot = renderer.current.snapshot(width, height);
      const motion = forVideo || still === null;
      return {
        canvas: snapshot.canvas,
        // The source has its own photos, so it cannot disturb the screen. It waits for the originals.
        async prepare(t) {
          const pictures = store.current!;
          const missing = visiblePhotos(t, scenes, thumbnails.length).filter(
            (i) => !snapshot.has(i, true) && !(snapshot.has(i) && pictures.sharpFailed(i))
          );
          if (missing.length === 0) return;
          await inParallel(missing, PARALLEL, new AbortController().signal, async (i) => {
            await improve(pictures, snapshot, i, () => true);
            await place(pictures, snapshot, i, () => true);
          });
        },
        draw: (t) => snapshot.draw(frameAt(t, width, height, motion), look),
        destroy: () => snapshot.destroy(),
      };
    },
    // The methods read refs only.
  }), []);

  /** The press that runs now. A second finger ends it. */
  const press = useRef<{ id: number; x: number; y: number; quiet: boolean } | null>(null);
  const fingers = useRef(new Set<number>());
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    fingers.current.add(event.pointerId);
    press.current =
      fingers.current.size === 1
        ? { id: event.pointerId, x: event.clientX, y: event.clientY, quiet: latest.current.quiet === true }
        : null;
  };
  const onPointerUp = (event: PointerEvent) => {
    fingers.current.delete(event.pointerId);
    const from = press.current;
    if (!from || from.id !== event.pointerId) return;
    press.current = null;
    if (from.quiet || latest.current.locked) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    // A swipe to the left goes on, as in a photo list.
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) return latest.current.onStep(dx < 0 ? 1 : -1);
    const now = shown.current;
    if (Math.hypot(dx, dy) > TAP_PX || !now) return;
    const rect = canvas.current!.getBoundingClientRect();
    const unit = now.width / Math.max(1, rect.width);
    const index = photoAt(now, (event.clientX - rect.left) * unit, (event.clientY - rect.top) * unit);
    if (index === null) return;
    const card = now.sprites.find((s) => s.kind === 'photo' && s.photo === index && s.blur < 2.5)!;
    latest.current.onPick({ index, x: rect.left + card.x / unit, y: rect.top + card.y / unit, size: card.w / unit });
  };

  return (
    <div
      ref={surface}
      className="pdx-mosaic-stage pdx-slideshow-stage"
      style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={(event) => {
        fingers.current.delete(event.pointerId);
        press.current = null;
      }}
    />
  );
}
