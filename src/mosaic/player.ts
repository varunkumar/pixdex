import { advance, duration, faceOf, holdStart, momentAt } from './timeline';

/** The wait after the lens or the card closes. */
export const RESUME_MS = 1000;
/** The most that one tick adds, so a hidden tab does not make the time leap. */
export const MAX_STEP_MS = 100;

export interface PlayerState {
  /** The place in the show, in milliseconds. */
  t: number;
  faces: number;
  paused: boolean;
  reduced: boolean;
  /** The first pictures are on screen. */
  started: boolean;
  /** The lens or the card is active. */
  busy: boolean;
  /** The viewer drags the timeline. */
  scrubbing: boolean;
}

/** The time of the show, outside React: it changes in each frame. */
export interface Player {
  /** The same object until something changes. */
  get(): PlayerState;
  subscribe(listener: () => void): () => void;
  start(now: number): void;
  tick(now: number): void;
  /** True if a tick can move the time now or later, without another call. */
  running(now: number): boolean;
  toggle(now: number): void;
  seek(t: number, now: number): void;
  goTo(face: number, now: number): void;
  step(by: 1 | -1, now: number): void;
  setBusy(busy: boolean, now: number): void;
  setScrubbing(on: boolean, now: number): void;
  /** The time waits for `ms`. */
  hold(ms: number, now: number): void;
  setFaces(faces: number, face: number, now: number): void;
}

export function createPlayer(o: { faces: number; t: number; paused: boolean; reduced: boolean }): Player {
  const clamp = (t: number, faces: number) => Math.min(Math.max(0, t), duration(faces) - 1);
  // Reduced motion shows only finished faces: a time in the intro or in a movement goes to the face that it names.
  const finished = (t: number, faces: number) => (o.reduced ? holdStart(faceOf(momentAt(t, faces))) : t);
  const first = finished(o.t, o.faces);
  let state: PlayerState = {
    // A show with one face can rest exactly at its end.
    t: o.faces === 1 && first >= duration(1) ? duration(1) : clamp(first, o.faces),
    faces: o.faces,
    paused: o.paused || o.reduced,
    reduced: o.reduced,
    started: false,
    busy: false,
    scrubbing: false,
  };
  let lastTick = 0;
  let waitUntil = 0;
  const listeners = new Set<() => void>();

  const set = (change: Partial<PlayerState>) => {
    const keys = Object.keys(change) as (keyof PlayerState)[];
    if (keys.every((key) => change[key] === state[key])) return;
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };
  const stopped = () => !state.started || state.paused || state.reduced || state.busy || state.scrubbing;
  const seek = (t: number) => {
    waitUntil = 0;
    set({ t: finished(clamp(t, state.faces), state.faces) });
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start(now) {
      if (state.started) return;
      lastTick = now;
      set({ started: true });
    },
    tick(now) {
      const step = Math.min(MAX_STEP_MS, Math.max(0, now - lastTick));
      lastTick = now;
      if (stopped() || now < waitUntil) return;
      const t = advance(state.t, step, state.faces);
      set({ t, paused: state.faces === 1 && t >= duration(1) });
    },
    running: () => !stopped(),
    toggle(now) {
      if (state.reduced) return;
      waitUntil = 0;
      lastTick = now;
      const ended = state.faces === 1 && state.t >= duration(1);
      set(state.paused ? { paused: false, t: ended ? 0 : state.t } : { paused: true });
    },
    seek(t, now) {
      lastTick = now;
      seek(t);
    },
    goTo(face, now) {
      lastTick = now;
      seek(holdStart(face));
    },
    step(by, now) {
      lastTick = now;
      const face = faceOf(momentAt(state.t, state.faces));
      seek(holdStart((face + by + state.faces) % state.faces));
    },
    setBusy(busy, now) {
      if (busy === state.busy) return;
      lastTick = now;
      if (!busy) waitUntil = Math.max(waitUntil, now + RESUME_MS);
      set({ busy });
    },
    setScrubbing(on, now) {
      lastTick = now;
      set({ scrubbing: on });
    },
    hold(ms, now) {
      waitUntil = Math.max(waitUntil, now + ms);
    },
    setFaces(faces, face, now) {
      const moment = momentAt(state.t, state.faces);
      if (faces === state.faces && faceOf(moment) === face) return;
      lastTick = now;
      // A time past the new end belongs to no moment of the new show.
      const same = state.t < duration(faces) && faceOf(momentAt(state.t, faces)) === face;
      set({ faces, t: moment.kind === 'intro' || same ? state.t : holdStart(face) });
    },
  };
}
