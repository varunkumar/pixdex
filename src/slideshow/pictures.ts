import { workerApiClient } from '../services/api/WorkerApiClient';
import { PARALLEL } from '../mosaic/pictures';
import { LAYER_PX } from './shader';

/** The thumbnails of the photos of a show. The file of each one stays, so a replay sends no request. */
export interface PhotoStore {
  /** Gets the picture once. It always resolves: ask `failed` for the result. */
  load(index: number): Promise<void>;
  /** The loaded picture, stretched to a layer. The caller closes it. */
  bitmap(index: number): Promise<ImageBitmap>;
  /** The width divided by the height, or null while it is not loaded. */
  aspect(index: number): number | null;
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

export function createPhotoStore(thumbnails: string[]): PhotoStore {
  const abort = new AbortController();
  const files = new Map<number, { file: Blob; aspect: number }>();
  const failures = new Set<number>();
  const loads = new Map<number, Promise<void>>();
  let running = 0;
  const waiting: (() => void)[] = [];

  const fetchOne = async (index: number) => {
    // At most 12 requests at a time.
    while (running >= PARALLEL) await new Promise<void>((next) => waiting.push(next));
    running++;
    try {
      abort.signal.throwIfAborted();
      const address = workerApiClient.thumbnailUrl({ thumbnailUrl: thumbnails[index] });
      const response = await fetch(address, { signal: abort.signal });
      if (!response.ok) throw new Error(`Picture ${response.status}`);
      const file = await response.blob();
      const picture = await decode(file);
      files.set(index, { file, aspect: picture.width / Math.max(1, picture.height) });
      close(picture);
    } catch {
      if (!abort.signal.aborted) failures.add(index);
    } finally {
      running--;
      waiting.shift()?.();
    }
  };

  return {
    load(index) {
      let one = loads.get(index);
      if (!one) {
        one = fetchOne(index);
        loads.set(index, one);
      }
      return one;
    },
    async bitmap(index) {
      const picture = await decode(files.get(index)!.file);
      try {
        return await createImageBitmap(picture, { resizeWidth: LAYER_PX, resizeHeight: LAYER_PX, resizeQuality: 'high' });
      } finally {
        close(picture);
      }
    },
    aspect: (index) => files.get(index)?.aspect ?? null,
    failed: (index) => failures.has(index),
    destroy() {
      abort.abort();
      files.clear();
      waiting.splice(0).forEach((next) => next());
    },
  };
}
