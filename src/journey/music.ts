import { createComposer, type SpanComposer } from '../mosaic/music/composer';
import type { Sound, Span } from '../mosaic/music/synth';
import type { TrackId } from '../mosaic/music/tracks';

/** The sound of the video, composed ahead in the background. */
export interface SoundCache {
  /** Starts the composition of this sound, once. A new sound replaces the kept one. */
  prepare(track: TrackId, spans: Span[], totalMs: number): void;
  /** The kept sound if it matches, else a new composition with the given composer. */
  get(track: TrackId, spans: Span[], totalMs: number, composer: SpanComposer): Promise<Sound>;
  /** Stops a composition that has not ended. */
  dispose(): void;
}

/** Keeps one composed sound (about 23 MB for 60 s), so that a download does not wait for the music. */
export function createSoundCache(make: () => SpanComposer = createComposer): SoundCache {
  let kept: { key: string; sound: Promise<Sound> } | null = null;
  // The worker of the composition that has not ended: a new sound or dispose stops it.
  let busy: SpanComposer | null = null;
  const stop = () => {
    busy?.close();
    busy = null;
  };
  const keyOf = (track: TrackId, spans: Span[], totalMs: number) => `${track}|${totalMs}|${spans.map((s) => `${s.start}:${s.ms}`).join(',')}`;
  return {
    prepare(track, spans, totalMs) {
      const key = keyOf(track, spans, totalMs);
      if (kept?.key === key) return;
      stop();
      kept = null;
      let composer: SpanComposer;
      try {
        composer = make();
      } catch {
        // No worker here (an old browser or a test): the download composes the music itself.
        return;
      }
      const sound = composer.spans(track, spans, totalMs);
      // The worker ends when its one job ends.
      const done = () => {
        composer.close();
        if (busy === composer) busy = null;
      };
      void sound.then(done, done);
      busy = composer;
      kept = { key, sound };
    },
    async get(track, spans, totalMs, composer) {
      const key = keyOf(track, spans, totalMs);
      if (kept?.key === key) {
        // The download now needs this composition: nothing stops it.
        busy = null;
        try {
          return await kept.sound;
        } catch {
          kept = null;
        }
      }
      return composer.spans(track, spans, totalMs);
    },
    dispose() {
      stop();
      kept = null;
    },
  };
}
