/** The long side of a stored thumbnail (`agent/src/thumbnail.ts`). */
export const THUMBNAIL_MAX_PX = 400;

/**
 * The CSS width of the photo box on the photo page. It fills the column, up to the viewport height.
 * Without the original, it never goes past the thumbnail's own pixels, or the photo looks pixelated.
 */
export function photoFillWidth(width: number | null, height: number | null, hasOriginal: boolean): string {
  if (!width || !height) return 'auto';
  const fit = `min(100%, calc(${(width / height).toFixed(4)} * (100vh - 170px)))`;
  if (hasOriginal) return fit;
  const thumbnailPx = Math.round((THUMBNAIL_MAX_PX * width) / Math.max(width, height));
  return `min(${thumbnailPx}px, ${fit})`;
}
