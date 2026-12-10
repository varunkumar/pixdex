import { COLOR_NAMES, colorFromSlug, colorSlug, MAX_PALETTE_COLORS, type ColorName } from '../../shared/colors';

/** The `colors` URL param as known slugs: lowercase, no repeats, at most 3 (the Worker reads it the same way). */
export function parseColorsParam(raw: string | null): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const name = colorFromSlug(part);
    if (name && !out.includes(colorSlug(name)) && out.length < MAX_PALETTE_COLORS) out.push(colorSlug(name));
  }
  return out;
}

/** One clear sample of each color name, for the dots and chips (not a photo's own shade). */
export const COLOR_DOT: Record<ColorName, string> = {
  Red: '#D7263D',
  Orange: '#F28C28',
  Yellow: '#F2D024',
  Green: '#3BA55C',
  Teal: '#14A3A3',
  Blue: '#2F6FE0',
  Purple: '#8E44C9',
  Pink: '#EE82B4',
  Brown: '#7B4A2A',
  Beige: '#D9C29A',
  White: '#F7F7F7',
  Grey: '#8A8A8A',
  Black: '#1A1A1A',
};

/** The display name of a slug, or the slug itself when it is unknown. */
export const colorLabel = (slug: string): string => colorFromSlug(slug) ?? slug;

export { COLOR_NAMES, MAX_PALETTE_COLORS };
