import { colorFromSlug, PALETTE_SAMPLE, paletteFromRgb, type ColorName } from '../../shared/colors';

/** One dominant color of a photo: `share` is its weighted part of the photo, a whole percent. */
export interface Swatch {
  hex: string;
  name: ColorName;
  share: number;
}

/** The stored colors from the photo read (slug names). Unknown names are dropped. */
export function swatchesFromStored(stored: { name: string; hex: string; share: number }[]): Swatch[] {
  return stored.flatMap((c) => {
    const name = colorFromSlug(c.name);
    return name ? [{ name, hex: c.hex, share: c.share }] : [];
  });
}

/**
 * Reads the dominant colors of an image in the browser, with the same method as the agent (shared/colors.ts).
 * Only for a photo whose colors are not stored yet. Gives an empty list when the image cannot be read.
 */
export function loadPalette(src: string): Promise<Swatch[]> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = PALETTE_SAMPLE;
        canvas.height = PALETTE_SAMPLE;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return resolve([]);
        context.drawImage(image, 0, 0, PALETTE_SAMPLE, PALETTE_SAMPLE);
        resolve(paletteFromRgb(context.getImageData(0, 0, PALETTE_SAMPLE, PALETTE_SAMPLE).data, PALETTE_SAMPLE, PALETTE_SAMPLE, 4));
      } catch {
        resolve([]);
      }
    };
    image.onerror = () => resolve([]);
    image.src = src;
  });
}
