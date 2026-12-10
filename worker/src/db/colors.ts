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

/**
 * The photo has this color: one primary-key probe for each candidate photo. Not an IN list: that reads every photo
 * with the color, so its cost grows with the library. This costs only the candidates (text matches or color rows).
 */
export const HAS_COLOR_SQL = 'EXISTS (SELECT 1 FROM photo_colors hc WHERE hc.photo_id = photos.id AND hc.color = ?)';

export const DELETE_PALETTES_SQL = 'DELETE FROM photo_colors WHERE photo_id IN (SELECT value FROM json_each(?))';
export const INSERT_PALETTES_SQL = `INSERT INTO photo_colors (photo_id, color, hex, share)
  SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]')
  FROM json_each(?)`;
export const STAMP_PALETTES_SQL = 'UPDATE photos SET palette_version = ? WHERE id IN (SELECT value FROM json_each(?))';

/**
 * The 3 set-based statements that replace the stored colors of some photos and stamp the version: one DELETE, one
 * INSERT and one UPDATE, whatever the number of photos (json_each batching). Run them in one batch.
 */
export function replacePalettesStatements(
  db: D1Database,
  version: number,
  photos: { photoId: string; colors: Palette['colors'] }[]
): D1PreparedStatement[] {
  const ids = photos.map((p) => p.photoId);
  const rows: [string, string, string, number][] = [];
  for (const p of photos) {
    // A repeated name keeps the last one (the primary key would reject the second insert).
    const byName = new Map(p.colors.map((c) => [c.name, c]));
    for (const c of byName.values()) rows.push([p.photoId, c.name, c.hex.toUpperCase(), c.share]);
  }
  return [
    db.prepare(DELETE_PALETTES_SQL).bind(JSON.stringify(ids)),
    db.prepare(INSERT_PALETTES_SQL).bind(JSON.stringify(rows)),
    db.prepare(STAMP_PALETTES_SQL).bind(version, JSON.stringify(ids)),
  ];
}
