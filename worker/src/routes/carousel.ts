import type { Context } from 'hono';
import { userOf } from '../access';
import { scopeFor } from '../db/visibility';
import { isFavouritesAlbum } from '../db/favorites';
import type { Env } from '../types';

export const CAROUSEL_PAGE = 500;

/** The three parts of the order: dated photos, then the ones with no date, then the ones with an empty date. */
export type Part = 0 | 1 | 2;
/**
 * The key before the first dated photo. A space comes before every date and after the empty one. A second term
 * `date_time > ''` would be the start of the index range instead of the cursor, so a page would read all before it.
 */
const FIRST_KEY = [' ', ''];
const PARTS: Record<Part, { where: string; order: string }> = {
  0: { where: '(ph.date_time, ph.id) > (?, ?)', order: 'ph.date_time, ph.id' },
  1: { where: 'ph.date_time IS NULL AND ph.id > ?', order: 'ph.id' },
  2: { where: "ph.date_time = '' AND ph.id > ?", order: 'ph.id' },
};

/**
 * One part of a page as one row: `found` rows were read (one more than the page has room for tells that the part goes
 * on), `photos` is the JSON text of the ones that fit, and `taken` and `id` are those of the last one. One range of
 * `idx_photos_album_order`, so there is no sort (the index is partial, so the query states its condition). Binds: album, the key (date and id, or id), the scope, then the room
 * plus 1 and the room three times.
 */
export const carouselSql = (part: Part, scopeSql: string, favourites = false) => `WITH page AS (
  SELECT ph.id AS id, ph.content_hash AS hash, ph.date_time AS taken
  FROM ${
    favourites
      ? // The caller's favourites (at most MAX_FAVORITES rows) joined to photos by key. The sort covers those rows only.
        'favorites fv CROSS JOIN photos ph ON ph.id = fv.photo_id WHERE fv.user_email = ?'
      : 'photos ph INDEXED BY idx_photos_album_order WHERE ph.album = ?'
  } AND ph.content_hash > '' AND ${PARTS[part].where}${scopeSql}
  ORDER BY ${PARTS[part].order} LIMIT ?
),
placed AS (SELECT id, hash, taken, ROW_NUMBER() OVER () AS n FROM page)
SELECT COUNT(*) AS found,
  json_group_array(json_object('id', id, 'hash', hash)) FILTER (WHERE n <= ?) AS photos,
  MAX(CASE WHEN n = ? THEN taken END) AS taken,
  MAX(CASE WHEN n = ? THEN id END) AS id
FROM placed`;

/** `0|<date>|<id>`, `1||<id>` or `2||<id>`. An empty id is the start of part 1 or 2. */
function parseCursor(after: string): { part: Part; key: string[] } | null {
  const dated = /^0\|([^|]+)\|(.+)$/s.exec(after);
  if (dated) return { part: 0, key: [dated[1], dated[2]] };
  const undated = /^([12])\|\|(.*)$/s.exec(after);
  return undated ? { part: Number(undated[1]) as Part, key: [undated[2]] } : null;
}

/**
 * One page of an album for the carousel, oldest first: ids and thumbnail hashes only, with no names, paths or dates.
 * SQL builds the list and the Worker passes the text on, with no loop over photos. D1: 1 primary-key read of the album
 * (visibility and photo count) and 1 to 3 statements that read the rows of the page, 0 writes.
 */
export async function carouselRoute(c: Context<{ Bindings: Env }>) {
  const name = c.req.query('name') ?? '';
  if (!name) return c.json({ error: 'name is required' }, 400);
  const after = c.req.query('after');
  const cursor = after === undefined ? { part: 0 as Part, key: FIRST_KEY } : parseCursor(after);
  if (!cursor) return c.json({ error: 'after is not valid' }, 400);
  const user = userOf(c);
  const vis = scopeFor(user, 'name');
  const scope = scopeFor(user, 'ph.album');
  const favourites = isFavouritesAlbum(name);
  // Favourites has no album row: the total counts the caller's favourites that the caller can see now.
  const album = favourites
    ? await c.env.DB.prepare(
        `SELECT COUNT(*) AS total FROM favorites fv CROSS JOIN photos ph ON ph.id = fv.photo_id
         WHERE fv.user_email = ? AND ph.content_hash > ''${scope.sql}`
      )
        .bind(user.email, ...scope.params)
        .first<{ total: number }>()
    : await c.env.DB.prepare(`SELECT photo_count AS total FROM albums WHERE name = ?${vis.sql}`)
        .bind(name, ...vis.params)
        .first<{ total: number }>();
  if (!album) return c.json({ error: 'Not found' }, 404);
  const subject = favourites ? user.email : name;

  const lists: string[] = [];
  let room = CAROUSEL_PAGE;
  let next: string | null = null;
  let key = cursor.key;
  for (let part: number = cursor.part; part <= 2; part++, key = ['']) {
    const row = (await c.env.DB.prepare(carouselSql(part as Part, scope.sql, favourites))
      .bind(subject, ...key, ...scope.params, room + 1, room, room, room)
      .first<{ found: number; photos: string; taken: string | null; id: string | null }>())!;
    // The array without its brackets, so the parts join into one.
    if (row.photos.length > 2) lists.push(row.photos.slice(1, -1));
    if (row.found > room) {
      // With no room left, the next page starts at the start of this part.
      next = part === 0 ? `0|${row.taken}|${row.id}` : `${part}||${row.id ?? ''}`;
      break;
    }
    room -= row.found;
  }
  return c.body(
    `{"total":${Number(album.total)},"photos":[${lists.join(',')}],"next":${JSON.stringify(next)}}`,
    200,
    { 'Content-Type': 'application/json' }
  );
}
