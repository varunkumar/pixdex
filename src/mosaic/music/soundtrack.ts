/** Plays the music of a show. The player owns the time: the audio follows it. */
import type { Player, PlayerState } from '../player';
import { duration, holdStart, INTRO_MS, slotMs } from '../timeline';
import { createComposer, type Composer } from './composer';
import type { Part } from './score';
import type { Span } from './synth';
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

/** The parts of a Mosaic: one for each face, with its movement to the next face. */
const faceParts = ({ faces, holds }: PlayerState): Span[] =>
  Array.from({ length: faces }, (_, face) => ({ start: holdStart(face, holds), ms: slotMs(faces, holds, face) }));

/** One part on the audio clock. `face` is the number of the part: -1 for the intro. `count` goes on when the show loops. */
interface Playing {
  face: number;
  count: number;
  /** The audio time at which the part starts. It can be in the past. */
  start: number;
  source: AudioBufferSourceNode;
}

export function createSoundtrack(
  player: Player,
  o: {
    /** The soundtrack needs only the parts of a composer. */
    composer?: () => Pick<Composer, 'part' | 'close'>;
    context?: () => AudioContext;
    spans?: (state: PlayerState) => Span[];
  } = {}
): Soundtrack {
  const spansOf = o.spans ?? faceParts;
  /** A Mosaic of 2 or more people goes round. A show with its own parts plays once. */
  const loops = (state: PlayerState) => !o.spans && state.faces > 1;
  let track: TrackId | null = null;
  let context: AudioContext | null = null;
  let composer: Pick<Composer, 'part' | 'close'> | null = null;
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
    const spans = spansOf(state);
    const last = !loops(state) && face === spans.length - 1;
    return { kind: 'phrase', index: count % PHRASES, ms: spans[face].ms, last };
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
    // The end of a show that does not loop: the final chord rings out.
    if (!loops(state) && state.t >= duration(state.faces, state.holds)) return;
    if (!player.playing(now) || document.hidden || context.state !== 'running' || now - holdChanged < SETTLE_MS) return silence();

    const spans = spansOf(state);
    // -1 in the intro. A movement belongs to the part of the face that it leaves.
    const face = spans.reduce((found, span, i) => (state.t >= span.start ? i : found), -1);
    const partStart = face < 0 ? 0 : spans[face].start;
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
    if (next || (!loops(state) && face >= spans.length - 1)) return;
    const length = (face < 0 ? INTRO_MS : spans[face].ms) / 1000;
    const after = face < 0 ? 0 : (face + 1) % spans.length;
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
