import * as z from 'zod/mini';
import { COLOR_NAMES, MAX_PALETTE_COLORS, colorFromSlug, colorSlug } from '../../../shared/colors';

// Dominant colors in photo_colors (migration 0029, docs/agents/colors.md). Only ingest routes write them.

const SLUGS = COLOR_NAMES.map(colorSlug) as [string, ...string[]];

/** One stored color, as the agent sends it: the lowercase name, `#RRGGBB` and a whole percent. */
export const paletteColorSchema = z.object({
  name: z.enum(SLUGS),
  hex: z.string().check(z.regex(/^#[0-9A-Fa-f]{6}$/)),
  share: z.int().check(z.minimum(1), z.maximum(100)),
});

export const paletteColorsSchema = z.array(paletteColorSchema).check(z.maxLength(MAX_PALETTE_COLORS));
export const paletteVersionSchema = z.int().check(z.minimum(1));

/** The palette of one photo and the method version that made it. An empty list still stamps the version. */
export const paletteSchema = z.object({ version: paletteVersionSchema, colors: paletteColorsSchema });
export type Palette = z.infer<typeof paletteSchema>;

/** The colors of a `colors=` query value: known names only (case ignored), no repeats, the first 3. */
export function parseColors(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const name = colorFromSlug(part);
    if (!name) continue;
    const slug = colorSlug(name);
    if (!out.includes(slug)) out.push(slug);
    if (out.length === MAX_PALETTE_COLORS) break;
  }
  return out;
}

/** A photo's colors, biggest first (at most 3 rows, by the primary key). */
export const PALETTE_FOR_PHOTO_SQL = 'SELECT color, hex, share FROM photo_colors WHERE photo_id = ? ORDER BY share DESC, color';

/** Photos that have this color: an IN list built from idx_photo_colors_color_share. */
export const HAS_COLOR_SQL = 'photos.id IN (SELECT photo_id FROM photo_colors WHERE color = ?)';

/** The statements that replace the stored palette of one photo (delete, insert each color, stamp the version). */
export function replacePaletteStatements(db: D1Database, photoId: string, palette: Palette): D1PreparedStatement[] {
  const insert = db.prepare('INSERT INTO photo_colors (photo_id, color, hex, share) VALUES (?, ?, ?, ?)');
  // A repeated name in one request keeps the last one (the primary key would reject the second insert).
  const byName = new Map(palette.colors.map((c) => [c.name, c]));
  return [
    db.prepare('DELETE FROM photo_colors WHERE photo_id = ?').bind(photoId),
    ...[...byName.values()].map((c) => insert.bind(photoId, c.name, c.hex.toUpperCase(), c.share)),
    db.prepare('UPDATE photos SET palette_version = ? WHERE id = ?').bind(palette.version, photoId),
  ];
}

export interface StoredColor {
  name: string;
  hex: string;
  share: number;
}

/** The photo's stored palette for the API, or null when its colors are not computed yet. */
export async function readPalette(db: D1Database, photoId: string, version: number | null | undefined): Promise<StoredColor[] | null> {
  if (version === null || version === undefined) return null;
  const { results } = await db.prepare(PALETTE_FOR_PHOTO_SQL).bind(photoId).all<{ color: string; hex: string; share: number }>();
  return results.map((r) => ({ name: r.color, hex: r.hex, share: r.share }));
}
