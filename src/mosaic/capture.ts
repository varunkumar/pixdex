/** The side of a saved picture, in pixels. */
export const PICTURE_PX = 4000;
/** Time for the browser to read a saved file before its address goes. */
const KEEP_MS = 60_000;

/** The mosaic at any time of the show, drawn outside the page. `draw` finishes before it returns. */
export interface FrameSource {
  canvas: OffscreenCanvas;
  draw(t: number): void;
  destroy(): void;
}

export function fileName(extension: 'png' | 'mp4', date: Date, prefix = 'pixdex-mosaic'): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('');
  return `${prefix}-${day}-${time}.${extension}`;
}

export function saveBlob(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  const address = link.href;
  window.setTimeout(() => URL.revokeObjectURL(address), KEEP_MS);
}

/** A PNG of one moment. It frees the source. */
export async function takePicture(source: FrameSource, t: number): Promise<Blob> {
  try {
    source.draw(t);
    // The canvas keeps its picture only in this task, so nothing may come between the two calls.
    return await source.canvas.convertToBlob({ type: 'image/png' });
  } finally {
    source.destroy();
  }
}
