import { advance, duration, faceOf, HOLD_MS, holdOf, holdStart, momentAt, type Holds } from './timeline';

/** The wait after the lens or the card closes. */
export const RESUME_MS = 1000;
/** The most that one tick adds, so a hidden tab does not make the time leap. */
export const MAX_STEP_MS = 100;

export interface PlayerState {
  /** The place in the show, in milliseconds. */
  t: number;
  faces: number;
  /** The time for each face, in milliseconds. */
  holds: readonly number[];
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
  /** `holds` gives the times of the new faces. */
  setFaces(faces: number, face: number, now: number, holds?: Holds): void;
  /** New times for the faces. The show keeps its face and its share of that face. */
  setHolds(holds: Holds, now: number): void;
  /** True if the time moves now. */
  playing(now: number): boolean;
}

export function createPlayer(o: { faces: number; t: number; paused: boolean; reduced: boolean; holds?: Holds }): Player {
  const listOf = (holds: Holds, faces: number) => Array.from({ length: faces }, (_, face) => holdOf(holds, face));
  const firstHolds = listOf(o.holds ?? HOLD_MS, o.faces);
  const clamp = (t: number, faces: number, holds: Holds) => Math.min(Math.max(0, t), duration(faces, holds) - 1);
  // Reduced motion shows only finished faces: a time in the intro or in a movement goes to the face that it names.
  const finished = (t: number, faces: number, holds: Holds) =>
    o.reduced ? holdStart(faceOf(momentAt(t, faces, holds)), holds) : t;
  const first = finished(o.t, o.faces, firstHolds);
  let state: PlayerState = {
    // A show with one face can rest exactly at its end.
    t: o.faces === 1 && first >= duration(1, firstHolds) ? duration(1, firstHolds) : clamp(first, o.faces, firstHolds),
    faces: o.faces,
    holds: firstHolds,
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
    set({ t: finished(clamp(t, state.faces, state.holds), state.faces, state.holds) });
  };
  const faceNow = () => faceOf(momentAt(state.t, state.faces, state.holds));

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
      const t = advance(state.t, step, state.faces, state.holds);
      set({ t, paused: state.faces === 1 && t >= duration(1, state.holds) });
    },
    running: () => !stopped(),
    toggle(now) {
      if (state.reduced) return;
      waitUntil = 0;
      lastTick = now;
      const ended = state.faces === 1 && state.t >= duration(1, state.holds);
      set(state.paused ? { paused: false, t: ended ? 0 : state.t } : { paused: true });
    },
    seek(t, now) {
      lastTick = now;
      seek(t);
    },
    goTo(face, now) {
      lastTick = now;
      seek(holdStart(face, state.holds));
    },
    step(by, now) {
      lastTick = now;
      seek(holdStart((faceNow() + by + state.faces) % state.faces, state.holds));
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
    setFaces(faces, face, now, holds = state.holds) {
      const next = listOf(holds, faces);
      const moment = momentAt(state.t, state.faces, state.holds);
      if (faces === state.faces && faceOf(moment) === face) return this.setHolds(next, now);
      lastTick = now;
      // The same share of the same face, if the new show has that moment. A time past the new end belongs to none.
      const old = faceOf(moment);
      const into = state.t - holdStart(old, state.holds);
      const moved = holdStart(face, next) + into;
      const same =
        moved < duration(faces, next) && faceOf(momentAt(moved, faces, next)) === face && state.t < duration(faces, state.holds);
      set({ faces, holds: next, t: moment.kind === 'intro' ? state.t : same && old === face ? moved : holdStart(face, next) });
    },
    setHolds(holds, now) {
      const next = listOf(holds, state.faces);
      if (next.length === state.holds.length && next.every((ms, i) => ms === state.holds[i])) return;
      lastTick = now;
      const moment = momentAt(state.t, state.faces, state.holds);
      let t = state.t;
      if (moment.kind !== 'intro') {
        const face = moment.kind === 'hold' ? moment.face : moment.from;
        const before = holdOf(state.holds, face);
        const elapsed = state.t - holdStart(face, state.holds);
        // A movement keeps its progress, because its length does not change. A hold keeps its share.
        const into = moment.kind === 'move' ? next[face] + elapsed - before : Math.min(1, elapsed / before) * next[face];
        t = holdStart(face, next) + into;
      }
      set({ holds: next, t: finished(clamp(t, state.faces, next), state.faces, next) });
    },
    playing: (now) => !stopped() && now >= waitUntil,
  };
}
