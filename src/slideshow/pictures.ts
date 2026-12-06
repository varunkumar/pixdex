import { workerApiClient } from '../services/api/WorkerApiClient';
import { originalPath } from '../services/originals';
import { PARALLEL } from '../mosaic/pictures';
import { LAYER_PX } from './shader';

/** An original can be 100 MB or more when it is decoded, so few load at a time. */
const ORIGINALS = 2;
/** An original with no answer by now counts as failed, so a video goes on. */
const SLOW_MS = 30_000;

/**
 * The pictures of a show: the thumbnail of each photo, then its original, reduced to a layer. The files stay, so a
 * replay sends no request.
 */
export interface PhotoStore {
  /** Gets the thumbnail once. It always resolves: ask `failed` for the result. */
  load(index: number): Promise<void>;
  /** Gets the original once. False when it cannot show (computer offline, unknown format): the thumbnail stays. */
  sharpen(index: number): Promise<boolean>;
  sharp(index: number): boolean;
  sharpFailed(index: number): boolean;
  /** The best loaded picture, stretched to a square of `side`. The caller closes it. */
  bitmap(index: number, side: number): Promise<ImageBitmap>;
  /** The width divided by the height of the thumbnail, or null while it is not loaded. */
  aspect(index: number): number | null;
  /** No thumbnail. */
  failed(index: number): boolean;
  destroy(): void;
}

/**
 * A drawable picture. `createImageBitmap` also works in a hidden tab, where a video goes on. It does not read the SVG
 * pictures of the mock, so those use an image element.
 */
async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (!file.type.includes('svg')) return createImageBitmap(file);
  const address = URL.createObjectURL(file);
  try {
    return await new Promise((done, fail) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = () => fail(new Error('Broken picture'));
      image.src = address;
    });
  } finally {
    URL.revokeObjectURL(address);
  }
}
const close = (picture: ImageBitmap | HTMLImageElement) => {
  if ('close' in picture) picture.close();
};

const square = async (file: Blob, side: number): Promise<ImageBitmap> => {
  const picture = await decode(file);
  try {
    return await createImageBitmap(picture, { resizeWidth: side, resizeHeight: side, resizeQuality: 'high' });
  } finally {
    close(picture);
  }
};

/** Runs at most `most` jobs at a time. */
function queue(most: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T,>(job: () => Promise<T>): Promise<T> => {
    while (running >= most) await new Promise<void>((next) => waiting.push(next));
    running++;
    try {
      return await job();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };
}

export function createPhotoStore(thumbnails: string[], ids: string[]): PhotoStore {
  const abort = new AbortController();
  const files = new Map<number, { file: Blob; aspect: number }>();
  const sharpFiles = new Map<number, Blob>();
  const failures = new Set<number>();
  const sharpFailures = new Set<number>();
  const loads = new Map<number, Promise<void>>();
  const sharpens = new Map<number, Promise<boolean>>();
  const small = queue(PARALLEL);
  const large = queue(ORIGINALS);

  const get = async (address: string, signal: AbortSignal) => {
    const response = await fetch(address, { signal });
    if (!response.ok) throw new Error(`Picture ${response.status}`);
    return response.blob();
  };

  const fetchThumbnail = (index: number) =>
    small(async () => {
      try {
        abort.signal.throwIfAborted();
        const file = await get(workerApiClient.thumbnailUrl({ thumbnailUrl: thumbnails[index] }), abort.signal);
        const picture = await decode(file);
        files.set(index, { file, aspect: picture.width / Math.max(1, picture.height) });
        close(picture);
      } catch {
        if (!abort.signal.aborted) failures.add(index);
      }
    });

  /** Keeps a copy of the size of a layer, so the large original is decoded only once. */
  const fetchOriginal = (index: number) =>
    large(async () => {
      try {
        abort.signal.throwIfAborted();
        const slow = new AbortController();
        const timer = window.setTimeout(() => slow.abort(), SLOW_MS);
        const stop = () => slow.abort();
        abort.signal.addEventListener('abort', stop);
        let file: Blob;
        try {
          file = await get(originalPath(ids[index]), slow.signal);
        } finally {
          window.clearTimeout(timer);
          abort.signal.removeEventListener('abort', stop);
        }
        const bitmap = await square(file, LAYER_PX);
        const canvas = new OffscreenCanvas(LAYER_PX, LAYER_PX);
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        sharpFiles.set(index, await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 }));
        return true;
      } catch {
        if (!abort.signal.aborted) sharpFailures.add(index);
        return false;
      }
    });

  const once = <T,>(jobs: Map<number, Promise<T>>, index: number, job: (index: number) => Promise<T>) => {
    let one = jobs.get(index);
    if (!one) {
      one = job(index);
      jobs.set(index, one);
    }
    return one;
  };

  return {
    load: (index) => once(loads, index, fetchThumbnail),
    sharpen: (index) => once(sharpens, index, fetchOriginal),
    sharp: (index) => sharpFiles.has(index),
    sharpFailed: (index) => sharpFailures.has(index),
    bitmap: (index, side) => square(sharpFiles.get(index) ?? files.get(index)!.file, side),
    aspect: (index) => files.get(index)?.aspect ?? null,
    failed: (index) => failures.has(index),
    destroy() {
      abort.abort();
      files.clear();
      sharpFiles.clear();
    },
  };
}
