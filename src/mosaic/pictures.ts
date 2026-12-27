import { workerApiClient } from '../services/api/WorkerApiClient';
import type { SerializedFace } from '../types/api';
import { PALETTE_SAMPLE } from '../../shared/colors';
import { colorsFromPixels, portraitCut, tileColor, type Rgb, type TileColor } from './layout';

export const TILE_PX = 128;
export const PARALLEL = 12;

/** Runs `work` for each item, `limit` at a time. A failed item does not stop the others. */
export async function inParallel<T>(
  items: T[],
  limit: number,
  signal: AbortSignal,
  work: (item: T, index: number) => Promise<void>
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length && !signal.aborted) {
      const index = next++;
      try {
        await work(items[index], index);
      } catch {
        // The caller counts the successes.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

/** An `img` element decodes every format the app serves, also the SVG mock pictures. */
async function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  signal.throwIfAborted();
  const image = new Image();
  const cancel = () => {
    image.src = '';
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    image.src = workerApiClient.thumbnailUrl({ thumbnailUrl: url });
    await image.decode();
    signal.throwIfAborted();
    return image;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

/** Draws a part of the source into a square of `side` pixels and returns its pixels. */
function pixels(source: CanvasImageSource, cut: [number, number, number, number], side: number): Uint8ClampedArray {
  const context = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, ...cut, 0, 0, side, side);
  return context.getImageData(0, 0, side, side).data;
}

export interface TilePicture {
  bitmap: ImageBitmap;
  color: TileColor;
}

/** The square centre of a thumbnail, as a tile picture. The caller closes the bitmap. */
export async function loadTile(url: string, signal: AbortSignal): Promise<TilePicture> {
  const image = await loadImage(url, signal);
  const { naturalWidth: width, naturalHeight: height } = image;
  const side = Math.min(width, height);
  const bitmap = await createImageBitmap(image, Math.floor((width - side) / 2), Math.floor((height - side) / 2), side, side, {
    resizeWidth: TILE_PX,
    resizeHeight: TILE_PX,
    resizeQuality: 'high',
  });
  return { bitmap, color: tileColor(pixels(bitmap, [0, 0, TILE_PX, TILE_PX], PALETTE_SAMPLE), PALETTE_SAMPLE) };
}

/** The face of a person as a square picture of `TILE_PX`: the centre of the crop, or a cut of the thumbnail. */
export async function loadFaceBitmap(cover: SerializedFace, signal: AbortSignal): Promise<ImageBitmap> {
  const image = await loadImage(cover.cropUrl || cover.thumbnailUrl, signal);
  const { naturalWidth: width, naturalHeight: height } = image;
  const side = Math.min(width, height);
  const cut = cover.cropUrl
    ? { x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), side }
    : portraitCut(cover.bbox, width, height);
  return createImageBitmap(image, cut.x, cut.y, cut.side, cut.side, {
    resizeWidth: TILE_PX,
    resizeHeight: TILE_PX,
    resizeQuality: 'high',
  });
}

/** One colour for each grid cell, from the face crop of the cover, or from a cut of its thumbnail. */
export async function loadPortrait(cover: SerializedFace, side: number, signal: AbortSignal): Promise<Rgb[]> {
  const image = await loadImage(cover.cropUrl || cover.thumbnailUrl, signal);
  const { naturalWidth: width, naturalHeight: height } = image;
  if (cover.cropUrl) return colorsFromPixels(pixels(image, [0, 0, width, height], side));
  const cut = portraitCut(cover.bbox, width, height);
  return colorsFromPixels(pixels(image, [cut.x, cut.y, cut.side, cut.side], side));
}
