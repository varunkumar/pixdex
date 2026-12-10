# Search by colors: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store at most 3 named dominant colors for each photo, and search and click by them.

**Architecture:** One pure TypeScript module (`shared/colors.ts`) computes the palette from RGB pixels. The agent
computes it from the thumbnail at index time and in a backfill. The Worker keeps it in `photo_colors` and filters
search with the `(color, share)` index. The frontend shows clickable swatches, a Colors row and color suggestions.

**Tech Stack:** TypeScript, sharp (agent), Hono and D1 (Worker), React 19 and Mantine (frontend), Swift (iPhone).

**Spec:** `docs/superpowers/specs/2026-12-10-color-search-design.md`

## Global Constraints

- 13 names, in this order: Red, Orange, Yellow, Green, Teal, Blue, Purple, Pink, Brown, Beige, White, Grey, Black.
  The stored and URL value is the lowercase name.
- At most 3 colors for each photo, each with share >= 10 (whole percent). At most 3 colors in one search.
- `PALETTE_VERSION = 1`. Sample 64 x 64, `fit: 'fill'`, from the thumbnail.
- In `worker/`, import zod from `'zod/mini'`.
- `/ingest/*` stays out of the Pages proxy allowlist. A phone token cannot call the new color routes.
- Only ingest routes write `photo_colors` and `palette_version`.
- Hide controls that a user cannot use. One pick makes one URL update.
- Docs in ASD-STE100, no em dashes.

## Review Focus

1. A `colors=` value with unknown names, repeats, upper case or more than 3 names: unknown dropped, repeats merged,
   case ignored, first 3 kept. Test in Task 2.
2. A viewer who searches a color sees only photos of albums they can see. Test in Task 2.
3. A re-index of a photo without `palette` keeps its stored colors; with `palette` replaces them (no stale rows).
   Test in Task 3.
4. An all-grey or tiny image (no name at 10%) still gets `palette_version`, so the backfill does not loop on it.
   Test in Task 1 (empty result) and Task 4 (empty list stamps the version).
5. A photo detail for a photo without stored colors still shows swatches (browser fallback). Test in Task 6.

---

### Task 1: Shared palette module and golden fixture

**Files:**
- Create: `shared/colors.ts`, `shared/colors.golden.json`, `shared/colors.test.ts`
- Modify: `.githooks/pre-commit` (a `shared/` change runs the worker and agent suites too)

**Interfaces:**
- Produces: `COLOR_NAMES: readonly ColorName[]` (the 13 names), `type ColorName`, `PALETTE_VERSION = 1`,
  `PALETTE_SAMPLE = 64`, `interface PaletteColor { name: ColorName; hex: string; share: number }` (share is a whole
  percent), `paletteFromRgb(rgb: ArrayLike<number>, width: number, height: number, channels = 3): PaletteColor[]`,
  `colorSlug(name: ColorName): string` (lowercase), `colorFromSlug(slug: string): ColorName | null`.

- [ ] Write tests: each golden case gives its expected list exactly. Cases: solid red, solid white, solid
  `#808080` (Grey), a sand-and-red split, a 1 x 1 image, an all-neutral image whose only names are below 10%
  (empty list is acceptable only when no name reaches 10%). Also `colorFromSlug('RED') === 'Red'` and
  `colorFromSlug('mauve') === null`, and `channels = 4` (RGBA) gives the same as RGB.
- [ ] Run `npx vitest run shared` and see the failure.
- [ ] Implement the method of the spec (OKLCH naming, chroma and center weight, share >= 10, top 3, ties by list
  order, hex as `#RRGGBB` upper case of the rounded weighted mean, share rounded). For a 1-pixel axis, the center
  distance uses 0.5 for that axis.
- [ ] Generate the golden expectations from the module once, check them by eye, and commit.

### Task 2: Migration and search filter

**Files:**
- Create: `worker/migrations/0029_photo_colors.sql`, `worker/src/db/colors.ts`, `worker/test/search-colors.test.ts`
- Modify: `worker/src/routes/search.ts`, `worker/test/query-plans.test.ts`

**Interfaces:**
- Produces: `parseColors(raw: string | undefined): string[]` (slugs, max 3), `paletteSchema` (zod mini:
  `{ version: int >= 1, colors: array max 3 of { name: enum of slugs, hex: /^#[0-9A-F]{6}$/i, share: int 1-100 } }`),
  `replacePaletteStatements(db: D1Database, photoId: string, palette: Palette): D1PreparedStatement[]`,
  `PALETTE_FOR_PHOTO_SQL`.
- Search: with colors and no FTS match, `from` starts at `photo_colors pc0 JOIN photos ON photos.id = pc0.photo_id
  WHERE pc0.color = ?`; the other colors add `AND photos.id IN (SELECT photo_id FROM photo_colors WHERE color = ?)`.
  With a match, all colors use the IN form. Sort `relevance` (no sort) with colors and no match orders by
  `pc0.share DESC, photos.id`.

- [ ] Tests: `colors=red` returns only red photos, most red first; `colors=red,blue` is AND; `colors=RED,red,mauve`
  equals `colors=red`; a fourth color is ignored; a viewer does not see a red photo in an album that is not shared
  with them; `colors=red&q=beach` combines text and color; `unfiltered` is false with colors.
- [ ] Query plan test: the no-text form searches `idx_photo_colors_color_share` and has no `USE TEMP B-TREE FOR
  ORDER BY`; the IN form searches the same index.
- [ ] Implement, run `cd worker && npm test && npm run typecheck`.

### Task 3: Photo read and photo ingest carry the palette

**Files:**
- Modify: `worker/src/routes/photos.ts`, `worker/src/routes/ingest-photo.ts`, `worker/src/db/photos.ts`
- Test: `worker/test/photo-palette.test.ts`

**Interfaces:**
- `ingestPhotoSchema` gets `palette: z.optional(paletteSchema)`.
- `GET /photos/:id` adds `palette: { name: string; hex: string; share: number }[] | null` (null when
  `palette_version` is NULL). PATCH keeps the shape (palette null is fine: the client keeps its cached value).

- [ ] Tests: ingest with a palette stores the rows and the version; a second ingest with another palette replaces
  them; a second ingest without a palette keeps them; GET returns them biggest first; GET of a pending photo gives
  `palette: null`.
- [ ] Implement (the palette writes go in a batch after the photo upsert; the race-undo delete also deletes the rows).

### Task 4: Ingest color routes and the ingest thumbnail read

**Files:**
- Create: `worker/src/routes/ingest-colors.ts`, `worker/test/ingest-colors.test.ts`
- Modify: `worker/src/index.ts`, `worker/src/routes/ingest-thumbnail.ts`, `worker/src/auth.ts` (phone allowlist, if
  it is an allowlist)

**Interfaces:**
- `POST /ingest/colors` body `{ version, photos: [{ contentHash, colors }] }` (1-100) gives `{ updated, unknown }`.
- `POST /ingest/colors/pending` body `{ version, cursor?, limit (1-100), album? }` gives
  `{ items: [{ contentHash, album, filename }], nextCursor }`.
- `POST /ingest/colors/summary` body `{ version }` gives `{ albums: [{ album, total, pending }] }`.
- `GET /ingest/thumbnail/:contentHash` gives the JPEG or 404.

- [ ] Tests: set, replace, empty list stamps the version, unknown hash counted, pending pages and skips done photos,
  album filter, summary counts, thumbnail read with the ingest token, phone token gets 403 on the color routes.
- [ ] Query plan test for the pending SQL (rowid search) and the rows-by-hash read.

### Task 5: Agent: index time and `backfill-colors`

**Files:**
- Create: `agent/src/colors.ts` (`paletteFromJpeg(buf: Buffer): Promise<PaletteColor[]>` with sharp),
  `agent/src/backfillColors.ts`, `agent/src/colorsCli.ts`, tests in `agent/test/`
- Modify: `agent/src/processFile.ts`, `agent/src/cloudflareClient.ts`, `agent/src/cli.ts`

**Interfaces:**
- `CloudflareClient`: `setColors(version, photos)`, `pendingColors({version, cursor, limit, album})`,
  `colorsSummary(version)`, `downloadThumbnail(contentHash): Promise<Buffer | null>`.
- `IngestPhotoPayload.palette?: { version: number; colors: { name: string; hex: string; share: number }[] }`.

- [ ] Tests: `processFile` sends a palette computed from the thumbnail; backfill pages, downloads 8 at a time, sends
  batches of 100, honours `--limit`, `--album`, `--dry-run`, stops after 5 failures in a row, `--list` prints the
  summary; a 404 thumbnail is counted as skipped, not a failure.

### Task 6: Frontend

**Files:**
- Modify: `src/services/palette.ts` (use `shared/colors`), `src/hooks/usePalette.ts`, `src/components/PhotoTags.tsx`,
  `src/components/PhotoDetail.tsx`, `src/types/api.ts`, `src/services/api/WorkerApiClient.ts`,
  `src/components/Search.tsx`, `src/components/omnibox/*`, `src/hooks/useOmniboxData.ts`,
  `src/services/omnibox/matcher.ts`, `src/services/aiSearch/pipeline.ts`, `dev/mockApi.ts`
- Create: `src/components/ColorDots.tsx`

- [ ] Tests: swatches are links to `/search?colors=<slug>` with an accessible name "Search Red photos"; a stored
  palette is used without loading the image; a pending photo falls back to the browser palette; the Colors row toggles
  one color with one URL update; a fourth color dot is hidden when 3 are picked; a color chip removes its color;
  typing "red" suggests "Red (color)" and a pick sets `colors` and trims the word in one update; with colors and no
  text, the default sort is Best match.

### Task 7: iPhone

**Files:** `ios/PixdeX/Sources/Pipeline/Palette.swift`, `PhotoPipeline.swift`, `PhotoModels.swift`,
`ios/PixdeX/Tests/PaletteTests.swift` (reads `shared/colors.golden.json` as a test fixture).

- [ ] The golden cases give the same results in Swift. The photo request carries `palette`.

### Task 8: Docs, graph, checks, pull request

- [ ] New `docs/agents/colors.md` with a row in the AGENTS.md table; update `docs/agents/search.md`, `indexing.md`,
  `docs/search.md`, `docs/indexing.md`, `docs/browsing.md`.
- [ ] Run all suites, lint and build, `graphify update .`, push, open the pull request.
