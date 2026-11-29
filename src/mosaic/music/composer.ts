import type { Holds } from '../timeline';
import type { Part } from './score';
import type { Sound, Span } from './synth';
import type { TrackId } from './tracks';

export type Job =
  | { kind: 'part'; id: TrackId; part: Part }
  | { kind: 'show'; id: TrackId; faces: number; holds: Holds }
  | { kind: 'spans'; id: TrackId; spans: Span[]; totalMs: number };

/** Composes sound off the main thread. */
export interface Composer {
  part(id: TrackId, part: Part): Promise<Sound>;
  show(id: TrackId, faces: number, holds: Holds): Promise<Sound>;
  /** Ends the worker. Open requests never settle. */
  close(): void;
}

/** A composer that can also make the sound of a show with its own parts. */
export interface SpanComposer extends Composer {
  spans(id: TrackId, spans: Span[], totalMs: number): Promise<Sound>;
}

export function createComposer(): SpanComposer {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const open = new Map<number, { done: (sound: Sound) => void; fail: (error: Error) => void }>();
  let last = 0;
  worker.onmessage = (event: MessageEvent<{ id: number; sound: Sound }>) => {
    open.get(event.data.id)?.done(event.data.sound);
    open.delete(event.data.id);
  };
  worker.onerror = () => {
    for (const request of open.values()) request.fail(new Error('The music did not load.'));
    open.clear();
  };
  const ask = (job: Job) =>
    new Promise<Sound>((done, fail) => {
      open.set(++last, { done, fail });
      worker.postMessage({ id: last, job });
    });
  return {
    part: (id, part) => ask({ kind: 'part', id, part }),
    show: (id, faces, holds) => ask({ kind: 'show', id, faces, holds }),
    spans: (id, spans, totalMs) => ask({ kind: 'spans', id, spans, totalMs }),
    close: () => worker.terminate(),
  };
}
