# Favourites

Read this before you change the favourite heart, the Favourites album, `favorites` or `favorite_prefs`.

A favourite is private to one user. Favourites show as a virtual album with the reserved name `@favourites`. The
interface shows the label "Favourites". The album tables and their triggers do not change.

## Parts

| Area | Files |
|---|---|
| Tables (migration 0028) | `worker/migrations/0028_favorites.sql`: `favorites`, `favorite_prefs` |
| Name, cap, SQL helpers | `worker/src/db/favorites.ts` (`FAVOURITES_ALBUM`, `MAX_FAVORITES`, `albumPick`, `favouritesEntry`) |
| `PUT` and `DELETE /favorites/:photoId` | `worker/src/routes/favorites.ts` |
| Cover and framing | `putFavouritesCover` and `putFavouritesFraming` in the same file, called by the album routes |
| Album routes with a Favourites case | `photos.ts` (`/albums`, `/albums/cover`), `framing.ts`, `shares.ts`, `album-contents.ts`, `carousel.ts`, search |
| Frontend | `src/services/favorites.ts`, `src/components/FavoriteButton.tsx`, `AlbumCard.tsx`, `AlbumPhotos.tsx` |

## Rules

- Scope every Favourites read with `scopeFor`. `albumPick` only picks the favourites. It never replaces the scope.
  A photo of an album that the viewer lost is hidden and its row stays.
- The reserved name is `@favourites`. `POST /ingest/photo` gives 400 for an album with this name.
- A favourite never gives write access. Edit rights come from the album, as before.
- `PUT /albums/shares` gives 403 for Favourites, before any D1 call. The interface hides Share.
- One user has at most `MAX_FAVORITES` (2000) rows. The cap counts orphan rows. `PUT` over the cap gives 409.
  `PUT` and `DELETE` are idempotent.
- `photo_id` has no foreign key. Every read joins `photos` and the scope, so an orphan row has no effect.
- The flag `favorite` is in photo detail, search and `PATCH` responses only. It shows the caller's own state.
  A photo without the flag has no heart.
- The agent and the ingest routes never write favourites.

## Behaviour

- `GET /albums` lists the Favourites entry first when the user has a visible favourite. It takes one slot of page 1,
  so a page never holds more than `limit` items, and `total` counts it. Real albums on later pages start one earlier.
  `sort=indexed` (the dashboard) leaves the entry out.
  `GET /albums?name=@favourites&limit=1` always returns the entry, so the page stays open at 0 photos.
- The cover is the user's own pick in `favorite_prefs`. Without a pick, it is the newest visible favourite.
  The owner role applies, so the cover and framing controls show.
- `/albums/contents`, `/albums/carousel` and `/search?album=@favourites` filter through the favourites of the caller.
  The carousel total counts visible favourites.
- The heart shows on tiles (not in pick mode) and on photo detail. It shows the new state at once. A failed write
  restores the old state and shows a message.
- After a write, the browser patches the flag in cached lists. It reads again only the queries that key on
  `@favourites`, and `albums-page`.

## Costs

| Request | D1 cost |
|---|---|
| `PUT` or `DELETE /favorites/:id` | 2 reads (cap count, photo scope) and 1 write |
| Search page | 1 extra statement for the flag, a primary key probe for each returned row |
| Favourites search, contents | Start from the caller's `favorites` rows, probe `photos` and `faces` by key |
| Carousel page | Up to 2000 `favorites` rows (the cap), no sort index for this case |
| `GET /albums` page | 1 extra summary statement (one window query) on every page, and 1 extra album row |

- `worker/test/query-plans.test.ts` shows no scan of `photos` or `faces` for these queries.
- I did not measure real D1 latency. Measure with `wrangler tail` and `wrangler d1 insights`
  (see `docs/development.md`).
