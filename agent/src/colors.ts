import sharp from 'sharp';
import { colorSlug, PALETTE_SAMPLE, PALETTE_VERSION, paletteFromRgb } from '../../shared/colors';

/** The colors as the Worker stores them: lowercase slug names. See docs/agents/colors.md. */
export interface PalettePayload {
  version: number;
  colors: { name: string; hex: string; share: number }[];
}

/**
 * The dominant colors of an image (the thumbnail JPEG, so every source gives the same result for the same photo).
 * It samples a 64x64 grid with sharp and gives the pixels to the shared method in shared/colors.ts.
 */
export async function paletteFromImage(image: Buffer): Promise<PalettePayload> {
  const { data, info } = await sharp(image)
    .resize(PALETTE_SAMPLE, PALETTE_SAMPLE, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const colors = paletteFromRgb(data, info.width, info.height, info.channels);
  return { version: PALETTE_VERSION, colors: colors.map((c) => ({ name: colorSlug(c.name), hex: c.hex, share: c.share })) };
}
