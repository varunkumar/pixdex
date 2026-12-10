import type { Context } from 'hono';
import type { Env } from '../types';
import { searchPlan } from '../search/synonyms';
import { COMBINED_SCORE_SQL } from '../db/rating';
import { dateFilterSql, parseDateFilter } from '../db/dateFilter';
import { userOf } from '../access';
import { canEditFor, scopeFor } from '../db/visibility';
import { knownFilterSql, MAX_FILTER_PEOPLE, parseKnown } from '../db/known';
import { speciesFilterSql } from '../db/species';
import { serializePhoto, type PhotoRow } from '../db/photos';
import { albumPick, isFavoriteSql } from '../db/favorites';
import { HAS_COLOR_SQL, parseColors } from '../db/colors';

export async function searchRoute(c: Context<{ Bindings: Env }>) {
  const q = c.req.query('q');
  const album = c.req.query('album');
  const sort = c.req.query('sort');
  // "Together": photos with a visible face for every listed person. Deduped and
  // capped at 5 ids; ids are always bound, never interpolated.
  const people = [
    ...new Set(
      (c.req.query('people') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  ].slice(0, MAX_FILTER_PEOPLE);
  // Known personalities share the cap with people: people take their slots first.
  const known = knownFilterSql(parseKnown(c.req.query('known'), people.length));
  const species = speciesFilterSql(c.req.query('species'));
  // Dominant colors (AND, at most 3, unknown names dropped). See docs/agents/colors.md.
  const colors = parseColors(c.req.query('colors'));
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 20, 1), 100);
  const offset = Math.max(Number(c.req.query('offset')) || 0, 0);

  const parsedDates = parseDateFilter((name) => c.req.query(name));
  if (!parsedDates.ok) return c.json({ error: parsedDates.error }, 400);
  const dates = dateFilterSql(parsedDates.filter);

  const user = userOf(c);
  // Computed once per request and reused by every query (including the COUNT).
  const access = scopeFor(user, 'photos.album');
  const canEdit = await canEditFor(c.env.DB, user);

  // `exclude` is an FTS5 expression for photos to leave out ("birds without cages").
  async function run(tier: string | null, exclude: string | null = null) {
    const params: unknown[] = [];
    let from: string;
    // With words to find, the exclusion is part of the one MATCH (FTS5 NOT): no extra query.
    const match = tier && exclude ? `(${tier}) NOT ${exclude}` : tier;
    if (match) {
      from = `FROM photos JOIN photos_fts ON photos.rowid = photos_fts.rowid WHERE photos_fts MATCH ?`;
      params.push(match);
    } else if (colors.length > 0) {
      // No text: start at the first color's index rows, so "most <color> first" reads the index in order (no sort).
      from = `FROM photo_colors pc0 JOIN photos ON photos.id = pc0.photo_id WHERE pc0.color = ?`;
      params.push(colors[0]);
    } else {
      from = `FROM photos WHERE 1=1`;
    }
    // The other colors (all of them with text) are primary-key probes for each candidate.
    if (!match && exclude) {
      // Only words to leave out ("no people"): FTS5 cannot match a bare NOT, so subtract the matches.
      from += ` AND photos.rowid NOT IN (SELECT rowid FROM photos_fts WHERE photos_fts MATCH ?)`;
      params.push(exclude);
    }
    for (const color of match ? colors : colors.slice(1)) {
      from += ` AND ${HAS_COLOR_SQL}`;
      params.push(color);
    }
    if (album) {
      // A normal name, or the caller's favourites. The scope below still applies in both cases.
      const pick = albumPick(user, album, 'album', 'photos.id');
      from += ` AND ${pick.sql}`;
      params.push(...pick.params);
    }
    from += access.sql;
    params.push(...access.params);
    from += dates.sql;
    params.push(...dates.params);
    if (people.length > 0) {
      from += ` AND photos.id IN (SELECT photo_id FROM faces WHERE person_id IN (${people.map(() => '?').join(',')}) AND assign_status IN ('auto','confirmed') GROUP BY photo_id HAVING COUNT(DISTINCT person_id) = ?)`;
      params.push(...people, people.length);
    }
    from += known.sql;
    params.push(...known.params);
    from += species.sql;
    params.push(...species.params);

    // Album pages sort by date (newest first), name (file name) or rating (best first).
    // Otherwise best text match first; newest indexed first among equals. With colors and
    // no text, most of the first color first; with neither, newest indexed first.
    const order =
      sort === 'date'
        ? `ORDER BY photos.date_time DESC, last_indexed DESC`
        : sort === 'name'
          ? `ORDER BY filename COLLATE NOCASE, photos.id`
          : sort === 'rating'
            ? `ORDER BY ${COMBINED_SCORE_SQL} IS NULL, ${COMBINED_SCORE_SQL} DESC, photos.date_time DESC, photos.id`
            : match
              ? `ORDER BY bm25(photos_fts, 1.0, 4.0), last_indexed DESC`
              : colors.length > 0
                ? `ORDER BY pc0.share DESC, photos.id`
                : `ORDER BY last_indexed DESC`;
    const unfiltered = !match && !exclude && !album && !dates.sql && people.length === 0 && !known.sql && !species.sql && colors.length === 0 && access.sql === '';
    const [rows, count] = await Promise.all([
      // The favourite flag is in the SELECT list: its parameter comes before the FROM parameters.
      c.env.DB.prepare(`SELECT photos.*, ${isFavoriteSql('photos.id')} ${from} ${order} LIMIT ? OFFSET ?`)
        .bind(user.email, ...params, limit, offset)
        .all<PhotoRow & { is_favorite: number }>(),
      // No filter at all: the trigger-maintained counter instead of counting every photo.
      unfiltered
        ? c.env.DB.prepare("SELECT n AS total FROM counters WHERE name = 'photos'").first<{ total: number }>()
        : c.env.DB.prepare(`SELECT COUNT(*) AS total ${from}`)
            .bind(...params)
            .first<{ total: number }>(),
    ]);
    return { results: rows.results.map((r) => serializePhoto(r, canEdit(r.album), r.is_favorite === 1)), total: count?.total ?? 0 };
  }

  if (!q) return c.json(await run(null));

  // Try the strictest reading first and loosen only while nothing matches
  // (see searchPlan); the last tier is any word, ranked by bm25. Excluded words apply to every tier.
  const { tiers, exclude, anyTier } = searchPlan(q);
  let tier = tiers[0] ?? null;
  let response = await run(tier, exclude);
  for (const next of tiers.slice(1)) {
    if (response.total > 0) break;
    tier = next;
    response = await run(tier, exclude);
  }
  // "partial": no photo has every word, so these photos match only some of them. The UI says so.
  return c.json(tier !== null && tier === anyTier ? { ...response, partial: true } : response);
}
