import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactElement,
  type Ref,
} from 'react';
import { boardFor, cellAt, TOUCH_LIFT, type Board } from '../../mosaic/board';
import type { FrameSource } from '../../mosaic/capture';
import { buildMove, shotOf, type MoveKind } from '../../mosaic/frames';
import { arrange, gridFor, type Rgb, type TileColor, type TileInstance } from '../../mosaic/layout';
import { inParallel, loadPortrait, loadTile, PARALLEL } from '../../mosaic/pictures';
import type { Player } from '../../mosaic/player';
import { createRenderer, type MosaicRenderer } from '../../mosaic/renderer';
import { randomSeed, shimmerAt, shimmerOfShow } from '../../mosaic/shimmer';
import { faceOf, holdOf, holdStart, MOVE_MS, momentAt } from '../../mosaic/timeline';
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
  colors: (TileColor | null)[];
  /** Pictures that wait for the renderer, or for this list to show. */
  waiting: Map<number, ImageBitmap>;
}

export interface StageHandle {
  /**
   * The shown mosaic at any time, at a square size. Null until every photo and portrait is ready. `shimmer` adds the
   * light of the still faces.
   */
  frames(size: number, shimmer?: boolean): FrameSource | null;
}

/** The layouts of one list of photos: one for each person. */
interface Layouts {
  pictures: Pictures;
  /** True if they use the colours of the finished list. */
  complete: boolean;
  byPerson: Map<string, TileInstance[]>;
}

/** What is on screen. */
interface Drawn {
  key: string;
  layouts: Layouts;
  /** The selected people, as one text. */
  cast: string;
  person: string;
  tiles: TileInstance[];
}

/** A short movement on the wall clock, for a change that the timeline does not know. */
interface Bridge {
  data: Float32Array<ArrayBuffer>;
  kind: MoveKind;
  start: number;
  /** The show time under the bridge. A seek ends the bridge. */
  t: number;
}

/** The flight starts at this share of the pictures, or after the wait with 1 picture or more. */
const FLIGHT_SHARE = 0.6;
const FLIGHT_WAIT_MS = 3000;
/** A finger that moves less than this taps. */
const TAP_PX = 10;

const isComplete = (p: Pictures) => p.loaded.size + p.failed.size === p.photos.length;
const drop = (p: Pictures) => {
  for (const bitmap of p.waiting.values()) bitmap.close();
  p.waiting.clear();
};

export default function MosaicStage(props: {
  ref?: Ref<StageHandle>;
  /** Tells when every photo and portrait of the shown mosaic is ready, and when that ends. */
  onComplete?: (complete: boolean) => void;
  /** The selected people, each with a cover. A face of the show is a place in this list. */
  people: PersonSummary[];
  photos: MosaicPhoto[];
  player: Player;
  /** True while the card is open: no lens and no picks. */
  locked: boolean;
  /** The mosaic uses the whole height, and the controls lie over it. */
  full?: boolean;
  /** The controls are hidden: a tap only brings them back. */
  quiet?: boolean;
  label: string;
  onPick: (picked: Picked) => void;
  onError: (kind: 'pictures' | 'device') => void;
}): ReactElement {
  const { people, photos, player, locked, label, ref } = props;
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
  const layouts = useRef<Layouts | null>(null);
  const drawn = useRef<Drawn | null>(null);
  const bridge = useRef<Bridge | null>(null);
  /** When the first layout was drawn, and the timer for a slow flight. */
  const waiting = useRef<{ since: number; timer: number } | null>(null);
  const frame = useRef(0);
  /** The face that is still on screen, when it became still on the wall clock, and the seed of its shimmer. */
  const idle = useRef<{ face: string; since: number; seed: number } | null>(null);
  const lensOpen = useRef(false);
  const reported = useRef(false);
  const press = useRef<{ x: number; y: number; moved: boolean; wake: boolean } | null>(null);
  const failed = useRef(false);
  useLayoutEffect(() => {
    latest.current = props;
  });

  const fail = useCallback((kind: 'pictures' | 'device') => {
    if (failed.current) return;
    failed.current = true;
    latest.current.onError(kind);
  }, []);

  /** The lens and picks need a finished face that stays. */
  const stillFace = useCallback(() => {
    const now = latest.current.player.get();
    return now.started && !bridge.current && momentAt(now.t, now.faces, now.holds).kind === 'hold';
  }, []);

  const closeLens = useCallback(() => {
    if (!lensOpen.current) return;
    lensOpen.current = false;
    renderer.current?.setLens(null, null);
    if (!latest.current.locked) latest.current.player.setBusy(false, Date.now());
  }, []);

  /** The layout of one person, from the cache. Null until the portrait is ready. */
  const tilesOf = useCallback(
    (current: Layouts, person: string) => {
      const known = current.byPerson.get(person);
      if (known) return known;
      const portrait = portraits.current.get(person);
      if (!portrait) return null;
      const { pictures, complete } = current;
      // While the pictures load, each photo has its place. A finished list leaves out the failed ones.
      const usable = pictures.photos.map((_, i) => i).filter((i) => !complete || !pictures.failed.has(i));
      const tiles = arrange(usable, pictures.colors, portrait, side);
      current.byPerson.set(person, tiles);
      return tiles;
    },
    [side]
  );

  /** True if nothing of the asked mosaic still loads. */
  const isReady = useCallback(() => {
    const { people: selected, photos: asked } = latest.current;
    const pictures = live.current;
    return (
      renderer.current !== null &&
      pictures !== null &&
      pictures.photos === asked &&
      isComplete(pictures) &&
      pictures.loaded.size > 0 &&
      selected.every((p) => portraits.current.has(p.id))
    );
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      frames(size, shimmer) {
        if (!isReady()) return null;
        const selected = latest.current.people;
        const own: Layouts = { pictures: live.current!, complete: true, byPerson: new Map() };
        const layoutsOfAll = selected.map((p) => tilesOf(own, p.id)!);
        const snapshot = renderer.current!.snapshot(size);
        const { holds } = latest.current.player.get();
        const seed = randomSeed();
        let drawnKey = '';
        return {
          canvas: snapshot.canvas,
          // The timeline only: no bridge, no lens and full motion, also with reduced motion.
          draw(t) {
            const shot = shotOf(momentAt(t, selected.length, holds));
            const key = `${shot.from}|${shot.to}`;
            if (key !== drawnKey) {
              const from = shot.from === null ? null : layoutsOfAll[shot.from];
              snapshot.setMove(buildMove(from, layoutsOfAll[shot.to], shot.kind, side), shot.kind);
              drawnKey = key;
            }
            snapshot.draw(shot.progress, shimmer ? shimmerOfShow(t, selected.length, holds, seed) : undefined);
          },
          destroy: () => snapshot.destroy(),
        };
      },
    }),
    [side, isReady, tilesOf]
  );

  /** Draws the moment of the player. Returns without a drawing while something still loads. */
  const draw = useCallback(
    (time: number) => {
      const { player: show, people: selected } = latest.current;
      const ready = isReady();
      if (ready !== reported.current) {
        reported.current = ready;
        latest.current.onComplete?.(ready);
      }
      const pictures = live.current;
      const target = renderer.current;
      if (!target || !pictures || selected.length === 0) return;
      let state = show.get();
      let moment = momentAt(state.t, state.faces, state.holds);
      const inRange = (face: number) => Math.min(face, selected.length - 1);

      // A finished list gets new layouts, but never in the middle of a movement.
      const complete = isComplete(pictures);
      let current = layouts.current;
      if (!current || current.pictures !== pictures || (current.complete !== complete && !(state.started && moment.kind === 'move')))
        current = { pictures, complete, byPerson: new Map() };
      layouts.current = current;

      const tilesFor = (face: number) => tilesOf(current, selected[inRange(face)].id);

      const was = drawn.current;
      const cast = selected.map((p) => p.id).join(',');
      const person = selected[inRange(faceOf(moment))].id;
      const replaced = was !== null && (was.layouts.pictures !== pictures || was.cast !== cast);
      const finished = was !== null && !replaced && was.layouts !== current;
      const jumped = was !== null && state.reduced && was.person !== person;
      const bridged = state.started && moment.kind !== 'intro' && (replaced || finished || jumped);
      if (bridged) {
        const face = inRange(faceOf(moment));
        const to = tilesFor(face);
        if (!to) return;
        // A new list or new people: stay on the finished current face.
        if (replaced) {
          show.goTo(face, time);
          state = show.get();
          moment = momentAt(state.t, state.faces, state.holds);
        }
        const kind: MoveKind = state.reduced || !replaced ? 'fade' : 'morph';
        bridge.current = { data: buildMove(was!.tiles, to, kind, side), kind, start: time, t: state.t };
        show.hold(MOVE_MS, time);
        closeLens();
        target.setMove(bridge.current.data, kind);
        drawn.current = { key: 'bridge', layouts: current, cast, person, tiles: to };
      }

      const wasIdle = idle.current;
      idle.current = null;
      const running = bridge.current;
      if (running) {
        const progress = (time - running.start) / MOVE_MS;
        if (progress < 1 && running.t === state.t) return target.draw(Math.max(0, progress));
        bridge.current = null;
      }

      // Before the flight, the finished face shows.
      const face = inRange(faceOf(moment));
      const shot = state.started ? shotOf(moment) : shotOf({ kind: 'hold', face });
      const to = tilesFor(shot.to);
      const from = shot.from === null ? null : tilesFor(shot.from);
      if (!to || (shot.from !== null && !from)) return;
      const key = `${cast}|${shot.from === null ? '' : inRange(shot.from)}|${inRange(shot.to)}|${shot.kind}`;
      if (drawn.current?.key !== key || drawn.current.layouts !== current)
        target.setMove(buildMove(from, to, shot.kind, side), shot.kind);
      // The tiles of the face that the show names, for picks and for the next bridge.
      const tiles = shot.from !== null && inRange(shot.from) === face ? from! : to;
      drawn.current = { key, layouts: current, cast, person, tiles };
      // A held face shimmers. The light runs on the wall clock, so it goes on in pause.
      let light;
      if (state.started && !state.reduced && !latest.current.locked && moment.kind === 'hold') {
        const still = `${cast}|${face}`;
        const elapsed = state.t - holdStart(moment.face, state.holds);
        idle.current = wasIdle?.face === still ? wasIdle : { face: still, since: time - elapsed, seed: randomSeed() };
        const moves = !state.paused && state.faces > 1;
        light = shimmerAt(
          (time - idle.current.since) / 1000,
          moves ? (holdOf(state.holds, moment.face) - elapsed) / 1000 : Infinity,
          idle.current.seed
        );
      }
      target.draw(shot.progress, light);
      if (moment.kind !== 'hold') closeLens();

      if (state.started) return;
      waiting.current ??= {
        since: time,
        timer: window.setTimeout(() => request.current(), FLIGHT_WAIT_MS),
      };
      const share = pictures.loaded.size / pictures.photos.length;
      const late = time - waiting.current.since >= FLIGHT_WAIT_MS || complete;
      if (state.reduced || share >= FLIGHT_SHARE || (late && pictures.loaded.size > 0)) show.start(time);
    },
    [side, closeLens, isReady, tilesOf]
  );

  /** Asks for one frame. The loop goes on while the show or a bridge moves. */
  const request = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const loop = () => {
      frame.current = 0;
      const time = Date.now();
      const show = latest.current.player;
      show.tick(time);
      draw(time);
      if (show.running(time) || bridge.current || idle.current) request.current();
    };
    request.current = () => {
      frame.current ||= requestAnimationFrame(loop);
    };
    request.current();
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      window.clearTimeout(waiting.current?.timer);
      waiting.current = null;
      request.current = () => {};
    };
  }, [draw]);

  // Never draw inside the listener: React can still hold the old people.
  useEffect(() => player.subscribe(() => request.current()), [player]);

  const upload = useCallback(() => {
    const pictures = live.current;
    if (!renderer.current || !pictures) return;
    for (const [photo, bitmap] of pictures.waiting) {
      renderer.current.setPicture(photo, bitmap);
      bitmap.close();
    }
    pictures.waiting.clear();
  }, []);

  /** Places the board again, also when only the room for the controls changes. */
  const remeasure = useRef<() => void>(() => {});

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
      board.current = boardFor(width, height, latest.current.full);
      renderer.current?.resize(width, height, Math.min(window.devicePixelRatio || 1, 2), board.current);
    };
    remeasure.current = measure;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);

    let closed = false;
    createRenderer(element, side, () => fail('device')).then(
      (created) => {
        if (closed) return created.destroy();
        renderer.current = created;
        drawn.current = null;
        measure();
        upload();
        request.current();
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
  }, [side, fail, upload]);

  useEffect(() => {
    remeasure.current();
    request.current();
  }, [props.full]);

  // A new list or new people can end the ready state without any other event.
  useEffect(() => {
    request.current();
  }, [people, photos]);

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
          request.current();
        },
        () => {
          if (!abort.signal.aborted) fail('pictures');
        }
      );
    }
    // The same face number can now mean another person.
    request.current();
    return () => abort.abort();
  }, [people, side, fail]);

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
    request.current();

    const settled = () => {
      const ready = pictures.loaded.size / photos.length >= FLIGHT_SHARE || (isComplete(pictures) && pictures.loaded.size > 0);
      if (next.current === pictures && ready) show();
      if (live.current === pictures) {
        upload();
        request.current();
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
  }, [photos, upload, fail]);

  useEffect(() => {
    if (!locked) return;
    closeLens();
    player.setBusy(true, Date.now());
    return () => player.setBusy(false, Date.now());
  }, [locked, player, closeLens]);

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
    if (!stillFace() || locked || cell === null) return closeLens();
    renderer.current?.setLens({ x, y }, cell);
    if (lensOpen.current) return;
    lensOpen.current = true;
    player.setBusy(true, Date.now());
  };

  const onPointerUp = (event: PointerEvent) => {
    const down = press.current;
    press.current = null;
    if (event.pointerType === 'touch') closeLens();
    if (!down || down.moved || down.wake || locked) return;
    const now = player.get();
    // A click during the intro shows the finished face.
    if (now.started && momentAt(now.t, now.faces, now.holds).kind === 'intro') return player.goTo(0, Date.now());
    if (!stillFace()) return;
    const { x, y, rect } = place(event);
    const cell = cellAt(board.current, side, x, y);
    const tile = drawn.current?.tiles.find((t) => t.cell === cell);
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
        if (event.button === 0)
          press.current = { x: event.clientX, y: event.clientY, moved: false, wake: latest.current.quiet === true };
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
