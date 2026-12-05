# Album slideshow picker and carousel: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to do this plan task by task.

**Goal:** A user picks 4 to 20 photos for the animated slideshow, and a simple carousel plays all photos of an album.

**Architecture:** A new keyset route `GET /albums/carousel` feeds a new carousel page. Picks live in `localStorage`.
The album page gets a pick mode. The slideshow engine keeps its renderer and changes to 4 photos for each scene.

**Tech stack:** React 19, Mantine, react-query, Hono Worker, D1, Vitest.

**Spec:** [design](../specs/2026-12-06-album-slideshow-picker-design.md). Its values are binding.

## Global constraints

- All text uses ASD-STE100. No em dashes. `docs/style.md` limits apply (`node scripts/check-docs.mjs`).
- Do not bypass the pre-commit hook. Update docs and `dev/mockApi.ts` in the commit of the feature.
- Picks: 4 to 20 (`MIN_SLIDESHOW_PHOTOS = 4`, `MAX_PICKS = 20`). Scene: `PER_SCENE = 4`, `SCENE_MS = 12000`.
- Carousel: 5 s for each photo, 500 photos for each page, next page when 20 photos remain.
- Hide controls that a user cannot use. Each page calls `usePageTitle` and has one `h1`.
- Scope every read with `scopeFor`. An album that the viewer cannot see gives 404.

## Review focus

1. `localStorage` fails or holds bad data: picks still reach the show in this visit (task 3).
2. A page ends exactly at the last dated or last undated photo: no photo is lost or doubled (task 1).
3. An original never answers: the carousel goes on after 30 s (task 2).
4. Back returns to photo 1200: the carousel loads the pages up to it (task 2).
5. An album with 0 or 1 photo: a message or one still photo, and no timer loop (task 2).

---

### Task 1: Route `GET /albums/carousel`

**Files:** create `worker/src/routes/carousel.ts`, `worker/migrations/0027_album_order.sql`,
`worker/test/carousel.test.ts`; change `worker/src/index.ts`, `worker/test/query-plans.test.ts`,
`functions/api/[[path]].ts`, `functions/api/proxy.test.ts`, `src/types/api.ts`, `src/services/api/WorkerApiClient.ts`.

**Produces:**

- `CAROUSEL_PAGE = 500`, `carouselSql(part: 0 | 1 | 2, scopeSql: string): string`, `carouselRoute(c)`.
- Parts: 0 is dated (`date_time > ''`, keyset `(date_time, id)`), 1 is `date_time IS NULL`, 2 is `date_time = ''`.
  Parts 1 and 2 use `id > ?`. Each part is one index range with no sort.
- Cursor: `0|<date_time>|<id>`, `1||<id>` or `2||<id>`. An empty id starts part 1 or 2.
- The route reads one part, then the next while the page has room. SQL builds each JSON array. The Worker joins
  the array texts. It never loops over photos.
- `export interface CarouselPage { total: number; photos: { id: string; hash: string }[]; next: string | null }`
- `workerApiClient.getCarouselPage(album: string, after?: string): Promise<CarouselPage>`

- [ ] Write failing tests: order (dated oldest first, then undated); page of 500 and `next`; a walk of all pages gives
  each id once (1,200 photos: 700 dated with shared dates, 500 NULL, then also exact 500 and 1,000 dated); 400 for an
  empty name or a bad cursor; 404 for a hidden album; a viewer of a shared album gets 200.
- [ ] Add the plan test: each part uses `idx_photos_album_order`, with no `SCAN ph` and no `TEMP B-TREE`.
- [ ] Add a cost test with 16,000 photos: one page reads fewer than 1,200 rows. Print the number for the PR.
- [ ] Run `cd worker && npx vitest run carousel query-plans`. Expect failures.
- [ ] Write the route, the migration (`idx_photos_album_order ON photos(album, date_time, id, content_hash)`),
  the route registration, the proxy path, the type and the client method.
- [ ] Add the proxy test `forwards GET albums/carousel with the verified email`.
- [ ] Run Worker tests, typecheck and the proxy test. Update `docs/agents/albums.md` and `access.md`. Commit.

### Task 2: Carousel page

**Files:** create `src/components/ShowDialog.tsx`, `src/components/carousel/CarouselPage.tsx`,
`CarouselShow.tsx`, `useOriginals.ts`, `__tests__/CarouselPage.test.tsx`; change `src/App.tsx`, `src/index.css`,
`src/components/slideshow/SlideshowPage.tsx`, `dev/mockApi.ts`, `docs/shows.md`, `docs/agents/shows.md`.

**Consumes:** `getCarouselPage`, `originalPath(id)`, `useFullView`, `keepAwake`, `useHistoryState`, `Control`.

**Produces:**

- `ShowDialog({ label, title, onClose, children })` (modal dark dialog with a hidden `h1`), `ShowNotice`,
  `ShowLoading({ label, close })` and `useCloseShow(album): () => void` (Back if `state.fromApp`, else the album).
  `SlideshowPage` uses them.
- `useOriginals(ids: string[]): (id: string) => 'ready' | 'failed' | undefined`. It loads only the given ids
  (current and next) after `REST_MS = 250` and cancels the others.
- `PHOTO_MS = 5000`, `SLOW_MS = 30_000` (an original with no answer counts as failed).
- Route `/albums/:name/carousel` (lazy).
- Back state names: `carousel:index`, `carousel:paused`.

- [ ] Write failing tests with fake timers and a stub `Image`: thumbnail first, original after decode; next photo
  5 s after the original, not before; failed original keeps the thumbnail and moves after 5 s; no answer moves
  after 35 s; quick steps request no original until one rests; previous/next keep play state; no wrap at the first
  photo; stops at the last photo and Play starts again; space, arrows, Escape, swipe; hidden tab pauses; wake lock
  while playing; reduced motion starts paused; Back state at photo 700 of 1200 asks for page 2; 0 and 1 photos; 404.
- [ ] Run `npx vitest run carousel`. Expect failures.
- [ ] Write the components. The cross-fade is CSS: the previous picture fades out below the new one. Under
  `prefers-reduced-motion` there is no animation.
- [ ] Replace the mock of `/albums/slideshow` later (task 4). Add a mock `/albums/carousel` with two pages and
  `/originals/slide-N`.
- [ ] Run the tests, lint and build. Update docs. Commit.

### Task 3: Picks and pick mode

**Files:** create `src/slideshow/picks.ts`, `src/components/slideshow/PickBar.tsx`,
`src/components/slideshow/SlideshowMenu.tsx`, tests; change `AlbumPhotos.tsx`, `PhotoGrid.tsx`, `PhotoTile.tsx`,
`index.css`, `AlbumPhotos.test.tsx`, `timeline.ts` (`MIN_SLIDESHOW_PHOTOS = 4`).

**Produces:**

- `interface PickedForShow { id: string; hash: string }`, `MAX_PICKS = 20`.
- `readPicks(viewer: string, album: string): PickedForShow[]`, `writePicks(viewer, album, picks): void` (never
  throws; keeps a memory copy when storage fails), `togglePick(picks, pick): PickedForShow[]`,
  `usePicks(viewer, album): [PickedForShow[], (next: PickedForShow[]) => void]`.
- `PhotoTile` prop `pick?: { number: number | null; full: boolean; onToggle: () => void }`. `PhotoGrid` prop
  `picking?: (photo) => PhotoTile['pick']`.
- The menu button is named `Slideshow`, with items `Play all photos` and `Create slideshow`.

- [ ] Write failing tests: store (bad JSON, storage that throws, cap 20, per viewer and album); menu rules (0, 1, 3
  and 4 photos, no WebGPU); pick mode (`pick=1`, numbers, no navigation, remove from bar, Clear, Done, Play hidden
  below 4 with "Pick 2 more photos to play.", "20 photos is the limit", no "Set as cover", picks stay after a page
  change).
- [ ] Run them. Expect failures. Write the code. Run tests and lint. Update `docs/agents/albums.md`. Commit.

### Task 4: The slideshow plays the picks

**Files:** change `slideshow/timeline.ts`, `settings.ts`, `layout/{common,drift,table,river,types}.ts`,
`SlideshowPage.tsx`, `SlideshowShow.tsx`, `SlideshowBar.tsx`, their tests, `dev/mockApi.ts`, `worker/src/index.ts`,
`worker/src/types.ts`, `worker/wrangler.toml`, proxy and docs; delete `slideshow/pick.ts`,
`worker/src/routes/slideshow.ts`, `worker/test/slideshow.test.ts`.

**Consumes:** `readPicks`, `MIN_SLIDESHOW_PHOTOS`, `MAX_PICKS`, `ShowDialog`.

**Produces:** `scenesFor(photos: number): number`; `stillCount(photos)`, `stillTime(at)` (one still for each scene);
`turn(u: number, j: number, stays: boolean): number` in `layout/common.ts` (0 to 1: how far card `j` is to the front;
card `j` has the quarter of the scene from `j * 0.25`). `SlideshowShow` takes `photos: PickedForShow[]`.

- [ ] Change the layout tests to 20 photos in 5 scenes and 4 for each scene. Keep all properties. Add: each photo is
  at the front or middle for 2 s or more, and a short last scene (5 and 7 photos) shows each photo clearly.
- [ ] Change the page tests: picks from storage; hidden album; fewer than 4 picks shows "Pick photos"; no length or
  shuffle control; "Edit photos" goes to `/albums/:name?pick=1`; phone gets 4K; thumbnails of the picks only.
- [ ] Run them. Expect failures. Change the engine, layouts and page. Delete the pool route and its parts.
- [ ] Run all tests, typecheck, lint and build. Update `docs/shows.md`, `docs/agents/slideshow.md`, `shows.md`,
  `access.md`, `docs/architecture.md`, `README.md` and `AGENTS.md` where they name the old behavior. Commit.

### Task 5: Verify and open the pull request

- [ ] Run `npm test`, `npm run lint`, `npm run build`, `cd worker && npm test && npm run typecheck`,
  `node scripts/check-docs.mjs`.
- [ ] Use `PIXDEX_MOCK=1 npm run dev` and a browser: menu, pick, play, video, carousel, full screen, phone size.
- [ ] Push the branch and open the pull request with the performance review. Do not merge.
