# Favourites: design

Date: 2026-12-06. Size: project. Read first: [albums](../../agents/albums.md), [access](../../agents/access.md),
[database](../../agents/database.md), [frontend](../../agents/frontend.md).

## Intent

A user marks photos as favourites. All favourites show as one special album, "Favourites", with the album features
(banner, People and Species tabs, filters, play all, slideshow picks). Uses: quick picking for slideshows, a "best of"
to revisit, and a personal short list. Favourites are never shared.

## Goals

- One heart control on each photo that the viewer can see. Owners and viewers both have it.
- Favourites are private to each user. Nobody else can read them, not even the owner of the album.
- A photo leaves Favourites at once when the viewer loses access to its album. The row stays and comes back if access returns.
- The Favourites page reuses the album page, its routes and its tabs.
- A new table and no change to the derived `albums` and `counters`.

## Non-goals and anti-goals

- No sharing of Favourites. The Share control is hidden and the share route gives 403.
- No change of edit rights. A favourite never gives write access to a photo (`canEdit` stays as it is).
- No manual order and no more than one list.
- No bulk favourite mode in this work. The slideshow picks work inside Favourites.
- The agent and ingest routes never write favourites.
- Anti-goal: a favourite must never reveal a photo the viewer cannot see.

## Approaches

| Subject | Options | Picked |
|---|---|---|
| Model | Real album rows (needs a photo-to-album join and rewrites the triggers); copied photos (duplicates faces and thumbnails); virtual album over a table | **Virtual album over a table** |
| Routing | Separate routes and a `favourites=1` param; reserved album name | **Reserved name `@favourites`** (owner pick): the album page, tabs and routes are reused |
| Storage of the cover | Browser only; one row for each user | **One row for each user** (`favorite_prefs`): the cover must follow the user across browsers |

## Constraints

- Worker CPU: 10 ms budget on the free plan. A favourites read must not loop over rows in the Worker.
- D1: use primary keys and set-based SQL. Check each new query with `EXPLAIN QUERY PLAN`.
- Migration is additive: `0028_favorites.sql`.
- Emails are lowercase and compared exactly. Names stay private (`PERSON_NAME_SQL`). New face queries skip ignored faces.
- `guardedWrite` registration is mandatory for each new write.

## Data

`favorites`: `user_email TEXT`, `photo_id TEXT`, `created_at TEXT`. Primary key `(user_email, photo_id)`,
`WITHOUT ROWID`. The primary key serves "all favourites of a user" and "is this photo a favourite".

`favorite_prefs`: `user_email TEXT` primary key, `cover_photo_id TEXT`, `cover_framing TEXT` (JSON like
`albums.cover_framing`, with the photo hash). NULL cover means the newest favourite.

No foreign key. Every read joins `photos` and the albums scope, so an orphan row has no effect.

## Behaviour

### Toggle

- `PUT /favorites/:photoId` and `DELETE /favorites/:photoId`. Both are `guardedWrite`, idempotent and return 204.
- The handler checks `photoAccess` (one primary-key join). A photo that the viewer cannot see gives 404.
- A user has at most 2,000 favourites (my call, it bounds every read). `PUT` beyond that gives 409.
- Cost: 1 access read, 1 count (only on insert), 1 row written.

### Reading a photo

- Photo detail and search results get `favorite: boolean`.
- Search sets it with one statement for the page: `SELECT photo_id FROM favorites WHERE user_email = ? AND photo_id IN (...)`.
  No query for each row.

### The virtual album

- Name `@favourites`. The UI shows "Favourites". Ingest rejects an album with this name (400). Before the build, check
  production album names for a collision (my call).
- `GET /albums` adds one Favourites entry to the first page, pinned first, only when the user has 1 favourite or more.
  It has `role: 'owner'`, `virtual: true`, `ownerEmail` null, no `sharedWith`, `photoCount` and the cover.
- `GET /albums?name=@favourites&limit=1` always returns the entry, also with 0 favourites (an empty page, not a 404).
  This way the page stays after the last favourite is removed.
- `GET /albums/summary` and the album page accept the name. Share is hidden when `virtual` is true.
- `GET /search?album=@favourites` joins `favorites` to `photos`, and keeps the `scopeFor` clause. Other filters work as now.
- `GET /albums/contents?name=@favourites` runs the same tile queries over the favourite photo set.
- `GET /albums/carousel?name=@favourites` uses a second query: the user's favourites joined to `photos`, ordered
  by `(date_time, id)`, same cursor and page size. It cannot use `idx_photos_album_order`. The cap of 2,000 bounds the read.
- Cover: `PUT /albums/cover` and `PUT /albums/framing` branch on the name and write `favorite_prefs`. Only a photo that is a
  favourite and visible can be the cover. Each user changes only their own row.
- Pick mode and slideshows work as now. The browser keys picks by album name, so Favourites has its own picks.
- The banner store keys by album name and compares the content hash. A shared browser with two users refetches when the cover differs.

### Frontend

- Heart on the photo detail page and on the grid tile (hover or tap target), with an optimistic update and rollback.
- After a toggle, refresh `['album-contents', '@favourites']`, the albums list and the Favourites search pages.
- The heart is visible to all users who see the photo. Share is hidden for Favourites.
- `dev/mockApi.ts` gets the same routes with invented data.
- The proxy allowlist adds `PUT` and `DELETE` for `favorites/:id`.

## Performance review

| Item | Worker CPU | D1 |
|---|---|---|
| Toggle | None beyond JSON parse of an empty body | 2 reads, 1 write |
| Search favourite flag | None | 1 extra indexed statement for each page of 48 at most |
| Favourites list and contents | SQL builds the lists, a cap of 2,000 rows | Primary-key range on `favorites`, joined to `photos` |
| Carousel page | None (SQL builds the JSON) | Up to 2,000 favourite rows for each page, no sort index. A user with 2,000 favourites reads 4 pages of 500 |
| Other album routes | No change | No change |

Measure after build with `EXPLAIN QUERY PLAN` (`query-plans.test.ts`), then `wrangler tail` and `wrangler d1 insights`.
Not measurable locally: real D1 latency.

## Tests

- Worker: toggle (idempotent, 404, 409 cap, `guardedWrite` list), scope (viewer loses access, other user cannot read), search, contents,
  carousel, cover and framing, ingest rejects the name, query plans.
- Frontend: heart states, hidden Share, Favourites tab visibility, optimistic rollback.
- Docs: update `docs/agents/albums.md`, `access.md`, `database.md`, `frontend.md`, `docs/browsing.md`. Update `AGENTS.md` only if a core rule changes.

## Left to the builder

- Exact `favorite_prefs` framing format, reuse of `framing.ts` helpers.
- Where the grid heart sits so it does not clash with pick mode and the cover control.
- Whether `GET /albums/summary` needs a branch or a shared helper.
