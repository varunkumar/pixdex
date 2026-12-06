/** The reserved album name of the virtual Favourites album. Ingest never accepts it as a real album. */
export const FAVOURITES_ALBUM = '@favourites';

/** At most this many favourites for each user. It bounds every favourites read, including the carousel scan. */
export const MAX_FAVORITES = 2000;

export const isFavouritesAlbum = (name: string | null | undefined): boolean => name === FAVOURITES_ALBUM;
