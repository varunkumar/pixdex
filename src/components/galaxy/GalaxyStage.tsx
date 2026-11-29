import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type PointerEvent, type Ref } from 'react';
import { ease, moveOnScreen, orbit, project, type Camera } from '../../galaxy/camera';
import { pickLabels, type Label } from '../../galaxy/labels';
import type { Point } from '../../galaxy/layout';
import { pickAt, type Hit } from '../../galaxy/pick';
import { createGalaxyRenderer, type GalaxyRenderer } from '../../galaxy/renderer';
import { buildScene, FACE_FLOATS, type Scene, type Selection } from '../../galaxy/scene';
import { momentOf, showMs, type GalaxyMoment } from '../../galaxy/timeline';
import type { FrameSource } from '../../mosaic/capture';
import { inParallel, loadFaceBitmap, PARALLEL } from '../../mosaic/pictures';
import type { Player } from '../../mosaic/player';
import type { GalaxyData, SerializedFace } from '../../types/api';

export interface GalaxyStageHandle {
  /**
   * The galaxy at any time of the show, at a square size, with no selection. A video turns its own camera; a picture
   * keeps the angle of the viewer. Null until every face picture has settled.
   */
  frames(size: number, forVideo: boolean): FrameSource | null;
}

/** A movement of more than this is a drag, not a tap. */
const TAP_PX = 6;
export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 4;
/** The zoom on a selected person. */
const PERSON_ZOOM = 1.8;
/** Radians for each pixel of a drag, and for each second of the slow turn. */
const DRAG_TURN = 0.006;
const SPIN = 0.09;
const SPIN_NEAR = 0.045;
const MAX_PITCH = 1.2;
/** The share of the way that the camera still has to go after one second. */
const EASE_LEFT = 0.02;
/** The show starts when the face pictures are there, or after this time. */
const START_WAIT_MS = 1500;
/** A face cannot go farther from the middle than this, in galaxy radii. */
const MAX_FAR = 1.6;
/** The width and height of an exported frame in scene pixels: faces then look as on a phone. */
const EXPORT_PX = 540;
/** A face of this radius shows its name. */
const NAME_PX = 14;

interface Gesture {
  /** The place of the first press. */
  x: number;
  y: number;
  moved: boolean;
  quiet: boolean;
  /** The face under the first press, and where its centre is from that press. */
  grab: { id: string; dx: number; dy: number } | null;
  dragging: boolean;
}

const zoomed = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export default function GalaxyStage({
  ref,
  ...props
}: {
  ref?: Ref<GalaxyStageHandle>;
  data: GalaxyData;
  layout: Map<string, Point>;
  groups: Map<string, number>;
  people: { id: string; name: string; cover: SerializedFace | null }[];
  years: number[];
  yearMs: number;
  player: Player;
  selection: Selection;
  /** The camera at the start. */
  camera: Camera;
  /** The places that the viewer gave to faces. */
  moved: Record<string, Point>;
  /** Nothing moves: a card is open, or a video is made. */
  locked: boolean;
  full: boolean;
  /** The controls are hidden: a press that starts now picks nothing. */
  quiet?: boolean;
  reduced: boolean;
  label: string;
  onPick: (hit: Hit | null) => void;
  /** The viewer moved the camera. */
  onCamera: (camera: Camera) => void;
  /** The viewer moved a face. */
  onMove: (id: string, place: Point) => void;
  /** Every face picture has loaded or failed. */
  onReady: (ready: boolean) => void;
  onError: () => void;
}) {
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const renderer = useRef<GalaxyRenderer | null>(null);
  const size = useRef({ width: 0, height: 0 });
  const camera = useRef<Camera>(props.camera);
  const zoom = useRef(props.camera.zoom);
  /** The slow turn stops for good at the first touch. */
  const spinning = useRef(true);
  const unfold = useRef(props.selection.kind === 'link' ? 1 : 0);
  const scene = useRef<Scene | null>(null);
  /** The moved places, with the drag that runs now. */
  const moved = useRef(props.moved);
  const frame = useRef(0);
  const last = useRef(0);
  /** One gesture lasts from the first press to the last release. */
  const gesture = useRef<Gesture>({ x: 0, y: 0, moved: false, quiet: false, grab: null, dragging: false });
  /** Holds the name of each person, marked with the person id. */
  const names = useRef<HTMLDivElement>(null);
  const year = useRef<HTMLDivElement>(null);
  const bitmaps = useRef(new Map<number, ImageBitmap>());
  const settled = useRef(false);
  const request = useRef<() => void>(() => {});

  /** The picture of each person: its place in the data, for people with a cover. */
  const slots = useRef(new Map<string, number>());

  const sceneAt = useCallback(
    (moment: GalaxyMoment, view: Camera, width: number, height: number, seconds: number, selection: Selection, open: number, motion: boolean) => {
      const { data, layout, groups, years } = latest.current;
      return buildScene({
        data, layout, groups, years, moment, camera: view, width, height, seconds, selection, unfold: open, motion,
        slots: slots.current, moved: moved.current,
      });
    },
    []
  );

  const place = useCallback((next: Scene) => {
    const { selection, data } = latest.current;
    const near = new Set(
      selection.kind === 'person'
        ? data.links.flatMap((l) => (l.a === selection.id ? [l.b] : l.b === selection.id ? [l.a] : []))
        : []
    );
    const at = new Map(next.faceIds.map((id, i) => [id, i]));
    const elements = [...((names.current?.children ?? []) as HTMLCollectionOf<HTMLElement>)];
    const wantedLabels: (Label & { element: HTMLElement })[] = [];
    const circles = next.faceIds.flatMap((id, i) => {
      const [x, y, r, alpha] = next.faces.subarray(i * FACE_FLOATS, (i + 1) * FACE_FLOATS);
      return alpha > 0.5 ? [{ id, x, y, r }] : [];
    });
    for (const element of elements) {
      const id = element.dataset.person!;
      const i = at.get(id);
      if (i === undefined) {
        element.hidden = true;
        continue;
      }
      const [x, y, r, alpha, , , ring] = next.faces.subarray(i * FACE_FLOATS, (i + 1) * FACE_FLOATS);
      const wanted = alpha > 0.5 && (r >= NAME_PX || ring === 1 || near.has(id) || selection.kind === 'link');
      element.hidden = true;
      if (!wanted) continue;
      // A name is about 7 px for each letter.
      const width = (element.textContent?.length ?? 0) * 7 + 4;
      // In a tall link view the photos are under the top face, so its name goes above it.
      const above = selection.kind === 'link' && next.height > next.width && y < next.height / 3;
      const [under, over] = [y + r + 4, y - r - 20];
      wantedLabels.push({
        id, element, x, width,
        y: above ? over : under,
        other: above ? undefined : over,
        priority: r + (ring === 1 ? 1000 : 0),
        always: ring === 1,
      });
    }
    const shown = pickLabels(wantedLabels, circles);
    for (const { id, element, x } of wantedLabels) {
      const y = shown.get(id);
      if (y === undefined) continue;
      element.hidden = false;
      element.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
    }
    if (year.current) year.current.textContent = next.year === null ? '' : String(next.year);
  }, []);

  useLayoutEffect(() => {
    const loop = (now: number) => {
      frame.current = 0;
      const { player, selection, reduced, locked, yearMs, years, layout } = latest.current;
      const target = renderer.current;
      if (document.hidden || !target || size.current.width === 0) return;
      const dt = Math.min(0.05, Math.max(0, now - (last.current || now)) / 1000);
      last.current = now;
      player.tick(Date.now());
      const state = player.get();
      const moment: GalaxyMoment = reduced ? { kind: 'final' } : momentOf(state.t, years.length, yearMs);
      const person =
        selection.kind === 'person' ? (moved.current[selection.id] ?? layout.get(selection.id)) : undefined;
      if (spinning.current && !reduced && !locked && selection.kind !== 'link')
        camera.current = { ...camera.current, yaw: camera.current.yaw + dt * (person ? SPIN_NEAR : SPIN) };
      const share = reduced ? 1 : 1 - Math.pow(EASE_LEFT, dt);
      // The camera waits while a face is dragged, or it would follow the finger.
      const target3d = gesture.current.dragging ? camera.current.target : (person ?? [0, 0, 0]);
      camera.current = ease(camera.current, { ...camera.current, zoom: zoom.current, target: target3d }, share);
      const goal = selection.kind === 'link' ? 1 : 0;
      unfold.current = reduced ? goal : unfold.current + (goal - unfold.current) * share;
      scene.current = sceneAt(
        moment, camera.current, size.current.width, size.current.height, now / 1000, selection, unfold.current, !reduced
      );
      target.draw(scene.current);
      place(scene.current);
      // With reduced motion the picture is final: it draws again only after a change.
      if (!reduced && !locked) request.current();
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
  }, [place, sceneAt]);

  // Never draw inside the listener: React can still hold the old props.
  useEffect(() => props.player.subscribe(() => request.current()), [props.player]);

  // A new selection moves the camera to its own zoom. The first one keeps the zoom of the camera.
  const selected = props.selection.kind === 'person' ? props.selection.id : props.selection.kind;
  const before = useRef(selected);
  useEffect(() => {
    if (before.current === selected) return;
    before.current = selected;
    zoom.current = latest.current.selection.kind === 'person' ? PERSON_ZOOM : 1;
  }, [selected]);

  useEffect(() => {
    moved.current = props.moved;
    request.current();
  }, [props.moved]);

  useEffect(() => {
    request.current();
  }, [selected, props.locked, props.data, props.reduced, props.full, props.yearMs]);

  const upload = useCallback(() => {
    if (!renderer.current) return;
    for (const [slot, bitmap] of bitmaps.current) {
      renderer.current.setFace(slot, bitmap);
      bitmap.close();
    }
    bitmaps.current.clear();
    request.current();
  }, []);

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
      if (!closed) latest.current.onError();
    };
    createGalaxyRenderer(element, fail).then((created) => {
      if (closed) return created.destroy();
      renderer.current = created;
      measure();
      upload();
    }, fail);
    return () => {
      closed = true;
      observer.disconnect();
      window.removeEventListener('resize', measure);
      renderer.current?.destroy();
      renderer.current = null;
      element.remove();
    };
  }, [upload]);

  useEffect(() => {
    const abort = new AbortController();
    const { people, player, onReady } = latest.current;
    settled.current = false;
    onReady(false);
    slots.current = new Map(people.flatMap((p, i) => (p.cover ? [[p.id, i] as const] : [])));
    const start = () => {
      if (abort.signal.aborted) return;
      player.start(Date.now());
      request.current();
    };
    const wait = window.setTimeout(start, START_WAIT_MS);
    const withCover = people.filter((p) => p.cover);
    void inParallel(withCover, PARALLEL, abort.signal, async (person) => {
      const bitmap = await loadFaceBitmap(person.cover!, abort.signal);
      if (abort.signal.aborted) return bitmap.close();
      bitmaps.current.set(slots.current.get(person.id)!, bitmap);
      upload();
    }).then(() => {
      if (abort.signal.aborted) return;
      settled.current = true;
      latest.current.onReady(true);
      start();
    });
    const waiting = bitmaps.current;
    return () => {
      abort.abort();
      window.clearTimeout(wait);
      for (const bitmap of waiting.values()) bitmap.close();
      waiting.clear();
    };
    // The pictures belong to the people of this visit.
  }, [props.data, upload]);

  useImperativeHandle(
    ref,
    () => ({
      frames(pixels, forVideo) {
        if (!renderer.current || !settled.current) return null;
        const { years, yearMs, reduced, selection, player } = latest.current;
        const snapshot = renderer.current.snapshot(pixels);
        const viewer = camera.current;
        // No selection: a picture shows the whole galaxy from the angle of the viewer.
        const still: Camera = { ...viewer, target: [0, 0, 0], zoom: selection.kind === 'person' ? 1 : viewer.zoom };
        const total = showMs(years.length, yearMs);
        const seconds = player.get().t / 1000;
        return {
          canvas: snapshot.canvas,
          draw(t) {
            const moment: GalaxyMoment = reduced && !forVideo ? { kind: 'final' } : momentOf(t, years.length, yearMs);
            snapshot.draw(
              sceneAt(
                moment, forVideo ? orbit(t, total) : still, EXPORT_PX, EXPORT_PX, forVideo ? t / 1000 : seconds,
                { kind: 'none' }, 0, forVideo
              )
            );
          },
          destroy: () => snapshot.destroy(),
        };
      },
    }),
    [sceneAt]
  );

  /** The fingers or the mouse button that are down. */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const local = (event: PointerEvent) => {
    const rect = canvas.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const report = () => latest.current.onCamera({ ...camera.current, zoom: zoom.current });

  /** The face under a press that a drag can move. The link view has fixed places. */
  const grabAt = ({ x, y }: { x: number; y: number }): Gesture['grab'] => {
    const { selection, locked } = latest.current;
    const now = scene.current;
    if (!now || locked || selection.kind === 'link') return null;
    const hit = pickAt(now, x, y, selection);
    if (hit?.kind !== 'person') return null;
    const at = now.faceIds.indexOf(hit.id) * FACE_FLOATS;
    return { id: hit.id, dx: now.faces[at] - x, dy: now.faces[at + 1] - y };
  };

  const drag = ({ id, dx, dy }: NonNullable<Gesture['grab']>, to: { x: number; y: number }) => {
    const from = moved.current[id] ?? latest.current.layout.get(id);
    if (!from) return;
    const { width, height } = size.current;
    const shown = project(from, camera.current, width, height);
    const place = moveOnScreen(from, camera.current, width, height, to.x + dx - shown.x, to.y + dy - shown.y);
    const far = Math.hypot(...place);
    const kept = far > MAX_FAR ? (place.map((v) => (v * MAX_FAR) / far) as Point) : place;
    moved.current = { ...moved.current, [id]: kept };
    gesture.current.dragging = true;
  };

  /** Ends a drag of a face and tells the show its place. */
  const drop = () => {
    const { grab, dragging } = gesture.current;
    gesture.current = { ...gesture.current, grab: null, dragging: false };
    if (grab && dragging) latest.current.onMove(grab.id, moved.current[grab.id]);
    return dragging;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const at = local(event);
    pointers.current.set(event.pointerId, at);
    // A second finger makes it a pinch, which never picks and moves no face.
    if (pointers.current.size === 1)
      gesture.current = {
        ...at, moved: false, quiet: latest.current.quiet === true, grab: grabAt(at), dragging: false,
      };
    else {
      drop();
      gesture.current = { ...gesture.current, moved: true };
    }
    spinning.current = false;
  };

  const onPointerMove = (event: PointerEvent) => {
    const from = pointers.current.get(event.pointerId);
    if (!from || latest.current.locked) return;
    const to = local(event);
    const others = [...pointers.current].filter(([id]) => id !== event.pointerId);
    pointers.current.set(event.pointerId, to);
    if (others.length === 1) {
      const [, other] = others[0];
      const was = Math.hypot(from.x - other.x, from.y - other.y);
      if (was > 0) zoom.current = zoomed((zoom.current * Math.hypot(to.x - other.x, to.y - other.y)) / was);
      camera.current = { ...camera.current, zoom: zoom.current };
    } else if (others.length === 0) {
      if (Math.hypot(to.x - gesture.current.x, to.y - gesture.current.y) > TAP_PX) gesture.current.moved = true;
      if (!gesture.current.moved || latest.current.selection.kind === 'link') return;
      if (gesture.current.grab) {
        drag(gesture.current.grab, to);
        return request.current();
      }
      const { yaw, pitch } = camera.current;
      camera.current = {
        ...camera.current,
        yaw: yaw - (to.x - from.x) * DRAG_TURN,
        pitch: Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch + (to.y - from.y) * DRAG_TURN)),
      };
    }
    request.current();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size > 0) return;
    const { moved: dragged, quiet } = gesture.current;
    if (drop()) return;
    if (dragged) return report();
    if (quiet || latest.current.locked || !scene.current) return;
    const { x, y } = local(event);
    latest.current.onPick(pickAt(scene.current, x, y, latest.current.selection));
  };

  // The wheel must not scroll the page, so the listener is not passive.
  useEffect(() => {
    const element = surface.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (latest.current.locked) return;
      spinning.current = false;
      zoom.current = zoomed(zoom.current * Math.exp(-event.deltaY * 0.0015));
      latest.current.onCamera({ ...camera.current, zoom: zoom.current });
      request.current();
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div
      ref={surface}
      className="pdx-mosaic-stage pdx-galaxy-stage"
      style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId);
        drop();
        gesture.current.moved = true;
      }}
    >
      {/* The names and the year are text over the picture. The People list names everyone for screen readers. */}
      <div aria-hidden>
        <div ref={names}>
          {props.people.map((person) => (
            <span key={person.id} data-person={person.id} hidden className="pdx-galaxy-name">
              {person.name}
            </span>
          ))}
        </div>
        <div ref={year} className="pdx-galaxy-year" />
      </div>
    </div>
  );
}
