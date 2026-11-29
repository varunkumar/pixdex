/** Plays the music of a show. The player owns the time: the audio follows it. */
import type { Player } from '../player';
import { duration, holdStart, INTRO_MS, momentAt, slotMs } from '../timeline';
import { createComposer, type Composer } from './composer';
import type { Part } from './score';
import { PHRASES, SAMPLE_RATE, type TrackId } from './tracks';

export const SYNC_MS = 50;
/** The audio starts again if it is this far from the show. */
const DRIFT_S = 0.2;
/** A change of a time must rest before new music is composed. */
const SETTLE_MS = 300;
/** The most parts that stay in memory: the intro, four phrases and one more. */
const KEPT = 6;

export interface Soundtrack {
  /** Call from a tap, so that the browser allows sound. */
  setTrack(track: TrackId | null): void;
  destroy(): void;
}

/** One part on the audio clock. `face` is -1 for the intro. `count` goes on when the show loops. */
interface Playing {
  face: number;
  count: number;
  /** The audio time at which the part starts. It can be in the past. */
  start: number;
  source: AudioBufferSourceNode;
}

export function createSoundtrack(
  player: Player,
  o: { composer?: () => Composer; context?: () => AudioContext } = {}
): Soundtrack {
  let track: TrackId | null = null;
  let context: AudioContext | null = null;
  let composer: Composer | null = null;
  let timer = 0;
  let current: Playing | null = null;
  let next: Playing | null = null;
  /** The part that played last, so that a pause does not start the phrases again. */
  let heard: { face: number; count: number } | null = null;
  let holds = player.get().holds.join();
  let holdChanged = -Infinity;
  let faces = player.get().faces;
  const buffers = new Map<string, AudioBuffer | 'composing'>();

  const stop = (playing: Playing | null) => {
    playing?.source.stop();
  };
  const silence = () => {
    stop(current);
    stop(next);
    current = next = null;
  };

  /** The sound of a part, or null while the worker composes it. */
  const bufferOf = (id: TrackId, part: Part) => {
    const key = `${id}|${JSON.stringify(part)}`;
    const known = buffers.get(key);
    if (known) return known === 'composing' ? null : known;
    // Different times make many parts: the oldest ones go. A part that plays keeps its sound.
    for (const old of buffers.keys()) {
      if (buffers.size < KEPT) break;
      buffers.delete(old);
    }
    buffers.set(key, 'composing');
    composer ??= (o.composer ?? createComposer)();
    composer.part(id, part).then(
      (sound) => {
        if (!context || buffers.get(key) !== 'composing') return;
        const buffer = context.createBuffer(2, sound.left.length, SAMPLE_RATE);
        buffer.copyToChannel(sound.left, 0);
        buffer.copyToChannel(sound.right, 1);
        buffers.set(key, buffer);
        sync();
      },
      // The show goes on without sound. A later change of track or time tries again.
      () => {}
    );
    return null;
  };

  const partFor = (face: number, count: number): Part => {
    if (face < 0) return { kind: 'intro' };
    const state = player.get();
    return { kind: 'phrase', index: count % PHRASES, ms: slotMs(state.faces, state.holds, face), last: state.faces === 1 };
  };

  const begin = (face: number, count: number, start: number): Playing | null => {
    const buffer = bufferOf(track!, partFor(face, count));
    if (!buffer) return null;
    const source = context!.createBufferSource();
    source.buffer = buffer;
    source.connect(context!.destination);
    const offset = Math.max(0, context!.currentTime - start);
    source.start(Math.max(start, context!.currentTime), offset);
    return { face, count, start, source };
  };

  function sync() {
    if (!track || !context) return;
    const now = Date.now();
    const state = player.get();
    const times = state.holds.join();
    if (times !== holds || state.faces !== faces) {
      if (times !== holds) holdChanged = now;
      holds = times;
      faces = state.faces;
      silence();
      buffers.clear();
    }
    // The end of a show with one face: the final chord rings out.
    if (state.faces === 1 && state.t >= duration(1, state.holds)) return;
    if (!player.playing(now) || document.hidden || context.state !== 'running' || now - holdChanged < SETTLE_MS) return silence();

    const moment = momentAt(state.t, state.faces, state.holds);
    const face = moment.kind === 'intro' ? -1 : moment.kind === 'hold' ? moment.face : moment.from;
    const partStart = face < 0 ? 0 : holdStart(face, state.holds);
    const into = (state.t - partStart) / 1000;
    const fits = (p: Playing | null) => p !== null && p.face === face && Math.abs(context!.currentTime - p.start - into) < DRIFT_S;

    if (!fits(current)) {
      if (fits(next)) {
        // The old part rings out by itself.
        current = next;
        next = null;
      } else {
        silence();
        const count = heard?.face === face ? heard.count : Math.max(0, face);
        current = begin(face, count, context.currentTime - into);
      }
    }
    if (!current) return;
    heard = { face: current.face, count: current.count };
    if (next || (state.faces === 1 && face >= 0)) return;
    const length = (face < 0 ? INTRO_MS : slotMs(state.faces, state.holds, face)) / 1000;
    const after = face < 0 ? 0 : (face + 1) % state.faces;
    next = begin(after, face < 0 ? 0 : current.count + 1, current.start + length);
  }

  const wake = () => {
    if (track && context && context.state !== 'running') void context.resume().then(sync);
  };
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);
  document.addEventListener('visibilitychange', sync);
  const unsubscribe = player.subscribe(() => {
    // Stop at once. A start waits for the timer, because React can still hold old values here.
    if (current && !player.playing(Date.now()) && player.get().t < duration(player.get().faces, player.get().holds)) silence();
  });

  return {
    setTrack(chosen) {
      if (chosen === track) return;
      silence();
      buffers.clear();
      track = chosen;
      window.clearInterval(timer);
      if (!track) return;
      context ??= (o.context ?? (() => new AudioContext()))();
      wake();
      timer = window.setInterval(sync, SYNC_MS);
    },
    destroy() {
      unsubscribe();
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      document.removeEventListener('visibilitychange', sync);
      window.clearInterval(timer);
      silence();
      track = null;
      composer?.close();
      composer = null;
      void context?.close();
      context = null;
    },
  };
}
