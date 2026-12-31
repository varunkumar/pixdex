import type { Context } from 'hono';
import * as z from 'zod/mini';
import type { Env } from '../types';
import { userOf } from '../access';
import { photoAccess, scopeFor } from '../db/visibility';
import { COMBINED_SCORE_SQL } from '../db/rating';
import { cachedText } from '../insights/common';
import { MAX_ZOOM, parseFramingJson, type Framing } from '../db/framing';
import { LIST_MIN_SCORE, shownSpecies } from '../db/species';
import { namedSpecies } from '../db/speciesNames';
import { primaryTextForRow, searchTextForRow, type PhotoRow } from '../db/photos';

const MAX_IDS = 200;
const photoIds = z.array(z.string().check(z.minLength(1), z.maxLength(128))).check(z.minLength(1), z.maxLength(MAX_IDS));
const choice = z.object({
  common: z.string().check(z.trim(), z.minLength(1), z.maxLength(120)),
  scientific: z.string().check(z.trim(), z.minLength(1), z.maxLength(200)),
});
const putBody = z.object({
  photoIds,
  // One species or the full list. null or [] means "Not an animal": the photo leaves every species page and the
  // search words of the model.
  species: z.nullable(z.union([choice, z.array(choice).check(z.maxLength(12))])),
  // A scientific name: only this species is replaced (or removed), and each photo keeps its other species.
  replace: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
});
const deleteBody = z.object({ photoIds });

type Ctx = Context<{ Bindings: Env }>;

/**
 * Loads the photos and checks the caller owns every album. All or nothing: a missing or hidden photo gives 404 and a
 * visible photo in an album the caller does not own gives 403, before any write. Reads at most 200 photo rows and one
 * albums row for each distinct album (a primary-key probe).
 */
async function ownedPhotos(c: Ctx, ids: string[]): Promise<{ rows: PhotoRow[] } | Response> {
  const user = userOf(c);
  const unique = [...new Set(ids)];
  const found = await c.env.DB.prepare('SELECT * FROM photos WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(unique))
    .all<PhotoRow>();
  if (found.results.length !== unique.length) return c.text('Not Found', 404);
  const albums = [...new Set(found.results.map((r) => r.album ?? ''))];
  const roles = await c.env.DB.prepare(
    `SELECT name, owner_email = ? AS owner, EXISTS(SELECT 1 FROM json_each(albums.shared_with) WHERE value = ?) AS shared
     FROM albums WHERE name IN (SELECT value FROM json_each(?))`
  )
    .bind(user.email, user.email, JSON.stringify(albums))
    .all<{ name: string; owner: number | null; shared: number }>();
  const byName = new Map(roles.results.map((r) => [r.name, r]));
  let foreign = false;
  for (const album of albums) {
    const role = byName.get(album);
    if (!role || (!role.owner && !role.shared)) return c.text('Not Found', 404);
    if (!role.owner) foreign = true;
  }
  if (foreign) return c.text('Forbidden', 403);
  return { rows: found.results };
}

async function writeOverride(c: Ctx, ids: string[], valueFor: (row: PhotoRow) => string | null) {
  const owned = await ownedPhotos(c, ids);
  if (owned instanceof Response) return owned;
  const statements = owned.rows.map((row) => {
    const value = valueFor(row);
    row.user_species = value;
    return c.env.DB.prepare('UPDATE photos SET user_species = ?, search_text = ?, search_primary = ? WHERE id = ?').bind(
      value,
      searchTextForRow(row),
      primaryTextForRow(row),
      row.id
    );
  });
  // The owner's own cached species list is stale now: drop it so the next read builds it again.
  statements.push(c.env.DB.prepare("DELETE FROM insights_cache WHERE topic = 'species'"));
  await c.env.DB.batch(statements);
  return c.json({ updated: owned.rows.length });
}

/** Sets the species of photos, or marks them "Not an animal" (species null). Album owner only. */
export async function putSpeciesRoute(c: Ctx) {
  const parsed = putBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const { photoIds: ids, species, replace } = parsed.data;
  const list = species === null ? [] : Array.isArray(species) ? species : [species];
  // One entry for each scientific name: the last one wins.
  const override = (entries: { common: string; scientific: string }[]) =>
    JSON.stringify(namedSpecies([...new Map(entries.map((s) => [s.scientific, s])).values()]));
  if (replace === undefined) {
    const value = override(list);
    return writeOverride(c, ids, () => value);
  }
  return writeOverride(c, ids, (row) => {
    const rest = shownSpecies(row)
      .filter((e) => e.scientific !== replace)
      .map((e) => ({ common: e.common, scientific: e.scientific }));
    return override([...rest, ...list]);
  });
}

/** Clears the override, so the model species show again. Album owner only. */
export async function deleteSpeciesRoute(c: Ctx) {
  const parsed = deleteBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  return writeOverride(c, parsed.data.photoIds, () => null);
}

/**
 * `DELETE /species/:name`: removes one species from the photos in the albums the caller owns. A photo with other
 * species keeps them. A photo with only this species becomes "Not an animal". It handles 200 photos at most, so the
 * client calls it again while `remaining` is true. Each call reads at most 200 photo rows and writes the same number.
 */
export async function deleteSpeciesNameRoute(c: Ctx) {
  const name = c.req.param('name') ?? '';
  const user = userOf(c);
  const access = photoAccess(user, 'p');
  const visible = await c.env.DB.prepare(
    `SELECT COALESCE(MAX(va.owner_email = ?), 0) AS owner, COUNT(*) AS n FROM species_photos sp JOIN photos p ON p.id = sp.photo_id${access.join}
     WHERE sp.scientific = ?${access.where}`
  )
    .bind(user.email, name, ...access.params)
    .first<{ owner: number; n: number }>();
  if (!visible || visible.n === 0) {
    // Everything already removed: the same call is done, not an error, for the owner who repeats it.
    const mine = await c.env.DB.prepare('SELECT 1 AS ok FROM albums WHERE owner_email = ? LIMIT 1').bind(user.email).first();
    return mine ? c.json({ updated: 0, remaining: false }) : c.text('Not Found', 404);
  }
  if (!visible.owner) return c.text('Forbidden', 403);
  const found = await c.env.DB.prepare(
    `SELECT p.* FROM species_photos sp JOIN photos p ON p.id = sp.photo_id JOIN albums va ON va.name = p.album
     WHERE sp.scientific = ? AND va.owner_email = ? ORDER BY sp.photo_id LIMIT ${MAX_IDS + 1}`
  )
    .bind(name, user.email)
    .all<PhotoRow>();
  const rows = found.results.slice(0, MAX_IDS);
  const statements = rows.map((row) => {
    const rest = shownSpecies(row)
      .filter((e) => e.scientific !== name)
      .map((e) => ({ common: e.common, scientific: e.scientific }));
    row.user_species = JSON.stringify(rest);
    return c.env.DB.prepare('UPDATE photos SET user_species = ?, search_text = ?, search_primary = ? WHERE id = ?').bind(
      row.user_species,
      searchTextForRow(row),
      primaryTextForRow(row),
      row.id
    );
  });
  statements.push(c.env.DB.prepare("DELETE FROM insights_cache WHERE topic = 'species'"));
  await c.env.DB.batch(statements);
  return c.json({ updated: rows.length, remaining: found.results.length > MAX_IDS });
}

const likeEscape = (text: string) => text.replace(/[\\%_]/g, (m) => '\\' + m);

/**
 * Species names for the picker, from the species of the visible photos. Reads the matching species_photos rows
 * (a substring match cannot use an index, so it scans the table, about one row per photo) and one photos probe each.
 */
export async function suggestSpeciesRoute(c: Ctx) {
  const q = (c.req.query('q') ?? '').trim();
  if (q.length < 1 || q.length > 80) return c.json({ error: 'q must have 1 to 80 characters' }, 400);
  const scope = scopeFor(userOf(c), 'p.album');
  const like = `%${likeEscape(q)}%`;
  const prefix = `${likeEscape(q)}%`;
  const result = await c.env.DB.prepare(
    `SELECT sp.scientific AS scientific, MIN(sp.common) AS common, COUNT(*) AS n,
            MAX(sp.common LIKE ? ESCAPE '\\' OR sp.scientific LIKE ? ESCAPE '\\') AS starts
     FROM species_photos sp JOIN photos p ON p.id = sp.photo_id
     WHERE (sp.common LIKE ? ESCAPE '\\' OR sp.scientific LIKE ? ESCAPE '\\')${scope.sql}
     GROUP BY sp.scientific ORDER BY starts DESC, n DESC, sp.scientific LIMIT 10`
  )
    .bind(prefix, prefix, like, like, ...scope.params)
    .all<{ scientific: string; common: string }>();
  return c.json({ species: result.results.map((r) => ({ common: r.common, scientific: r.scientific })) });
}

// ---------------------------------------------------------------------------------------------------------------------
// List, detail and cover
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The full list of one viewer is cached in insights_cache (topic `species`) for this many seconds. The owner's own
 * species edits delete the rows at once; other viewers see a change within this time.
 */
export const LIST_TTL_SECONDS = 120;
const LIST_VERSION = 2;

/** A species cover; `framing` is the viewer's own position of it, null for the centre or a default cover. */
interface Cover {
  photoId: string;
  thumbnailUrl: string;
  framing: Framing | null;
}

interface Summary {
  scientific: string;
  common: string;
  photoCount: number;
  albumCount: number;
  cover: Cover;
}

/**
 * Every species the viewer can see, built by two grouped reads over species_photos joined to photos: counts, and the
 * best photo (combined rating) with its common name. Reads about one row for each visible photo that has a species.
 */
async function buildList(c: Ctx): Promise<Summary[]> {
  const scope = scopeFor(userOf(c), 'p.album');
  const [counts, tops] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT sp.scientific AS scientific, COUNT(*) AS n, COUNT(DISTINCT p.album) AS albums
       FROM species_photos sp JOIN photos p ON p.id = sp.photo_id
       WHERE sp.score >= ${LIST_MIN_SCORE} AND p.content_hash > ''${scope.sql} GROUP BY sp.scientific`
    ).bind(...scope.params),
    c.env.DB.prepare(
      `SELECT scientific, common, id, content_hash FROM (
         SELECT sp.scientific AS scientific, sp.common AS common, p.id AS id, p.content_hash AS content_hash,
                ROW_NUMBER() OVER (PARTITION BY sp.scientific ORDER BY ${COMBINED_SCORE_SQL} DESC, p.id) AS rn
         FROM species_photos sp JOIN photos p ON p.id = sp.photo_id
         WHERE sp.score >= ${LIST_MIN_SCORE} AND p.content_hash > ''${scope.sql})
       WHERE rn = 1`
    ).bind(...scope.params),
  ]);
  const top = new Map((tops.results as { scientific: string; common: string; id: string; content_hash: string }[]).map((r) => [r.scientific, r]));
  const out: Summary[] = [];
  for (const r of counts.results as { scientific: string; n: number; albums: number }[]) {
    const t = top.get(r.scientific);
    if (!t) continue;
    out.push({
      scientific: r.scientific,
      common: t.common,
      photoCount: r.n,
      albumCount: r.albums,
      cover: { photoId: t.id, thumbnailUrl: `/thumbnails/${t.content_hash}`, framing: null },
    });
  }
  return out;
}

/** The viewer's own covers for these species, kept only when the photo is visible and still has the species. */
async function viewerCovers(c: Ctx, names: string[]): Promise<Map<string, Cover>> {
  if (names.length === 0) return new Map();
  const user = userOf(c);
  const scope = scopeFor(user, 'p.album');
  const { results } = await c.env.DB.prepare(
    `SELECT sc.scientific AS scientific, sc.framing AS framing, p.id AS id, p.content_hash AS content_hash
     FROM species_covers sc
     JOIN species_photos sp ON sp.photo_id = sc.photo_id AND sp.scientific = sc.scientific
     JOIN photos p ON p.id = sc.photo_id
     WHERE sc.user_email = ? AND sc.scientific IN (SELECT value FROM json_each(?)) AND p.content_hash > ''${scope.sql}`
  )
    .bind(user.email, JSON.stringify(names), ...scope.params)
    .all<{ scientific: string; framing: string | null; id: string; content_hash: string }>();
  return new Map(results.map((r) => [r.scientific, { photoId: r.id, thumbnailUrl: `/thumbnails/${r.content_hash}`, framing: parseFramingJson(r.framing) }]));
}

/** Every visible species with its photo count, for the search box: one grouped scan, no covers. */
async function buildNames(c: Ctx) {
  const scope = scopeFor(userOf(c), 'p.album');
  const { results } = await c.env.DB.prepare(
    `SELECT sp.scientific AS scientific, MIN(sp.common) AS common, COUNT(*) AS photoCount
     FROM species_photos sp JOIN photos p ON p.id = sp.photo_id
     WHERE sp.score >= ${LIST_MIN_SCORE} AND p.content_hash > ''${scope.sql} GROUP BY sp.scientific`
  )
    .bind(...scope.params)
    .all<{ scientific: string; common: string; photoCount: number }>();
  return results;
}

/** `GET /species?sort=name|count&q=&limit=&offset=`: the species of the visible photos, a page of at most 48.
 * `GET /species?all=1`: all their names (no covers), cached like the list. */
export async function listSpeciesRoute(c: Ctx) {
  const sort = c.req.query('sort') === 'count' ? 'count' : 'name';
  const q = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 80);
  const limit = Math.min(Math.max(Math.floor(Number(c.req.query('limit'))) || 24, 1), 48);
  const offset = Math.max(Math.floor(Number(c.req.query('offset'))) || 0, 0);
  const user = userOf(c);
  const bucket = String(Math.floor(Date.now() / (LIST_TTL_SECONDS * 1000)));
  if (c.req.query('all') === '1') {
    const names = await cachedText(c.env.DB, user.email, 'species-names', bucket, LIST_VERSION, async () => JSON.stringify(await buildNames(c)));
    return c.body(`{"species":${names}}`, 200, { 'Content-Type': 'application/json' });
  }
  const text = await cachedText(c.env.DB, user.email, 'species', bucket, LIST_VERSION, async () => JSON.stringify(await buildList(c)));
  let all = JSON.parse(text) as Summary[];
  if (q) all = all.filter((s) => s.common.toLowerCase().includes(q) || s.scientific.toLowerCase().includes(q));
  const byName = (a: Summary, b: Summary) => a.common.localeCompare(b.common, 'en', { sensitivity: 'base' }) || a.scientific.localeCompare(b.scientific);
  all.sort(sort === 'count' ? (a, b) => b.photoCount - a.photoCount || byName(a, b) : byName);
  const page = all.slice(offset, offset + limit);
  const covers = await viewerCovers(c, page.map((s) => s.scientific));
  return c.json({ species: page.map((s) => ({ ...s, cover: covers.get(s.scientific) ?? s.cover })), total: all.length });
}

/** `GET /species/:name`: one species with counts, the viewer's cover and canEdit. 404 when the viewer sees no photo. */
export async function getSpeciesRoute(c: Ctx) {
  const name = c.req.param('name') ?? '';
  const user = userOf(c);
  const access = photoAccess(user, 'p');
  const base = `FROM species_photos sp JOIN photos p ON p.id = sp.photo_id${access.join} WHERE sp.scientific = ? AND p.content_hash > ''${access.where}`;
  const [stats, top] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n, COUNT(DISTINCT p.album) AS albums, COALESCE(MAX(va.owner_email = ?), 0) AS can_edit ${base} AND sp.score >= ${LIST_MIN_SCORE}`
    ).bind(user.email, name, ...access.params),
    c.env.DB.prepare(
      `SELECT sp.common AS common, p.id AS id, p.content_hash AS content_hash ${base} AND sp.score >= ${LIST_MIN_SCORE}
       ORDER BY ${COMBINED_SCORE_SQL} DESC, p.id LIMIT 1`
    ).bind(name, ...access.params),
  ]);
  const s = stats.results[0] as { n: number; albums: number; can_edit: number };
  const t = top.results[0] as { common: string; id: string; content_hash: string } | undefined;
  if (!s || s.n === 0 || !t) return c.text('Not Found', 404);
  const own = (await viewerCovers(c, [name])).get(name);
  return c.json({
    scientific: name,
    common: t.common,
    photoCount: s.n,
    albumCount: s.albums,
    cover: own ?? { photoId: t.id, thumbnailUrl: `/thumbnails/${t.content_hash}`, framing: null },
    canEdit: s.can_edit === 1,
  });
}

const coverBody = z.object({ photoId: z.string().check(z.minLength(1), z.maxLength(128)) });

/** Whether the viewer can see this photo and it has this species. One indexed probe. */
async function canCover(c: Ctx, name: string, photoId: string): Promise<boolean> {
  const access = photoAccess(userOf(c), 'p');
  const found = await c.env.DB.prepare(
    `SELECT 1 AS ok FROM species_photos sp JOIN photos p ON p.id = sp.photo_id${access.join} WHERE sp.photo_id = ? AND sp.scientific = ?${access.where}`
  )
    .bind(photoId, name, ...access.params)
    .first();
  return found !== null;
}

/**
 * `PUT /species/:name/cover`: the viewer's own cover. Any viewer may set it: it is a display choice, like the favourites cover.
 * The framing stays only when the photo stays the same.
 */
export async function putSpeciesCoverRoute(c: Ctx) {
  const parsed = coverBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const name = c.req.param('name') ?? '';
  if (!(await canCover(c, name, parsed.data.photoId))) return c.text('Not Found', 404);
  await c.env.DB.prepare(
    `INSERT INTO species_covers (user_email, scientific, photo_id) VALUES (?, ?, ?)
     ON CONFLICT(user_email, scientific) DO UPDATE SET
       framing = CASE WHEN photo_id = excluded.photo_id THEN framing ELSE NULL END, photo_id = excluded.photo_id`
  )
    .bind(userOf(c).email, name, parsed.data.photoId)
    .run();
  return c.json({ scientific: name, photoId: parsed.data.photoId });
}

const percent = z.number().check(z.minimum(0), z.maximum(100));
const framingBody = z.object({
  photoId: z.string().check(z.minLength(1), z.maxLength(128)),
  x: percent,
  y: percent,
  zoom: z.number().check(z.minimum(1), z.maximum(MAX_ZOOM)),
});

/**
 * `PUT /species/:name/cover/framing`: the viewer's own cover and where it sits in its square frame. The cover becomes
 * `photoId` (a viewer with the default cover has no row, so this pins it). The centre at 1x is stored as NULL.
 * D1: 1 indexed read (canCover) and 1 write (one `species_covers` row).
 */
export async function putSpeciesCoverFramingRoute(c: Ctx) {
  const parsed = framingBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const { photoId, x, y, zoom } = parsed.data;
  const name = c.req.param('name') ?? '';
  if (!(await canCover(c, name, photoId))) return c.text('Not Found', 404);
  const framing: Framing | null = x === 50 && y === 50 && zoom === 1 ? null : { x, y, zoom };
  await c.env.DB.prepare(
    `INSERT INTO species_covers (user_email, scientific, photo_id, framing) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_email, scientific) DO UPDATE SET photo_id = excluded.photo_id, framing = excluded.framing`
  )
    .bind(userOf(c).email, name, photoId, framing && JSON.stringify(framing))
    .run();
  return c.json({ scientific: name, photoId, framing });
}

// ---------------------------------------------------------------------------------------------------------------------
// Honeycomb rounds
// ---------------------------------------------------------------------------------------------------------------------

const ROUNDS = 10;
const PROBES = 40;
/** In the random game a photo must have exactly one species with at least this score (an override has 1). */
export const HONEYCOMB_MIN_SCORE = 0.95;

interface Round {
  photo: { id: string; album: string; source: string; thumbnailUrl: string; rating: number | null };
  answer: string;
  choices: string[];
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface Hit {
  scientific: string;
  common: string;
  score: number;
  cnt: number;
  id: string;
  album: string;
  source: string;
  content_hash: string;
  rating: number | null;
}

const photoOf = (h: Pick<Hit, 'id' | 'album' | 'source' | 'content_hash' | 'rating'>) => ({
  id: h.id,
  album: h.album,
  source: h.source,
  thumbnailUrl: `/thumbnails/${h.content_hash}`,
  rating: h.rating,
});

/**
 * `GET /species/honeycomb[?species=<scientific>]`: up to 10 rounds. Without `species`: one photo for each of random
 * species, and the player names the species. With it: random photos of that species, and the player names the album.
 *
 * Random picks use at most 40 single-row probes in one batch (a random rowid, then the next qualifying row), never
 * ORDER BY random() over a table. Cost: one MAX(rowid), then at most 40 probes of about 1 species_photos row, 1 photos
 * row and 1 albums row each, plus one albums read in album mode.
 */
export async function honeycombRoute(c: Ctx) {
  const user = userOf(c);
  const access = photoAccess(user, 'p');
  const species = c.req.query('species');
  const select = `p.id AS id, p.album AS album, p.source AS source, p.content_hash AS content_hash, ${COMBINED_SCORE_SQL} AS rating`;

  if (species !== undefined) {
    const sql = `SELECT ${select} FROM species_photos sp JOIN photos p ON p.id = sp.photo_id${access.join}
      WHERE sp.scientific = ? AND sp.photo_id >= ? AND p.content_hash > ''${access.where} ORDER BY sp.photo_id LIMIT 1`;
    const probes = Array.from({ length: PROBES }, (_, i) =>
      c.env.DB.prepare(sql).bind(species, i === 0 ? '' : crypto.randomUUID(), ...access.params)
    );
    const visible = scopeFor(user, 'name');
    const [albums, ...answers] = await c.env.DB.batch<Record<string, unknown>>([
      c.env.DB.prepare(`SELECT name FROM albums WHERE 1 = 1${visible.sql}`).bind(...visible.params),
      ...probes,
    ]);
    const names = (albums.results as { name: string }[]).map((r) => r.name);
    const seen = new Map<string, Hit>();
    for (const a of answers) {
      const h = a.results[0] as unknown as Hit | undefined;
      if (h) seen.set(h.id, h);
    }
    const hits = shuffle([...seen.values()]);
    // One round for each album first, so the answers differ, then the rest.
    const firstOfAlbum = new Set<string>();
    const ordered = [...hits.filter((h) => !firstOfAlbum.has(h.album) && firstOfAlbum.add(h.album)), ...hits.filter((h) => !firstOfAlbum.has(h.id))];
    const picked = [...new Map(ordered.map((h) => [h.id, h])).values()].slice(0, ROUNDS);
    if (names.length < 2) return c.json({ rounds: [] });
    const inSpecies = new Set(hits.map((h) => h.album));
    const rounds: Round[] = picked.map((h) => {
      const others = names.filter((n) => n !== h.album);
      const near = shuffle(others.filter((n) => inSpecies.has(n)));
      const far = shuffle(others.filter((n) => !inSpecies.has(n)));
      const choices = shuffle([h.album, ...[...near, ...far].slice(0, 3)]);
      return { photo: photoOf(h), answer: h.album, choices };
    });
    return c.json({ rounds });
  }

  const max = await c.env.DB.prepare('SELECT MAX(rowid) AS m FROM species_photos').first<{ m: number | null }>();
  if (!max?.m) return c.json({ rounds: [] });
  const sql = `SELECT sp.scientific AS scientific, sp.common AS common, sp.score AS score,
      (SELECT COUNT(*) FROM species_photos x WHERE x.photo_id = sp.photo_id) AS cnt, ${select}
    FROM species_photos sp JOIN photos p ON p.id = sp.photo_id${access.join}
    WHERE sp.rowid >= ? AND p.content_hash > ''${access.where} LIMIT 1`;
  const answers = await c.env.DB.batch<Record<string, unknown>>(
    Array.from({ length: PROBES }, () => c.env.DB.prepare(sql).bind(1 + Math.floor(Math.random() * max.m!), ...access.params))
  );
  const hits = answers.map((a) => a.results[0] as unknown as Hit | undefined).filter((h): h is Hit => !!h);
  // Every species seen is a possible wrong choice. The answers need a confident photo with that one species only.
  const pool = [...new Set(hits.map((h) => h.common))];
  const bySpecies = new Map<string, Hit>();
  for (const h of shuffle(hits)) {
    if (h.cnt === 1 && h.score >= HONEYCOMB_MIN_SCORE && !bySpecies.has(h.scientific)) bySpecies.set(h.scientific, h);
  }
  if (pool.length < 4) return c.json({ rounds: [] });
  const rounds: Round[] = [...bySpecies.values()].slice(0, ROUNDS).map((h) => ({
    photo: photoOf(h),
    answer: h.common,
    choices: shuffle([h.common, ...shuffle(pool.filter((n) => n !== h.common)).slice(0, 3)]),
  }));
  return c.json({ rounds });
}
