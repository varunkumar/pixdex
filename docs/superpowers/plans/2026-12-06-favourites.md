# Favourites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user marks photos as favourites. All favourites show as one private, virtual album "Favourites" with the album features.

**Architecture:** A new `favorites` table (and `favorite_prefs` for the cover) sits under a reserved album name `@favourites`. Each album route replaces its `album = ?` predicate with a shared helper (`albumPick`) that returns either that predicate or a favourites subquery. The visibility scope (`scopeFor`) always stays in the query, so a favourite never shows a photo the viewer cannot see.

**Tech Stack:** Cloudflare Worker (Hono, D1, `zod/mini`), React 19, Vite, Mantine, React Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-favourites-design.md`. Read also `docs/agents/albums.md`, `access.md`, `database.md`, `frontend.md`.

## Global Constraints

- Worker imports zod as `import * as z from 'zod/mini'`, never from `'zod'`.
- Reserved album name: `@favourites`. UI label: "Favourites".
- Cap: 2,000 favourites for each user (`MAX_FAVORITES`).
- `favorites`: `user_email TEXT`, `photo_id TEXT` (`photos.id` is TEXT), `created_at TEXT`, primary key `(user_email, photo_id)`, `WITHOUT ROWID`.
- `favorite_prefs`: `user_email TEXT` primary key, `cover_photo_id TEXT`, `cover_framing TEXT`.
- Migration is additive: `worker/migrations/0028_favorites.sql`, mirrored in `worker/migrations/index.ts` (`BASE_MIGRATION_STATEMENTS`, like 0027).
- Emails are lowercase and compared exactly. No `lower()`.
- Each new write uses `guardedWrite` and authorizes in its handler. An invisible photo gives 404. Share on Favourites gives 403.
- Never select `p.name` raw. New face queries skip ignored faces (the existing queries already do).
- Hide controls that a user cannot use. Do not disable them.
- No `/ingest/*` route reads or writes favourites. `/ingest/*` stays out of the proxy allowlist.
- Do not change face indexes, `INDEXED BY` or `+ignored_at` in existing queries.
- Text style: ASD-STE100, no em dashes, `docs/style.md` limits. Update docs in the same commit as the change.
- Work in a worktree: `.claude/worktrees/favourites`, branch `worktree-favourites`. The pre-commit hook runs the suites. Do not bypass it.

## Review Focus

1. A viewer loses access to an album: its favourites leave the list, the count, search, contents and carousel. They return if access returns.
2. `PUT` of a photo that is already a favourite at the cap gives 204, not 409.
3. A user with 0 favourites opens `/albums/@favourites`: the summary, contents and carousel give an empty album, not 404.
4. A photo's `favorite` flag shows only the caller's own choice. User B never sees that user A favourited it.
5. A photo whose row was removed leaves an orphan favourite. No route counts it or fails.
6. The name `@favourites` survives URL encoding in the album page, search and carousel calls.
7. The cover default is the newest visible favourite. A cover that is no longer visible falls back to the default.

---

### Task 1: Migration, constants and ingest guard

**Files:**
- Create: `worker/migrations/0028_favorites.sql`, `worker/src/db/favorites.ts`
- Modify: `worker/migrations/index.ts` (mirror), `worker/src/routes/ingest-photo.ts`
- Test: `worker/test/favorites-schema.test.ts`, `worker/test/ingest-photo.test.ts`

**Interfaces:**
- Produces in `worker/src/db/favorites.ts`: `export const FAVOURITES_ALBUM = '@favourites'`, `export const MAX_FAVORITES = 2000`, `export const isFavouritesAlbum = (name: string | null | undefined): boolean`.

- [ ] **Step 1: Write failing tests.** `favorites-schema.test.ts`: after the test migrations, `favorites` and `favorite_prefs` exist with the columns above, and inserting the same `(user_email, photo_id)` twice with `INSERT OR IGNORE` leaves 1 row. In `ingest-photo.test.ts` add `it('rejects the reserved album name @favourites with 400')` (body with `album: '@favourites'`).
- [ ] **Step 2: Run** `cd worker && npx vitest run test/favorites-schema.test.ts test/ingest-photo.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write the SQL file and mirror it in `index.ts`** (comment `// Mirrors 0028_favorites.sql.`). Add `favorites.ts`. In `ingest-photo.ts`, return `c.json({ error: 'album name is reserved' }, 400)` before any D1 call when `isFavouritesAlbum(p.album)`.
- [ ] **Step 4: Run the same command.** Expected: PASS. Then `npm run typecheck`.
- [ ] **Step 5: Commit** `feat: add favourites tables and reserve the album name`.

### Task 2: Toggle routes and proxy allowlist

**Files:**
- Create: `worker/src/routes/favorites.ts`
- Modify: `worker/src/index.ts`, `functions/api/[[path]].ts`, `functions/api/proxy.test.ts`
- Test: `worker/test/favorites.test.ts`, `worker/test/sharing-writes.test.ts` (existing guard test must pass)

**Interfaces:**
- Consumes: `photoAccess(user, 'p')`, `userOf`, `FAVOURITES_ALBUM`, `MAX_FAVORITES`.
- Produces: `putFavoriteRoute`, `deleteFavoriteRoute` (`Context<{ Bindings: Env }>`). Routes `PUT /favorites/:photoId` and `DELETE /favorites/:photoId`, both 204, registered with `guardedWrite`, behind `requireReadToken` (`app.use('/favorites/*', requireReadToken)`).

- [ ] **Step 1: Write failing tests** in `favorites.test.ts` (seed with the helpers pattern of `framing.test.ts`): owner PUT gives 204 and 1 row; viewer of a shared album PUT gives 204 (own row); stranger PUT gives 404 and no row; PUT twice gives 204 and 1 row; DELETE of a non-favourite gives 204; DELETE removes the row; PUT for the 2,001st photo gives 409; PUT of an existing favourite when the user has 2,000 gives 204; unknown photo id gives 404.
- [ ] **Step 2: Run** `npx vitest run test/favorites.test.ts`. Expected: FAIL (404 route).
- [ ] **Step 3: Implement the routes.** PUT: one `photoAccess` read; if 404 stop; `INSERT OR IGNORE` with `created_at = new Date().toISOString()`; the cap is part of the same statement: `INSERT ... SELECT ... WHERE (SELECT COUNT(*) FROM favorites WHERE user_email = ?) < ?  OR EXISTS(existing row)`. When `meta.changes` is 0 and the row does not exist, return 409. Do not add a loop. DELETE: access is not needed (it deletes only the caller's row): `DELETE FROM favorites WHERE user_email = ? AND photo_id = ?`.
- [ ] **Step 4: Add the two routes to the proxy PUT and DELETE allowlists** in `functions/api/[[path]].ts` (pattern `favorites/:id`, one path segment). Add a `proxy.test.ts` case: PUT `favorites/abc` is forwarded with the email, `favorites/a/b` is refused.
- [ ] **Step 5: Run** `npx vitest run test/favorites.test.ts test/sharing-writes.test.ts` in `worker/`, and `npm test -- functions` at the root. Expected: PASS.
- [ ] **Step 6: Commit** `feat: add favourite toggle routes`.

### Task 3: The `favorite` flag on photo detail and search results

**Files:**
- Modify: `worker/src/db/photos.ts` (`serializePhoto`, `SerializedPhoto` type), `worker/src/routes/photos.ts` (`getPhotoRoute`), `worker/src/routes/search.ts`, `src/types/api.ts`
- Test: `worker/test/favorites.test.ts` (add), `worker/test/photos.test.ts`, `worker/test/search.test.ts`

**Interfaces:**
- Produces: `serializePhoto(row: PhotoRow, canEdit: boolean, favorite = false)` adds `favorite: boolean`. In `src/types/api.ts`, `SerializedPhoto` gets `favorite: boolean`.
- Produces in `db/favorites.ts`: `favoriteIdsSql: string` = `SELECT photo_id FROM favorites WHERE user_email = ? AND photo_id IN (SELECT value FROM json_each(?))`, and `async function favoriteSet(db: D1Database, email: string, ids: string[]): Promise<Set<string>>` (one statement, no call for an empty list).

- [ ] **Step 1: Write failing tests.** Detail: `favorite` is true for the caller who favourited and false for another user who sees the same photo (Review Focus 4). Search: a page of 3 photos with 1 favourite gives `[false, true, false]`; an empty page makes no extra statement (check by a spy on `env.DB.prepare` or by a pure unit test of `favoriteSet([])`).
- [ ] **Step 2: Run** `npx vitest run test/favorites.test.ts test/photos.test.ts test/search.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Detail: add one more primary-key probe (`EXISTS(SELECT 1 FROM favorites WHERE user_email = ? AND photo_id = ?)`) in the same statement as `photoAccess` if it fits, else one statement. Search: after the rows, call `favoriteSet` once with the page ids, then map. Keep the mapping free of per-row queries.
- [ ] **Step 4: Run the suites and `npm run typecheck`.** Expected: PASS. Also run `npm run typecheck` at the root (type change).
- [ ] **Step 5: Commit** `feat: report the favourite flag on photos`.

### Task 4: `albumPick` helper and favourites in search

**Files:**
- Modify: `worker/src/db/favorites.ts`, `worker/src/routes/search.ts`
- Test: `worker/test/favorites-reads.test.ts`, `worker/test/query-plans.test.ts`

**Interfaces:**
- Produces in `db/favorites.ts`: `albumPick(user: User, name: string, col: string): { sql: string; params: unknown[] }`. For a normal name: `{ sql: \`${col} = ?\`, params: [name] }`. For `@favourites`: `{ sql: \`${col === 'ph.album' ? 'ph.id' : 'photos.id'} IN (SELECT photo_id FROM favorites WHERE user_email = ?)\`, params: [user.email] }`. Prefer one explicit second argument `idCol` over the ternary: `albumPick(user, name, albumCol, idCol)`.
- Tasks 5 and 6 consume this signature.

- [ ] **Step 1: Write failing tests** in `favorites-reads.test.ts`: `GET /search?album=@favourites` returns only the caller's favourites, with `total` equal to the count; combined with `people=`, `species=` and `q=` it still filters; a favourite in an album that the caller cannot see is absent (Review Focus 1); user B gets none of A's favourites. In `query-plans.test.ts` add: the favourites search plan has no `SCAN photos` (it searches `favorites` by its primary key and photos by key).
- [ ] **Step 2: Run** `npx vitest run test/favorites-reads.test.ts test/query-plans.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `albumPick`, and use it in `search.ts` at the `if (album)` block (keep `access.sql`). The `unfiltered` shortcut already counts `album` as a filter.
- [ ] **Step 4: Run the suites.** Expected: PASS. If the plan scans `photos`, rewrite the subquery as a join (`JOIN favorites fv ON fv.photo_id = photos.id AND fv.user_email = ?`) and keep the test.
- [ ] **Step 5: Commit** `feat: serve the favourites album in search`.

### Task 5: Contents and carousel for Favourites

**Files:**
- Modify: `worker/src/routes/album-contents.ts`, `worker/src/routes/carousel.ts`
- Test: `worker/test/favorites-reads.test.ts` (add), `worker/test/album-contents.test.ts`, `worker/test/carousel.test.ts`, `worker/test/query-plans.test.ts`

**Interfaces:**
- Consumes: `albumPick`, `isFavouritesAlbum`.
- Produces: `PEOPLE_COUNTS_SQL`, `KNOWN_COUNTS_ALBUM_SQL`, `SPECIES_SQL`, `coversSql` take the album predicate (`pickSql`) as an argument in place of the literal `ph.album = ?`. Binds follow the position of the old album bind. Normal albums must give the same SQL text and binds as now (existing tests prove it).
- Produces: `carouselFavouritesSql(part: Part, scopeSql: string): string`. Same output columns and `Part` ordering as `carouselSql`, from `favorites fv JOIN photos ph ON ph.id = fv.photo_id WHERE fv.user_email = ? AND ph.content_hash > ''`. No `INDEXED BY`.

- [ ] **Step 1: Write failing tests.** Contents: people, known and species tiles are those of the favourite photos only; `photoCount` counts distinct favourite photos; a person's name follows `PERSON_NAME_SQL` rules; ignored faces do not count; a user with 0 favourites gets three empty lists with status 200 (Review Focus 3). Carousel: order is dated oldest first, then NULL, then empty (same as albums); `total` is the visible favourite count; pages of 500 chain by `next` (seed 3 photos and pass a small page size through the exported `CAROUSEL_PAGE` as the existing test does); a hidden album's favourite is absent. Plans: no `SCAN photos` or `SCAN faces` for the contents statements with `@favourites`.
- [ ] **Step 2: Run** `npx vitest run test/favorites-reads.test.ts test/album-contents.test.ts test/carousel.test.ts test/query-plans.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Contents: the first statement (visibility check) becomes `SELECT 1 AS ok` for Favourites (always passes). Carousel: for Favourites, `total` is `SELECT COUNT(*) FROM favorites fv JOIN photos ph ON ph.id = fv.photo_id WHERE fv.user_email = ? AND ph.content_hash > ''` plus `scopeFor(user, 'ph.album')`; the part loop uses `carouselFavouritesSql`. The cap bounds each page read.
- [ ] **Step 4: Run the suites and `npm run typecheck`.** Expected: PASS, and all old contents and carousel tests still pass.
- [ ] **Step 5: Commit** `feat: serve favourites contents and carousel`.

### Task 6: Album list entry, cover, framing and share guard

**Files:**
- Modify: `worker/src/routes/photos.ts` (`getAlbumsRoute`, `putAlbumCoverRoute`), `worker/src/routes/framing.ts`, `worker/src/routes/shares.ts`, `worker/src/db/favorites.ts`
- Test: `worker/test/favorites-albums.test.ts`, `worker/test/framing.test.ts`, `worker/test/sharing-writes.test.ts`

**Interfaces:**
- Produces in `db/favorites.ts`: `async function favouritesEntry(db: D1Database, user: User): Promise<AlbumEntry>` where the entry has the album list shape (`name`, `photoCount`, `coverPhotoId`, `coverThumbnailUrl`, `latestDate`, `coverFraming`, `role: 'owner'`, `virtual: true`, no `sharedWith`, no `ownerEmail`). The count and the cover come from one statement over visible favourites (join `photos`, `scopeFor`). The cover is `favorite_prefs.cover_photo_id` when it is still a visible favourite, else the newest by `created_at DESC, photo_id`.
- `getAlbumsRoute`: with `name=@favourites` it returns only that entry (always, also with 0). On a first page (`offset` 0, no `name`) it prepends the entry when `photoCount` is 1 or more. `total` does not change. The bare names list (`names=1`) does not include it.
- `putAlbumCoverRoute`, `putAlbumFramingRoute`: for `@favourites`, the photo must be a visible favourite. They write `favorite_prefs` with an upsert (cover change clears `cover_framing`). Framing keeps the `{hash,x,y,zoom}` JSON and 409 on a hash mismatch. Other albums unchanged.
- `putAlbumSharesRoute`: `@favourites` gives 403 before any D1 call.

- [ ] **Step 1: Write failing tests:** list on page 1 shows Favourites first with the right count, only for a user with favourites; page 2 and `names=1` do not; `?name=@favourites&limit=1` with 0 favourites returns the entry with `photoCount: 0` and `coverThumbnailUrl: null`; the default cover is the newest favourite; cover set to a non-favourite gives 400; cover set to a hidden photo gives 400; after access loss the cover falls back (Review Focus 7); framing saves and 409s on a stale hash; user B's prefs are not changed by user A; `PUT /albums/shares` for `@favourites` gives 403.
- [ ] **Step 2: Run** `npx vitest run test/favorites-albums.test.ts test/framing.test.ts test/sharing-writes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement as in Interfaces.** Cost to state in the code comment: the list adds 1 statement (indexed range over at most 2,000 rows) on page 1 only.
- [ ] **Step 4: Run the suites and `npm run typecheck`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the Favourites album entry, cover and framing`.

### Task 7: Frontend client, types and mock API

**Files:**
- Modify: `src/services/api/WorkerApiClient.ts`, `src/types/api.ts`, `dev/mockApi.ts`
- Create: `src/services/favorites.ts`
- Test: `src/services/api/__tests__/WorkerApiClient.test.ts` (or the nearest existing client test), `src/services/__tests__/favorites.test.ts`

**Interfaces:**
- Produces: `export const FAVOURITES_ALBUM = '@favourites'` and `export const FAVOURITES_LABEL = 'Favourites'` in `src/services/favorites.ts`; `workerApiClient.setFavorite(photoId: string, on: boolean): Promise<void>` (PUT or DELETE `/api/favorites/:id`, `encodeURIComponent`). The album summary type gets `virtual?: boolean`.
- Produces in `favorites.ts`: `useToggleFavorite(): UseMutationResult` with an optimistic update. It sets `favorite` in cached photo and search queries, rolls back on error, and on settle invalidates `['album-contents', FAVOURITES_ALBUM]`, `['album-summary', FAVOURITES_ALBUM]` and the albums list keys.

- [ ] **Step 1: Write failing tests:** the client sends the right method and encoded path; the hook flips `favorite` at once, rolls back on a 500, and invalidates the three keys on success.
- [ ] **Step 2: Run** `npx vitest run src/services` at the root. Expected: FAIL.
- [ ] **Step 3: Implement.** The mock API supports the same routes, with one favourite list in memory, the Favourites entry in `/albums`, and `album=@favourites` in `/search`.
- [ ] **Step 4: Run** `npm test -- src/services && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the favourites client and mock`.

### Task 8: Heart control, Favourites page and hidden Share

**Files:**
- Create: `src/components/FavoriteButton.tsx`
- Modify: `src/components/PhotoDetail.tsx`, `src/components/PhotoTile.tsx`, `src/components/AlbumPhotos.tsx`, `src/components/AlbumHero.tsx`, `src/components/Albums.tsx`, `src/components/AlbumCard.tsx` (only if the label needs it)
- Test: `src/components/__tests__/FavoriteButton.test.tsx`, `AlbumPhotos.test.tsx`, `Albums.test.tsx` (nearest existing), `AlbumHero.test.tsx`

**Interfaces:**
- Consumes: `useToggleFavorite`, `FAVOURITES_ALBUM`, `FAVOURITES_LABEL`, the summary `virtual` flag.
- Produces: `<FavoriteButton photo={SerializedPhoto} size?: 'sm' | 'md' />` (an icon button with an accessible label "Add to Favourites" or "Remove from Favourites", filled when `photo.favorite`).

- [ ] **Step 1: Write failing tests:** the button shows on detail and on a tile, toggles, and has the two labels; the Favourites album page shows the label "Favourites" (not `@favourites`), hides Share and shows Reposition and cover controls; a normal shared album still shows Share to its owner; the album list shows the Favourites card first; an empty Favourites page shows "No favourites yet"; in pick mode the heart does not pick the tile (click is stopped).
- [ ] **Step 2: Run** `npx vitest run src/components` at the root. Expected: FAIL.
- [ ] **Step 3: Implement.** Draw the tile heart in the `actions` slot (top right, outside the link), visible on hover and always on touch. Use the summary `virtual` flag to hide Share. Page titles and `BackLink` text use the label. Keep page numbers and filters in the URL, as the album page does now. Use `encodeURIComponent` for the album name in links.
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS. Then run `PIXDEX_MOCK=1 npm run dev` and check in the browser (one reused tab, close it after): heart on detail and tile, Favourites card, tabs, Play all, pick mode, no Share.
- [ ] **Step 5: Commit** `feat: add the favourite heart and Favourites page`.

### Task 9: Docs, graph, performance report, pull request

**Files:**
- Modify: `docs/agents/albums.md`, `docs/agents/access.md` (rules, route table, proxy allowlist), `docs/agents/database.md`, `docs/agents/frontend.md`, `docs/browsing.md`, `docs/architecture.md` only if a table list there needs the new tables
- Check: `AGENTS.md` (no change unless a core rule changed), `scripts/check-docs.mjs` limits

- [ ] **Step 1: Update the docs** per `docs/style.md`: one home for each fact; routes and rules in the agent notes; user steps in `docs/browsing.md`. Include the measured costs from the plan tests (rows from `EXPLAIN QUERY PLAN`) and say what is not measured (real D1 latency), with the `wrangler tail` and `wrangler d1 insights` commands.
- [ ] **Step 2: Run all suites:** `npm test && npm run lint && npm run build`, `cd worker && npm test && npm run typecheck`, `cd agent && npm test && npm run typecheck` (the agent must still pass: no change expected). Expected: all PASS.
- [ ] **Step 3: Run** `graphify update .`.
- [ ] **Step 4: Commit** `docs: describe favourites`. Push the branch and open a pull request (do not merge, do not push to `main`). The description states: the new migration `0028` applies on merge and is additive; the performance review table from the spec with the measured numbers; what could not be measured.
