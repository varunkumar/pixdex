# Album Slideshow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A collage slideshow of one album with three looks, picture and 16:9 video.

**Architecture:** One Worker route returns a candidate pool. Pure TypeScript picks the photos and lays out each moment as a flat list of sprites. One WebGPU renderer draws that list for the screen, the picture and the video.

**Tech Stack:** Hono and D1, React 19, Mantine, WebGPU, WebCodecs with `mediabunny`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-album-slideshow-design.md`

## Global Constraints

- Thumbnails only. No originals. No text over the photos. The album name shows only on the video intro card.
- Lengths 1 (default), 2, 3 minutes. Scene 6000 ms, 10 photos. Intro 2500 ms.
- Looks: `drift` (default), `table`, `river`. Icon buttons. Existing colours.
- Pool: at most 900. Limiter `SLIDESHOW_LIMITER`, 20 in 60 s, `namespace_id` 7410065.
- Entry: `navigator.gpu` and 12 photos or more.
- Video 3840 x 2160 at 24 Mbit/s (`avc1.640034`), else 1920 x 1080 at 10 Mbit/s (`avc1.64002a`). Phone: 4K for 1 minute only. Picture 3840 x 2160.
- Mosaic and Galaxy output must not change.
- Worker code imports no new library. ASD-STE100 text. No em dashes.

## Review Focus

- An album of 12 to 99 photos: a shorter show, no empty scene, no repeated photo.
- All photos undated, or one burst on one day: the pick still fills the show.
- A seek far from the loaded window, then a picture or video at once: no blank card in the file.
- An upright phone, an ultrawide window and pixel ratio 3: cards stay on screen and sharp enough.
- Many failed thumbnails: the show goes on; all failed shows "Retry".

---

### Task 1: Worker route

**Files:** Create `worker/src/routes/slideshow.ts`, `worker/test/slideshow.test.ts`. Modify `worker/src/index.ts`, `types.ts`, `wrangler.toml`, `worker/test/query-plans.test.ts`, `functions/api/[[path]].ts`, `functions/api/proxy.test.ts`.

**Produces:** `slideshowSql(scopeSql): string` (binds: album, scope params). `GET /albums/slideshow?name=` answers `{ total: number, photos: { id, hash, bucket, rank }[] }`, date order.

- [ ] Write tests: owner and shared viewer get photos; other viewer and unknown album get 404; empty name 400; padded name matches only itself; 2000 photos give at most 900 with bucket 0 to 98 and rank 1 to 9; best scores win in a group; undated photos are bucket 99 and last; limiter refusal 429; no write. Plan test: `idx_photos_album_cover` as covering index, no `SCAN photos`. A test that logs `meta.rows_read` for 3000 photos and expects 20000 or less. Proxy allows the path.
- [ ] Run them: FAIL. Implement: `NTILE(99)` over dated photos by `date_time, id`, `ROW_NUMBER` by `score IS NULL, score DESC, id`, `json_group_array` in SQL, one visibility point query for the 404. Run: PASS. Commit.

### Task 2: Shared export in width and height

**Files:** Modify `src/mosaic/support.ts`, `cards.ts`, `capture.ts`, `video.ts`, `src/components/mosaic/useShowExport.ts`, `TileCard.tsx`, `MosaicPage.tsx`, `MosaicStage.tsx`, `src/components/galaxy/GalaxyShow.tsx`, `GalaxyStage.tsx`, and their tests.

**Produces:**
- `VideoChoice { width: number; height: number; bitrate: number; codec: string }`; `videoChoice(choices = VIDEO_CHOICES)`; `WIDE_CHOICES` (2160p then 1080p).
- `FrameSource.prepare?(t: number): Promise<void>`; `withCards` forwards it with the show time. `takePicture` and `makeVideo` await it before `draw`.
- `useShowExport` options: `frames(width, height, forVideo)`, `choices?: VideoChoice[]`, `picture?: { width; height }` (default 4000 square).
- A screen wake lock while a video is made, taken again when the page is visible, released at the end.
- `TileCard` prop `original?: boolean` (default true).

- [ ] Write tests: `videoChoice` asks width and height; `makeVideo` awaits `prepare` before each draw; `withCards` on a 3840 x 2160 source keeps that size and centres the text; wake lock held and released; `original={false}` loads no original. Update the expected arguments in Mosaic and Galaxy tests without changing any size.
- [ ] Run: FAIL. Implement. Run `npm test`: PASS. Commit.

### Task 3: Pure show model

**Files:** Create `src/slideshow/random.ts`, `pick.ts`, `timeline.ts`, `settings.ts`, tests in `src/slideshow/__tests__/`.

**Produces:**
- `random(...keys: number[]): number` in [0, 1), a hash with no state.
- `interface PoolPhoto { id: string; hash: string; bucket: number; rank: number }`
- `pickPhotos(pool, count, seed): PoolPhoto[]`: buckets take turns; evenly spaced buckets if `count` is below their number; chance falls with `rank`; result keeps the pool order.
- `SCENE_MS`, `PER_SCENE`, `MINUTES = [1, 2, 3]`, `scenesFor(minutes, photos): number`, `lengthsFor(photos): number[]`, `showMs(scenes)`, `playerHolds(scenes)`, `videoHolds(scenes)`, `sceneAt(t, scenes): { index; progress }` (progress below 0 in the intro), `stepScene(t, by, scenes): number`, `slideSpans(totalMs): Span[]`.
- `readSlideshow(viewer)`, `writeSlideshow(viewer, { look, minutes, track })`, key `pixdex.slideshow.show`, never throws, bad values give defaults.

- [ ] Tests: same seed same result; other seed differs; no repeats; all buckets used; rank 1 beats rank 9 over 200 seeds; 12 photos give 2 scenes and only length 1; 100 give `[1]`; 101 give `[1, 2]`; 201 give `[1, 2, 3]`; step clamps; spans cover the show with no gap.
- [ ] FAIL, implement, PASS, commit.

### Task 4: Layouts

**Files:** Create `src/slideshow/layout/types.ts`, `drift.ts`, `table.ts`, `river.ts`, `index.ts`, `pick.ts` (hit test), tests.

**Produces:**
- `type Look = 'drift' | 'table' | 'river'`
- `interface Sprite { kind: 'photo' | 'panel' | 'dot' | 'line'; photo: number; x; y; w; h; angle; radius; border; alpha; blur; glow; shadow; colour: [number, number, number] }`
- `interface Frame { width; height; seconds; scroll: [number, number]; sprites: Sprite[] }`
- `buildFrame(o: { look; seed; t; scenes; photos; aspect(i): number; width; height; motion: boolean }): Frame`. Units: the short side is 1080.
- `visiblePhotos(t, scenes, photos): number[]`: the indexes of the previous, current and next scene (at most 30).
- `photoAt(frame, x, y): number | null`: the top photo with alpha above 0.5.

- [ ] Tests, for each look at 1920 x 1080, 1080 x 2340 and 2560 x 1080: the same input gives the same frame; only indexes of `visiblePhotos`; each photo of a scene is clearly visible (alpha above 0.8, centre on screen) at some moment of its scene; no photo wider than 700 units in landscape; upright shows 6 or fewer sharp photos at once and the same photo set; continuity (no sprite jumps more than 80 units in 16 ms); `motion: false` ignores seconds. `photoAt` respects rotation and order.
- [ ] FAIL, implement, PASS, commit.

### Task 5: Renderer, pictures and stage

**Files:** Create `src/slideshow/shader.ts`, `renderer.ts`, `pictures.ts`, `src/components/slideshow/SlideshowStage.tsx`, tests (`shader.test.ts`, `pictures.test.ts`, `SlideshowStage.test.tsx`).

**Produces:**
- `createSlideshowRenderer(canvas, onLost)`: `resize`, `setPhoto(slot, bitmap)`, `draw(frame, look, slotOf)`, `snapshot(width, height)`, `destroy`. 48 texture layers of 400 x 400 with 5 mip levels. Slot = photo index % 48.
- `createPhotoStore(photos, signal)`: `load(i): Promise<void>` (blob, once, 12 at a time), `bitmap(i): Promise<ImageBitmap>`, `aspect(i)`, `failed(i)`.
- `StageHandle.frames(width, height): FrameSource | null` with `prepare(t)` that loads and uploads the visible photos into the layers of that source.
- Gestures: tap picks; horizontal swipe of 60 px or more steps one scene; a press that starts while the controls are hidden does nothing.

- [ ] Tests: `UNIFORM_FLOATS` equals the WGSL block; the store loads each picture once and keeps going after a failure; the stage reports ready, failure, tap and swipe with a fake renderer.
- [ ] FAIL, implement, PASS, commit. Each video source owns its renderer layers, so it cannot disturb the screen.

### Task 6: Page, bar, entry and music

**Files:** Create `src/components/slideshow/SlideshowPage.tsx`, `SlideshowShow.tsx`, `SlideshowBar.tsx`, test `SlideshowPage.test.tsx`. Modify `src/App.tsx`, `AlbumPhotos.tsx`, `src/types/api.ts`, `src/services/api/WorkerApiClient.ts`, `src/index.css`, `dev/mockApi.ts`.

**Produces:** route `/albums/:name/slideshow`; `getSlideshow(album)`; `GalaxyBar`-style bar with scene blocks; look, length, music and new-mix controls; `LeaveDialog`.

- [ ] Tests: entry shows with 12 photos and WebGPU only; page states (loading, 404, 429, too few, failure with Retry); play, pause, timeline, keys, swipe; look and length saved per viewer; a longer length picks more photos; new mix changes the pick; Back restores seed, time and pause; reduced motion hides play and music and offers previous and next; picture asks 3840 x 2160; video holds, cards, subtitle, file prefix `pixdex-slideshow`, phone choices per length; leave warning; preview card loads no original.
- [ ] FAIL, implement, PASS, commit.

### Task 7: Browser check, documents, pull request

- [ ] With a mock album of 3000 photos and real 400 px JPEGs: each look at 393 x 760 (ratio 3), 760 x 393, 1280 x 850 (ratio 2), 1920 x 1080 (ratio 1), 2560 x 1080; full screen; frame times and memory; one picture; one 4K and one 1080p video, check size, time and that frames are not blank. Fix what fails, each fix with a test where a test can see it.
- [ ] Write `docs/agents/slideshow.md` with measured numbers, its row in `AGENTS.md`, `docs/browsing.md`, notes in `mosaic.md` and `galaxy.md`.
- [ ] `npm test && npm run lint && npm run build`, worker tests and typecheck, `graphify update .`, self-review, push, pull request.
