import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import { boardFor, cellAt, TOUCH_LIFT, type Board } from '../../mosaic/board';
import { arrange, gridFor, type Rgb, type TileInstance } from '../../mosaic/layout';
import { inParallel, loadPortrait, loadTile, PARALLEL } from '../../mosaic/pictures';
import { createRenderer, type MosaicRenderer, type Transition } from '../../mosaic/renderer';
import { FLIGHT_SHARE, INTRO_MS, MORPH_MS, type Show, type ShowEvent } from '../../mosaic/show';
import type { MosaicPhoto, PersonSummary } from '../../types/api';

export interface Picked {
  photo: MosaicPhoto;
  /** Centre of the tile in the viewport. */
  x: number;
  y: number;
  /** Width of the tile in CSS pixels. */
  size: number;
}

/** One list of photos while it loads and shows. The place of a photo in the list is its place in the atlas. */
interface Pictures {
  photos: MosaicPhoto[];
  abort: AbortController;
  loaded: Set<number>;
  failed: Set<number>;
  colors: (Rgb | null)[];
  /** Pictures that wait for the renderer, or for this list to show. */
  waiting: Map<number, ImageBitmap>;
}

interface Applied {
  person: string;
  pictures: Pictures;
  phase: Show['phase'];
  /** The layout on screen uses every photo that loaded. */
  complete: boolean;
  /** When the last flight started. */
  flewAt: number;
}

const TICK_MS = 250;
/** An intro that ends earlier than this before its time was skipped. */
const SKIP_MARGIN_MS = 200;
/** A finger that moves less than this taps. */
const TAP_PX = 10;

const isComplete = (p: Pictures) => p.loaded.size + p.failed.size === p.photos.length;
const drop = (p: Pictures) => {
  for (const bitmap of p.waiting.values()) bitmap.close();
  p.waiting.clear();
};

export default function MosaicStage(props: {
  /** The selected people, each with a cover. `show.face` is a place in this list. */
  people: PersonSummary[];
  photos: MosaicPhoto[];
  show: Show;
  dispatch: (e: ShowEvent) => void;
  /** True while the card is open: no lens and no picks. */
  locked: boolean;
  label: string;
  onPick: (picked: Picked) => void;
  onError: (kind: 'pictures' | 'device') => void;
}): ReactElement {
  const { people, photos, show, locked, label } = props;
  const [side] = useState(() => gridFor(window.innerWidth));
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const renderer = useRef<MosaicRenderer | null>(null);
  const board = useRef<Board>({ x: 0, y: 0, size: side });
  const latest = useRef(props);
  const portraits = useRef(new Map<string, Rgb[]>());
  /** The list on screen, and a newer list that still loads. */
  const live = useRef<Pictures | null>(null);
  const next = useRef<Pictures | null>(null);
  const applied = useRef<Applied | null>(null);
  const tiles = useRef<TileInstance[]>([]);
  const lensOpen = useRef(false);
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const failed = useRef(false);
  useLayoutEffect(() => {
    latest.current = props;
  });

  const fail = useCallback((kind: 'pictures' | 'device') => {
    if (failed.current) return;
    failed.current = true;
    latest.current.onError(kind);
  }, []);

  /** Sends the renderer the layout that the show asks for, if it changed. */
  const sync = useCallback(() => {
    const { show: now, people: selected } = latest.current;
    const pictures = live.current;
    const person = selected[now.face]?.id;
    const target = person === undefined ? undefined : portraits.current.get(person);
    if (!renderer.current || !pictures || !target) return;

    const was = applied.current;
    const complete = isComplete(pictures);
    const change: Transition = { kind: now.reduced ? 'fade' : 'morph', ms: MORPH_MS };
    const jump: Transition = { kind: 'none', ms: 0 };
    const skipped = was?.phase === 'intro' && now.phase === 'rest' && Date.now() - was.flewAt < INTRO_MS - SKIP_MARGIN_MS;
    let transition: Transition | null = null;
    if (now.phase === 'intro' && was?.phase !== 'intro') transition = { kind: 'intro', ms: INTRO_MS };
    else if (!was) transition = jump;
    else if (was.person !== person || was.pictures !== pictures) transition = now.phase === 'loading' ? jump : change;
    else if (skipped || (was.phase === 'loading' && now.phase === 'rest')) transition = jump;
    // Late photos join a flight that still runs. At rest they fade in, so the mosaic does not change at once.
    else if (complete && !was.complete)
      transition = now.phase === 'intro' ? { kind: 'keep', ms: 0 } : now.phase === 'loading' ? jump : { kind: 'fade', ms: MORPH_MS };

    applied.current = {
      person,
      pictures,
      phase: now.phase,
      complete: transition ? complete : (was?.complete ?? complete),
      flewAt: transition?.kind === 'intro' ? Date.now() : (was?.flewAt ?? 0),
    };
    if (!transition) return;
    // While the pictures load, each tile has a place for its photo. After that, only loaded photos fly.
    const all = pictures.photos.map((_, i) => i).filter((i) => !pictures.failed.has(i));
    const usable = now.phase === 'loading' || pictures.loaded.size === 0 ? all : all.filter((i) => pictures.loaded.has(i));
    tiles.current = arrange(usable, pictures.colors, target, side);
    renderer.current.setLayout(tiles.current, transition);
    if (!was) {
      // The first layout is on screen, so the flight may start.
      latest.current.dispatch({ type: 'ready' });
      latest.current.dispatch({ type: 'progress', share: pictures.loaded.size / pictures.photos.length, now: Date.now() });
    } else if (now.phase === 'rest' && transition.ms > 0) {
      // No lens and no picks while the tiles move.
      latest.current.dispatch({ type: 'move', now: Date.now() });
    }
  }, [side]);

  const upload = useCallback(() => {
    const pictures = live.current;
    if (!renderer.current || !pictures) return;
    for (const [photo, bitmap] of pictures.waiting) {
      renderer.current.setPicture(photo, bitmap);
      bitmap.close();
    }
    pictures.waiting.clear();
  }, []);

  const closeLens = useCallback(() => {
    if (!lensOpen.current) return;
    lensOpen.current = false;
    renderer.current?.setLens(null, null);
    if (!latest.current.locked) latest.current.dispatch({ type: 'busy', busy: false, now: Date.now() });
  }, []);

  // The canvas is new for each renderer, so a late renderer cannot touch the canvas of the next one.
  useEffect(() => {
    const element = document.createElement('canvas');
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', latest.current.label);
    element.style.cssText = 'display:block;width:100%;height:100%';
    surface.current!.append(element);
    canvas.current = element;

    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      board.current = boardFor(width, height, side);
      renderer.current?.resize(width, height, Math.min(window.devicePixelRatio || 1, 2), board.current);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);

    let closed = false;
    createRenderer(element, side, () => fail('device')).then(
      (created) => {
        if (closed) return created.destroy();
        renderer.current = created;
        applied.current = null;
        measure();
        upload();
        sync();
      },
      () => {
        if (!closed) fail('device');
      }
    );
    return () => {
      closed = true;
      observer.disconnect();
      window.removeEventListener('resize', measure);
      renderer.current?.destroy();
      renderer.current = null;
      element.remove();
    };
  }, [side, fail, upload, sync]);

  useEffect(() => {
    canvas.current?.setAttribute('aria-label', label);
  }, [label]);

  useEffect(() => {
    const abort = new AbortController();
    for (const person of people) {
      if (portraits.current.has(person.id)) continue;
      loadPortrait(person.cover!, side, abort.signal).then(
        (colors) => {
          if (abort.signal.aborted) return;
          portraits.current.set(person.id, colors);
          sync();
        },
        () => {
          if (!abort.signal.aborted) fail('pictures');
        }
      );
    }
    // The same face number can now mean another person.
    sync();
    return () => abort.abort();
  }, [people, side, sync, fail]);

  useEffect(() => {
    const pictures: Pictures = {
      photos,
      abort: new AbortController(),
      loaded: new Set(),
      failed: new Set(),
      colors: photos.map(() => null),
      waiting: new Map(),
    };
    const show = () => {
      if (live.current) drop(live.current);
      live.current = pictures;
      next.current = null;
      upload();
    };
    // A list with nothing to show gives way at once.
    if (!live.current || live.current.loaded.size === 0) show();
    else next.current = pictures;
    if (photos.length === 0) fail('pictures');
    sync();

    const settled = () => {
      const ready = pictures.loaded.size / photos.length >= FLIGHT_SHARE || (isComplete(pictures) && pictures.loaded.size > 0);
      if (next.current === pictures && ready) show();
      if (live.current === pictures) {
        upload();
        latest.current.dispatch({ type: 'progress', share: pictures.loaded.size / photos.length, now: Date.now() });
        sync();
      }
      if (isComplete(pictures) && pictures.loaded.size === 0) fail('pictures');
    };
    void inParallel(photos, PARALLEL, pictures.abort.signal, async (photo, index) => {
      try {
        const tile = await loadTile(photo.thumbnailUrl, pictures.abort.signal);
        if (pictures.abort.signal.aborted) return tile.bitmap.close();
        pictures.loaded.add(index);
        pictures.colors[index] = tile.color;
        pictures.waiting.set(index, tile.bitmap);
      } catch (error) {
        if (pictures.abort.signal.aborted) return;
        pictures.failed.add(index);
        settled();
        throw error;
      }
      settled();
    });
    return () => {
      pictures.abort.abort();
      // The list on screen stays until a newer list replaces it. Its waiting pictures are not needed after close.
      drop(pictures);
    };
  }, [photos, sync, upload, fail]);

  // A new phase or face can ask for a new layout.
  useEffect(() => {
    sync();
    if (show.phase !== 'rest') closeLens();
  }, [show.phase, show.face, sync, closeLens]);

  useEffect(() => {
    if (!locked) return;
    closeLens();
    latest.current.dispatch({ type: 'busy', busy: true, now: Date.now() });
    return () => latest.current.dispatch({ type: 'busy', busy: false, now: Date.now() });
  }, [locked, closeLens]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) latest.current.dispatch({ type: 'tick', now: Date.now() });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const place = (event: PointerEvent) => {
    const rect = canvas.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, rect };
  };

  const onPointerMove = (event: PointerEvent) => {
    const down = press.current;
    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) >= TAP_PX) down.moved = true;
    const touch = event.pointerType === 'touch';
    if (touch && !down?.moved) return;
    const { x, y: under } = place(event);
    const y = touch ? under - TOUCH_LIFT : under;
    const cell = cellAt(board.current, side, x, y);
    if (show.phase !== 'rest' || locked || cell === null) return closeLens();
    renderer.current?.setLens({ x, y }, cell);
    if (lensOpen.current) return;
    lensOpen.current = true;
    latest.current.dispatch({ type: 'busy', busy: true, now: Date.now() });
  };

  const onPointerUp = (event: PointerEvent) => {
    const down = press.current;
    press.current = null;
    if (event.pointerType === 'touch') closeLens();
    if (!down || down.moved || locked) return;
    if (show.phase === 'intro') return latest.current.dispatch({ type: 'skip', now: Date.now() });
    if (show.phase !== 'rest') return;
    const { x, y, rect } = place(event);
    const cell = cellAt(board.current, side, x, y);
    const tile = tiles.current.find((t) => t.cell === cell);
    const pictures = live.current;
    if (cell === null || !tile || !pictures?.loaded.has(tile.photo)) return;
    const size = board.current.size / side;
    latest.current.onPick({
      photo: pictures.photos[tile.photo],
      x: rect.left + board.current.x + ((cell % side) + 0.5) * size,
      y: rect.top + board.current.y + (Math.floor(cell / side) + 0.5) * size,
      size,
    });
  };

  return (
    <div
      ref={surface}
      className="pdx-mosaic-stage"
      style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
      onPointerDown={(event) => {
        if (event.button === 0) press.current = { x: event.clientX, y: event.clientY, moved: false };
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={closeLens}
      onPointerCancel={() => {
        press.current = null;
        closeLens();
      }}
    />
  );
}
