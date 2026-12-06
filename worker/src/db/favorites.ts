import { parseFraming, type Framing } from './framing';
import { scopeFor } from './visibility';

/** The reserved album name of the virtual Favourites album. Ingest never accepts it as a real album. */
export const FAVOURITES_ALBUM = '@favourites';

/** At most this many favourites for each user. It bounds every favourites read, including the carousel scan. */
export const MAX_FAVORITES = 2000;

/**
 * SQL for the caller's favourite flag of a photo row. One primary-key probe on (user_email, photo_id) per returned row,
 * so at most the page size. Its one parameter is the caller's email and comes first among the statement's parameters
 * when the expression is in the SELECT list.
 */
export const isFavoriteSql = (idColumn: string): string =>
  `EXISTS (SELECT 1 FROM favorites WHERE user_email = ? AND photo_id = ${idColumn}) AS is_favorite`;

/**
 * The WHERE fragment that picks the photos of an album name. A normal name compares the album column. The reserved
 * name picks the caller's favourite rows by photo id. It never replaces `scopeFor`: callers keep that fragment in the
 * query, so a favourite of a photo the viewer can no longer see never shows. D1: one primary-key range on
 * (user_email, ...) of at most MAX_FAVORITES entries.
 */
export function albumPick(user: { email: string }, name: string, albumColumn: string, idColumn: string): { sql: string; params: string[] } {
  return isFavouritesAlbum(name)
    ? { sql: `${idColumn} IN (SELECT photo_id FROM favorites WHERE user_email = ?)`, params: [user.email] }
    : { sql: `${albumColumn} = ?`, params: [name] };
}

export const isFavouritesAlbum = (name: string | null | undefined): boolean => name === FAVOURITES_ALBUM;

/** The album list entry of Favourites. It has the shape of an own album, plus `virtual`, and no share fields. */
export interface FavouritesEntry {
  name: typeof FAVOURITES_ALBUM;
  photoCount: number;
  coverPhotoId: string | null;
  coverThumbnailUrl: string | null;
  latestDate: string | null;
  coverFraming: Framing | null;
  role: 'owner';
  virtual: true;
}

/** The cover of Favourites and its content hash, which the framing route compares. Null for 0 favourites. */
export interface FavouritesCover {
  photoId: string;
  contentHash: string | null;
}

/** Binds: the caller's email, then the scope parameters. Exported for the query plan test. */
export const FAVOURITES_SUMMARY_SQL = (scopeSql: string): string =>
  `SELECT COUNT(*) OVER () AS n, MAX(ph.date_time) OVER () AS latest, ph.id AS id, ph.content_hash AS hash,
     pr.cover_framing AS framing
   FROM favorites fv CROSS JOIN photos ph ON ph.id = fv.photo_id
   LEFT JOIN favorite_prefs pr ON pr.user_email = fv.user_email
   WHERE fv.user_email = ?${scopeSql}
   ORDER BY (fv.photo_id = pr.cover_photo_id) DESC, fv.created_at DESC, fv.photo_id LIMIT 1`;

/**
 * The visible count, the newest date and the cover of the caller's Favourites in ONE statement. The cover is the
 * chosen photo (`favorite_prefs.cover_photo_id`) while it is still a visible favourite, else the newest favourite. The
 * viewer scope stays in the query, so a photo of a lost album counts for nothing and cannot be the cover.
 * D1: one statement that reads at most MAX_FAVORITES favorites rows, one photos probe each by key, and one prefs probe
 * (primary key). 0 writes. The sort and the window run over those rows only. Used on page 1 of the list and by the
 * framing route, so it is not on any per-photo path.
 */
export async function favouritesSummary(
  db: D1Database,
  user: { email: string }
): Promise<{ count: number; latest: string | null; cover: FavouritesCover | null; framingRaw: string | null }> {
  const scope = scopeFor(user, 'ph.album');
  const row = await db
    .prepare(FAVOURITES_SUMMARY_SQL(scope.sql))
    .bind(user.email, ...scope.params)
    .first<{ n: number; latest: string | null; id: string; hash: string | null; framing: string | null }>();
  if (!row) return { count: 0, latest: null, cover: null, framingRaw: null };
  return { count: row.n, latest: row.latest ?? null, cover: { photoId: row.id, contentHash: row.hash || null }, framingRaw: row.framing };
}

/** The Favourites entry for the album list. See `favouritesSummary` for the cost. */
export async function favouritesEntry(db: D1Database, user: { email: string }): Promise<FavouritesEntry> {
  const s = await favouritesSummary(db, user);
  const hash = s.cover?.contentHash ?? null;
  return {
    name: FAVOURITES_ALBUM,
    photoCount: s.count,
    coverPhotoId: s.cover?.photoId ?? null,
    coverThumbnailUrl: hash ? `/thumbnails/${hash}` : null,
    latestDate: s.latest,
    coverFraming: parseFraming(s.framingRaw, hash),
    role: 'owner',
    virtual: true,
  };
}
