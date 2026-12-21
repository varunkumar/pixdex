# Species cover framing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A viewer drags and zooms their own cover photo of a species. The editor uses the original photo.

**Architecture:** A nullable `species_covers.framing` column holds `{ x, y, zoom }` for the row's photo. A new `PUT` route upserts it. The read routes return it in `cover.framing`. The client reuses `FramingSurface`, `FramingToolbar`, `frameStyle` and `loadHero`.

**Tech Stack:** Hono Worker with D1, `zod/mini`, React 19, Mantine, TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-species-cover-framing-design.md`

## Global Constraints

- Migration `worker/migrations/0034_species_cover_framing.sql`, additive. Mirror it in `worker/migrations/index.ts`. Do not edit `0033`.
- In `worker/`, import zod as `import * as z from 'zod/mini'`.
- Any viewer may save framing for their own cover. The write uses `guardedWrite`.
- Framing is `{ x, y, zoom }`: x and y 0 to 100, zoom 1 to 3 (`MAX_ZOOM` in `worker/src/db/framing.ts`). The centre at 1x is stored as NULL.
- IndexedDB key for the original: `species:<scientific>`. Square frame only.
- Text and docs: ASD-STE100, no em dashes. Update docs in the same commit as the change.
- Performance: no extra rows read on `GET /species` or `GET /species/:name`. A save reads 1 row and writes 1 row.

## Review Focus

- Viewer with the default cover (no row) saves framing: the row is created and the cover is pinned. Test in Task 1.
- Cover changed to another photo: the old framing is gone. Test in Task 1.
- Photo not visible to the viewer, or without this species: 404, no write. Test in Task 1.
- Out-of-range zoom or x: 400. Test in Task 1.
- Original unavailable (offline, HEIC): the editor still works on the thumbnail. Test in Task 3.

---

### Task 1: Worker storage, route and reads

**Files:**
- Create: `worker/migrations/0034_species_cover_framing.sql`
- Modify: `worker/migrations/index.ts` (append after the `0033` mirror, before `'DROP INDEX IF EXISTS idx_wildlife;'` is fine: append to the end of the array), `worker/src/routes/species.ts` (`viewerCovers`, `getSpeciesRoute`, `listSpeciesRoute`, `putSpeciesCoverRoute`, new `putSpeciesCoverFramingRoute`), `worker/src/index.ts` (one `guardedWrite` line)
- Test: `worker/test/species-cover-framing.test.ts` (copy the seeding helpers of `worker/test/species-list.test.ts`)

**Interfaces:**
- Produces: `PUT /species/:name/cover/framing` body `{ photoId: string, x: number, y: number, zoom: number }`, response `{ scientific, photoId, framing: { x, y, zoom } | null }`.
- Produces: `cover` in `GET /species` items and `GET /species/:name` is now `{ photoId: string; thumbnailUrl: string; framing: { x: number; y: number; zoom: number } | null }`. A default cover has `framing: null`.

- [ ] **Step 1: Write the failing tests** in `species-cover-framing.test.ts`. Seed as in `species-list.test.ts` (Kanha tigers `t1`, `t2`, hidden album with `h2`). Tests:
  - `saves framing and returns it in the list and detail`: the owner PUTs `{photoId:'t1', x:20, y:70, zoom:1.5}`. `GET /species/Panthera%20tigris` has `cover.photoId === 't1'` and `cover.framing` equal to `{x:20,y:70,zoom:1.5}`. `GET /species` item has the same.
  - `creates the row for a viewer with the default cover`: before the PUT, `SELECT COUNT(*) FROM species_covers` is 0. After it, it is 1.
  - `stores the centre at 1x as NULL`: PUT `{x:50,y:50,zoom:1}`, then `cover.framing` is null and the column is NULL.
  - `a new cover clears the framing`: save framing on `t1`, call the existing cover PUT with `t2`, then `framing` is null.
  - `the same cover keeps the framing`: save on `t1`, call the cover PUT with `t1`, then `framing` is unchanged.
  - `is per viewer`: the viewer (`viewer@example.com`) sees `framing: null` after the owner saves.
  - `404 for a hidden photo`: the viewer PUTs `photoId:'h2'`: 404 and 0 rows in `species_covers`.
  - `404 for a photo without the species`: PUT `photoId:'o1'` for `Panthera tigris`: 404.
  - `400 for bad numbers`: `zoom: 3.5`, `zoom: 0.9`, `x: 101`, `y: -1`, and a missing `photoId` each give 400.
- [ ] **Step 2: Run** `cd worker && npx vitest run test/species-cover-framing.test.ts`. Expected: FAIL (404 route, no column).
- [ ] **Step 3: Add the migration** `ALTER TABLE species_covers ADD COLUMN framing TEXT;` with a header comment like `0033`. Mirror it as one string in `worker/migrations/index.ts`.
- [ ] **Step 4: Implement the reads.** `viewerCovers` selects `sc.framing` and returns `{ photoId, thumbnailUrl, framing }`, with `parseSpeciesFraming(raw: string | null): Framing | null` (reuse the range checks of `inRange` in `worker/src/db/framing.ts`: export a small `parseFramingJson(raw)` there, and make `parseFraming` call it, so no check is written twice). The default cover in `buildList` and `getSpeciesRoute` stays without framing: add `framing: null` where `cover` is built. Do not change the cached list shape in a way that breaks `LIST_VERSION`: bump `LIST_VERSION` to 2 because the cached `Summary.cover` gains `framing: null`.
- [ ] **Step 5: Implement `putSpeciesCoverFramingRoute(c: Ctx)`** in `species.ts`. Validate with a `zod/mini` body (`photoId` 1 to 128 characters, x and y 0 to 100, zoom 1 to `MAX_ZOOM`). Run the same visibility check as `putSpeciesCoverRoute` (extract it as a local `canCover(c, name, photoId)` helper used by both). Upsert: `INSERT INTO species_covers (user_email, scientific, photo_id, framing) VALUES (?,?,?,?) ON CONFLICT(user_email, scientific) DO UPDATE SET photo_id = excluded.photo_id, framing = excluded.framing`. Store NULL for the centre at 1x. Add a doc comment with the D1 cost (1 read, 1 write).
- [ ] **Step 6: Change `putSpeciesCoverRoute`'s upsert** to `ON CONFLICT ... DO UPDATE SET framing = CASE WHEN photo_id = excluded.photo_id THEN framing ELSE NULL END, photo_id = excluded.photo_id`. SQLite reads the old column values for the whole `SET`, so the order is safe, but the test `a new cover clears the framing` must prove it.
- [ ] **Step 7: Register** `guardedWrite('PUT', '/species/:name/cover/framing', putSpeciesCoverFramingRoute);` in `worker/src/index.ts` next to the cover line.
- [ ] **Step 8: Run** `cd worker && npm test && npm run typecheck`. Expected: all pass. Add the EXPLAIN check: the `viewerCovers` plan test in `worker/test/query-plans.test.ts`, if it covers species covers, still shows no scan.
- [ ] **Step 9: Commit** `feat: store species cover framing` (Worker files, migration, test).

### Task 2: Proxy, client API, types and mock

**Files:**
- Modify: `functions/api/[[path]].ts:195` (add `/^species\/[^/]+\/cover\/framing$/` to `PUT`), `src/types/api.ts` (`SpeciesSummary.cover` gains `framing?: Framing | null`; import `Framing` from `../services/framing`), `src/services/api/WorkerApiClient.ts` (new method), `dev/mockApi.ts` (the `/species/:name/cover` handler near line 845, and the cover fields it returns)
- Test: the proxy test next to `functions/api/` (add a case: allowed `PUT species/Panthera%20tigris/cover/framing`, still refused `GET` of it), `src/services/api/__tests__/WorkerApiClient.species.test.ts`

**Interfaces:**
- Consumes: Task 1 route and the `cover.framing` field.
- Produces: `workerApiClient.setSpeciesCoverFraming(scientific: string, photoId: string, framing: Framing): Promise<void>`.

- [ ] **Step 1: Write failing tests.** Client: `setSpeciesCoverFraming PUTs the photo id and the framing` (path `/species/Panthera%20tigris/cover/framing`, body `{photoId:'p1',x:20,y:70,zoom:1.5}`), following the `setSpeciesCover` test. Proxy: the new path is allowed for `PUT` only.
- [ ] **Step 2: Run** `npm test -- WorkerApiClient.species` and the proxy test. Expected: FAIL.
- [ ] **Step 3: Implement** the allowlist entry, the type and the method (`sendJson('PUT', ..., { photoId, ...framing })`).
- [ ] **Step 4: Mock API.** The mock keeps a per-species cover framing in memory, sets it on the new route, returns it in `cover.framing`, and clears it when the cover photo changes.
- [ ] **Step 5: Run** `npm test && npm run lint`. Expected: pass.
- [ ] **Step 6: Commit** `feat: client and proxy for species cover framing`.

### Task 3: Cover display and the editor

**Files:**
- Create: `src/components/species/SpeciesCover.tsx`, `src/components/species/SpeciesCoverEditor.tsx`
- Modify: `src/components/species/SpeciesCard.tsx`, `src/components/species/SpeciesPage.tsx` (header image and a "Reposition" button), `src/index.css` (`.pdx-species-cover*` rules, next to `.pdx-hero`)
- Test: `src/components/species/__tests__/SpeciesCover.test.tsx`, `SpeciesCoverEditor.test.tsx`, and one case in `SpeciesPage.test.tsx`

**Interfaces:**
- Produces: `SpeciesCover({ cover: SpeciesSummary['cover']; size: number; eager?: boolean })`: a square box (`size` px, rounded, `overflow: hidden`) with the thumbnail (`object-fit: cover`) and `frameStyle(cover.framing ?? DEFAULT_FRAMING)`.
- Produces: `SpeciesCoverEditor({ scientific: string; cover: SpeciesSummary['cover']; label: string; onDone: () => void })`.
- Consumes: `FramingSurface`, `FramingToolbar` (`src/components/HeroFraming.tsx`), `loadHero`, `heroHash` (`src/services/heroImage.ts`), `setSpeciesCoverFraming`.

- [ ] **Step 1: Write failing tests.**
  - `SpeciesCover`: with `framing {x:20,y:70,zoom:2}` the `img` has `object-position: 20% 70%` and `transform: scale(2)`. Without framing it uses the centre at 1x.
  - `SpeciesCoverEditor`: with `loadHero` mocked to a Blob, it shows the original image and the toolbar. "Save" calls `setSpeciesCoverFraming('Panthera tigris', 'p1', {x, y, zoom})` and then `onDone`. "Cancel" calls `onDone` and does not save. A failed save keeps the editor open and shows the error. The call is made with the key `species:Panthera tigris`.
  - `SpeciesCoverEditor` with `loadHero` resolving to null: the thumbnail shows, the toolbar shows, and Save works (Review Focus, original unavailable).
  - `SpeciesPage`: a "Reposition" button shows, and opens the editor. The query `['species']` is invalidated after a save.
- [ ] **Step 2: Run** `npm test -- species`. Expected: FAIL.
- [ ] **Step 3: Implement `SpeciesCover`** and use it in `SpeciesCard` (size 112) and the page header (size 72). Remove the `Image` imports that become unused.
- [ ] **Step 4: Implement `SpeciesCoverEditor`.** Show a square box (320 px, 100% wide on phones, max 320) with the original image (object URL, same lifetime rule as `showImage` in `AlbumHero.tsx`) or the thumbnail as the fallback. Put `FramingSurface` over it with `natural` from the image `onLoad`. Put `FramingToolbar` under it. The draft starts from `cover.framing ?? DEFAULT_FRAMING`. Save with a `useMutation`. On success: invalidate `['species']` and call `onDone`. Add a `useQuery` for `loadHero('species:' + scientific, hash, cover.photoId)` with the options of `AlbumHero` (`staleTime: Infinity`, `gcTime: 0`, `retry: false`).
- [ ] **Step 5: Wire the page.** `SpeciesPage` shows a "Reposition" `Button` (size xs, variant light) in the header group when not selecting. It replaces the 72 px cover with the editor while it is open. Hide it during `selecting` and `removing`. Both views show to every viewer (no `canEdit` check).
- [ ] **Step 6: CSS.** Add the square box rules. Reuse `.pdx-hero-surface`.
- [ ] **Step 7: Run** `npm test && npm run lint && npm run build`. Expected: pass. Then run `PIXDEX_MOCK=1 npm run dev` and check in the browser: drag, zoom, save, reload, and the list card.
- [ ] **Step 8: Commit** `feat: reposition the species cover`.

### Task 4: Docs, version and pull request

**Files:**
- Modify: `docs/agents/species.md` (Parts, Rules, routes table, Costs), `docs/agents/albums.md` (Framing: one line that `FramingSurface` and `FramingToolbar` also serve the species cover), `docs/browsing.md` (a line in the species section, if it has one), `docs/architecture.md` only if it lists tables or routes by name

- [ ] **Step 1: Update the docs.** Follow `docs/style.md`: write the current behaviour, one home for each fact. Add the route, the `framing` column, the pin rule, the `species:<name>` key and the costs.
- [ ] **Step 2: Run** `node scripts/check-docs.mjs`, the three suites (`npm test`, `cd worker && npm test && npm run typecheck`) and `npm run lint`.
- [ ] **Step 3: Run** `graphify update .`. The version is already bumped (minor, 1.7.0) in the first commit.
- [ ] **Step 4: Commit** `docs: species cover framing`. Push the branch and open a PR with a short STE description and the cost summary. Do not merge.
