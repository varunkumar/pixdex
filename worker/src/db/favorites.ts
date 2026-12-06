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

export const isFavouritesAlbum = (name: string | null | undefined): boolean => name === FAVOURITES_ALBUM;
