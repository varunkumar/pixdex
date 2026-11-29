import type { Context } from 'hono';
import { userOf, type User } from '../access';
import { COMBINED_SCORE_SQL } from '../db/rating';
import { scopeFor, visibleAlbumsSql } from '../db/visibility';
import { cachedText, CAMERA_OFFSET_MINUTES, indiaDate } from '../insights/common';
import type { Env } from '../types';

/** Raise this when the shape or a rule of the answer changes: cached answers are then calculated again. */
export const GALAXY_VERSION = 1;
export const MIN_PERSON_PHOTOS = 5;
export const MAX_GALAXY_PEOPLE = 100;
export const MIN_LINK_PHOTOS = 2;
export const LINKS_PER_PERSON = 6;
export const MAX_GALAXY_LINKS = 600;
export const MAX_TOGETHER_PHOTOS = 12;

/** The camera year of `column`, or NULL for a date that cannot be believed. Binds today. */
const yearSql = (column: string, today: string) => `(SELECT CAST(substr(t, 1, 4) AS INTEGER)
       FROM (SELECT datetime(${column}, '+${CAMERA_OFFSET_MINUTES} minutes') AS t)
       WHERE t >= '1990-01-01' AND t < date(${today}, '+2 days'))`;

/**
 * The whole answer as one JSON text, from one pass over the faces of the visible photos. It starts at the albums, then
 * walks their photos and the faces of each photo, so it never reads the faces of other albums. `s` has one row for
 * each set of people and camera year; people and pairs come from those rows, so SQL does all the grouping.
 * Binds: today, scope params.
 */
export const galaxySql = (scopeSql: string) => `WITH s AS MATERIALIZED (
  SELECT people, year, COUNT(*) AS n FROM (
    SELECT json_group_array(DISTINCT f.person_id) AS people,
      ${yearSql('ph.date_time', '?')} AS year
    FROM photos ph CROSS JOIN faces f ON f.photo_id = ph.id
    WHERE f.person_id IS NOT NULL AND +f.assign_status IN ('auto', 'confirmed') AND +f.ignored_at IS NULL${scopeSql}
    GROUP BY ph.id
  ) GROUP BY people, year
),
py AS MATERIALIZED (
  SELECT m.value AS id, s.year AS year, SUM(s.n) AS n FROM s CROSS JOIN json_each(s.people) AS m GROUP BY 1, 2
),
top AS MATERIALIZED (
  SELECT id, SUM(n) AS photos, json_group_array(json_array(year, n)) FILTER (WHERE year IS NOT NULL) AS years
  FROM py GROUP BY id HAVING SUM(n) >= ${MIN_PERSON_PHOTOS} ORDER BY photos DESC, id LIMIT ${MAX_GALAXY_PEOPLE}
),
ly AS MATERIALIZED (
  SELECT m.value AS a, n.value AS b, s.year AS year, SUM(s.n) AS n
  FROM s CROSS JOIN json_each(s.people) AS m CROSS JOIN json_each(s.people) AS n ON n.value > m.value
  WHERE m.value IN (SELECT id FROM top) AND n.value IN (SELECT id FROM top)
  GROUP BY 1, 2, 3
),
l AS MATERIALIZED (
  SELECT a, b, SUM(n) AS photos, json_group_array(json_array(year, n)) FILTER (WHERE year IS NOT NULL) AS years
  FROM ly GROUP BY a, b HAVING SUM(n) >= ${MIN_LINK_PHOTOS}
),
ranked AS (
  SELECT a, b, ROW_NUMBER() OVER (PARTITION BY who ORDER BY photos DESC, a, b) AS rn
  FROM (SELECT a AS who, a, b, photos FROM l UNION ALL SELECT b, a, b, photos FROM l)
),
kept AS MATERIALIZED (
  SELECT l.a, l.b, l.photos, l.years FROM l
  WHERE (l.a, l.b) IN (SELECT a, b FROM ranked WHERE rn <= ${LINKS_PER_PERSON})
  ORDER BY l.photos DESC, l.a, l.b LIMIT ${MAX_GALAXY_LINKS}
)
SELECT json_object(
  'people', json((SELECT json_group_array(json_object('id', id, 'photos', photos, 'years', json(years))) FROM top)),
  'links', json((SELECT json_group_array(json_object('a', a, 'b', b, 'photos', photos, 'years', json(years))) FROM kept))
) AS data`;

/** 16 hex characters of the visible album names: a share that starts or ends gives a new key. One query. */
async function albumsKey(db: D1Database, user: User): Promise<string> {
  const visible = visibleAlbumsSql(user);
  const { results } = await db
    .prepare(`SELECT name FROM albums WHERE name IN ${visible.sql} ORDER BY name`)
    .bind(...visible.params)
    .all<{ name: string }>();
  const bytes = new TextEncoder().encode(JSON.stringify(results.map((r) => r.name)));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

class Limited extends Error {}

/**
 * People and links of the visible photos, as ids and counts only: names come from `GET /people`. One cached row for
 * each viewer, new on a new India day or a new list of visible albums. A hit reads the visible albums and 1 cache row
 * and parses nothing. GALAXY_LIMITER bounds the calculations of each viewer; an absent binding means no limit.
 */
export async function galaxyRoute(c: Context<{ Bindings: Env }>) {
  const user = userOf(c);
  const db = c.env.DB;
  const today = indiaDate(new Date());
  const key = `${today}:${await albumsKey(db, user)}`;
  try {
    const text = await cachedText(db, user.email, 'galaxy', key, GALAXY_VERSION, async () => {
      if (c.env.GALAXY_LIMITER && !(await c.env.GALAXY_LIMITER.limit({ key: user.email })).success) throw new Limited();
      const access = scopeFor(user, 'ph.album');
      const row = await db.prepare(galaxySql(access.sql)).bind(today, ...access.params).first<{ data: string }>();
      return row!.data;
    });
    return c.body(text, 200, { 'Content-Type': 'application/json' });
  } catch (error) {
    if (error instanceof Limited) return c.json({ error: 'Too many requests' }, 429);
    throw error;
  }
}

/**
 * Photos that show both people: the faces of `a` drive it, and each photo is probed for `b` by photo. The best 12 of
 * each year come back, with the count of all shared photos. The unary `+` keeps the probe on the photo index.
 * Binds: today, a, b, scope params.
 */
export const togetherSql = (scopeSql: string) => `WITH hit AS (
    SELECT DISTINCT f.photo_id AS id FROM faces f
    WHERE f.person_id = ?2 AND +f.assign_status IN ('auto', 'confirmed') AND +f.ignored_at IS NULL
      AND EXISTS (SELECT 1 FROM faces g WHERE g.photo_id = f.photo_id AND +g.person_id = ?3
        AND +g.assign_status IN ('auto', 'confirmed') AND +g.ignored_at IS NULL)),
  shown AS (
    SELECT ph.id AS id, ph.content_hash AS content_hash, ${yearSql('ph.date_time', '?1')} AS year,
      ${COMBINED_SCORE_SQL} AS score
    FROM hit CROSS JOIN photos ph ON ph.id = hit.id
    WHERE 1 = 1${scopeSql}),
  ranked AS (
    SELECT id, content_hash, year, COUNT(*) OVER () AS total,
      ROW_NUMBER() OVER (PARTITION BY year ORDER BY score DESC, id) AS rank
    FROM shown)
  SELECT id, content_hash, year, total FROM ranked WHERE rank <= ${MAX_TOGETHER_PHOTOS} ORDER BY year, rank`;

/**
 * At most `max` rows, spread over the years. `rows` are best first within a year. With more years than places, the
 * best row of evenly spaced years (the first and the last included); else the years take turns. The answer is oldest
 * first, and rows without a year are last.
 */
export function spreadByYear<T extends { year: number | null }>(rows: T[], max = MAX_TOGETHER_PHOTOS): T[] {
  const groups = new Map<number | null, T[]>();
  for (const row of rows) {
    const group = groups.get(row.year);
    if (group) group.push(row);
    else groups.set(row.year, [row]);
  }
  const years = [...groups.keys()].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
  const dated = years.filter((y) => y !== null);
  if (dated.length >= max)
    return Array.from({ length: max }, (_, i) => groups.get(dated[Math.round((i * (dated.length - 1)) / (max - 1))])![0]);
  const taken = new Map(years.map((y) => [y, 0]));
  for (let left = Math.min(max, rows.length); left > 0; )
    for (const year of years) {
      const count = taken.get(year)!;
      if (left === 0 || count >= groups.get(year)!.length) continue;
      taken.set(year, count + 1);
      left--;
    }
  return years.flatMap((y) => groups.get(y)!.slice(0, taken.get(y)));
}

/**
 * Up to 12 photos of two people, for a selected link. An unknown or invisible person matches nothing. D1: 1
 * statement, 0 writes, about 9 rows for each face of `a` (the browser sends the person with fewer photos as `a`).
 */
export async function togetherRoute(c: Context<{ Bindings: Env }>) {
  const a = c.req.query('a') ?? '';
  const b = c.req.query('b') ?? '';
  if (!a || !b || a === b) return c.json({ error: 'a and b must be two different ids' }, 400);
  const user = userOf(c);
  if (c.env.TOGETHER_LIMITER && !(await c.env.TOGETHER_LIMITER.limit({ key: user.email })).success)
    return c.json({ error: 'Too many requests' }, 429);
  const access = scopeFor(user, 'ph.album');
  const { results } = await c.env.DB.prepare(togetherSql(access.sql))
    .bind(indiaDate(new Date()), a, b, ...access.params)
    .all<{ id: string; content_hash: string; year: number | null; total: number }>();
  return c.json({
    total: results[0]?.total ?? 0,
    photos: spreadByYear(results).map((r) => ({ id: r.id, thumbnailUrl: `/thumbnails/${r.content_hash}`, year: r.year })),
  });
}
