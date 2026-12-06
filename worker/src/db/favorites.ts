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
