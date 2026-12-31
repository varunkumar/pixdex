import type { SpeciesEntry } from './photos';

// Filter by species (`species=<scientific name>`): photos whose effective species (the owner's override, else the model's)
// include that scientific name. They come from species_photos, which triggers keep in step. The name is always bound.
export const MAX_SPECIES_NAME = 200;
/** The species list, its counts and the `species=` filter use only confident matches: score at least this (an override has 1). */
export const LIST_MIN_SCORE = 0.9;
const MAX_FILTER_SPECIES = 5;

function parseList(text: string | null | undefined): unknown[] | null {
  if (text == null) return null;
  try {
    const value = JSON.parse(text);
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * The species a photo shows: the owner's `user_species` when set (an override has score 1; `[]` means "Not an animal"),
 * else the model's `species`. A malformed value gives [].
 */
export function effectiveSpecies(row: { species?: string | null; user_species?: string | null }): SpeciesEntry[] {
  const own = parseList(row.user_species);
  if (own) {
    return (own as Partial<SpeciesEntry>[])
      .filter((e) => e && typeof e.scientific === 'string' && e.scientific)
      .map((e) => ({ common: e.common || (e.scientific as string), scientific: e.scientific as string, score: 1 }));
  }
  return (parseList(row.species) ?? []) as SpeciesEntry[];
}

/** The species a page shows: only confident matches, like the species list (an owner's species has score 1). */
export const shownSpecies = (row: { species?: string | null; user_species?: string | null }): SpeciesEntry[] =>
  effectiveSpecies(row).filter((e) => e.score >= LIST_MIN_SCORE);

/**
 * `species=` as SQL: one scientific name or a comma list (5 at most). A photo must have all of them.
 * Each name is one bound probe of `(scientific, photo_id)`.
 */
export function speciesFilterSql(value: string | undefined): { sql: string; params: unknown[] } {
  const names = [...new Set((value ?? '').split(',').map((n) => n.trim()))]
    .filter((n) => n && n.length <= MAX_SPECIES_NAME)
    .slice(0, MAX_FILTER_SPECIES);
  const one = ` AND photos.id IN (SELECT photo_id FROM species_photos WHERE scientific = ? AND score >= ${LIST_MIN_SCORE})`;
  return { sql: one.repeat(names.length), params: names };
}
