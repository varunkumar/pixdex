# People Galaxy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A WebGPU view at `/people/galaxy` that shows how people connect through shared photos, and how this grows over the years.

**Architecture:** One Worker route returns people and links as ids and counts, cached once a day for each viewer in `insights_cache`. A second route returns up to 12 photos of one link. The browser computes layout, groups and a 2D screen-space scene with pure functions, draws it with a small WebGPU renderer, and reuses the Mosaic player, music, video, picture and full screen parts.

**Tech Stack:** React 19, Mantine, TanStack Query, WebGPU/WGSL, Web Audio, mediabunny, Hono, D1.

**Spec:** [`docs/superpowers/specs/2026-11-29-people-galaxy-design.md`](../specs/2026-11-29-people-galaxy-design.md)

## Global Constraints

- Read `AGENTS.md` and `docs/agents/mosaic.md`, `people.md`, `insights.md`, `frontend.md`, `access.md` before the first edit of that area.
- Run `graphify query "<question>"` before a search or source read. Run `graphify update .` after code changes.
- Write all text in ASD-STE100. Do not use em dashes.
- No new npm dependency. No migration.
- Scope each read to the viewer. Skip ignored faces. The galaxy routes return no names.
- In `worker/`, import zod only as `zod/mini`.
- Limits: 5 photos for each person, 100 people, 2 shared photos for each link, 6 links for each person, 600 links, 12 link photos.
- Times: intro `INTRO_MS` (2500), each year 1000 to 5000 ms (default 2000), final hold 6000. Fade after 3 quiet years.
- Names show on screen only. A picture and a video show the year and no names.
- Cards (owner, during the build): `withCards` in `src/mosaic/cards.ts` draws them on a 2D canvas over a `FrameSource`; it also draws the galaxy year text (`over`), so the renderer draws no text. The galaxy video has an intro and an end card of 1.5 s; the Mosaic video has the end card only. Music covers the cards. No card on screen or in a picture. The Mosaic changes in no other way.
- Hide controls that a viewer cannot use. Do not disable them.
- Actions are icon buttons (`Control` in `MosaicControls.tsx`: tooltip and accessible name), not text buttons. This includes "See all", "Open person", "Retry" and "Close".
- Use the existing colours: the Mosaic dark page and bar, `gray.0` icons, and the `aurora`, blue and violet shades of `src/theme.ts` for the groups and glow. Do not add the yellow accent of the mockup.
- The Mosaic does not change in behaviour. Do not edit a Mosaic test to make it pass.
- Add each new document fact in the commit that makes it true. Do not bypass the pre-commit hook.
- End each commit message with the attribution lines of the session.
- Open a pull request when all checks pass. Do not merge. Do not push to `main`.

## Review Focus

1. An id in the galaxy data that `GET /people` does not list (deleted, revoked): the person and its links drop out with no error (Task 3).
2. A library with no dated photo: no year steps, play runs intro and final, and the finished galaxy shows (Task 4).
3. A person without a cover, or a failed face picture: a plain disc shows and the galaxy still works (Task 7).
4. One finger lifts after a pinch: the app selects nothing (Task 7).
5. A photo with 30 named people: counts are correct, and the link limits hold (Task 1).

---

### Task 1: Worker route `GET /people/galaxy`

**Files:**
- Create: `worker/src/routes/galaxy.ts`, `worker/test/galaxy.test.ts`
- Modify: `worker/src/index.ts` (beside `/people/mosaic`), `worker/src/types.ts`, `worker/wrangler.toml`, `worker/src/insights/common.ts`, `worker/test/query-plans.test.ts`, `functions/api/[[path]].ts` and its test

**Interfaces:**
- Produces: `GalaxyData = { people: { id: string; photos: number; years: [number, number][] }[]; links: { a: string; b: string; photos: number; years: [number, number][] }[] }`
- Produces: `galaxyRoute`, `galaxySql(scopeSql: string): string`, `GALAXY_LIMITER` (namespace `7410063`, 5 in 60 s)
- Produces in `common.ts`: `cachedText(db, email, topic, key: string, version: number, build: () => Promise<string>): Promise<string>` (one primary-key read, one upsert on a miss, no `JSON.parse`)

- [ ] **Step 1: Write the failing tests** (seed with `seedPhoto` and the helpers of `mosaic.test.ts`)
  - `counts each person once for each photo, with years in camera time`: two faces of one person in a photo count 1. `2019-12-31T20:00:00Z` counts in 2020.
  - `counts an undated photo in photos and not in years`.
  - `drops ignored and unassigned faces`.
  - `applies the limits`: a person with 4 photos is absent. A pair with 1 shared photo has no link. A person in 8 pairs keeps a link only if it is in the top 6 of either side. 101 people give 100.
  - `a 30-person photo gives correct pair counts` (Review focus 5).
  - `a viewer sees only visible albums`, and a second owner's albums change neither the answer nor `rows_read`.
  - `serves the cache until the key changes`: a new photo does not show on the same day. Removing a share gives a new answer.
  - `limits calculations only`: with a limiter that refuses, a miss gives 429 and a hit gives 200.
  - `reads under 6 rows for each photo and face` (300 photos, 600 faces) and writes 1 row on a miss, 0 on a hit.
  - Plan test: `SEARCH ph` uses an album index, `faces` uses `idx_faces_photo_id`, and no `SCAN faces`.
  - Proxy test: `people/galaxy` is allowed.
- [ ] **Step 2: Run** `cd worker && npm test -- galaxy query-plans`. Expected: FAIL.
- [ ] **Step 3: Implement.** The cache key is `${indiaDate(now)}:${hash}`, where `hash` is 16 hex characters of SHA-256 of the JSON list of visible album names (`visibleAlbumsSql`, `ORDER BY name`). Topic `galaxy`, `GALAXY_VERSION = 1`. Return the stored text with `Content-Type: application/json`. One statement builds the whole text:

```sql
WITH s AS MATERIALIZED (            -- one row for each (set of people, year)
  SELECT people, year, COUNT(*) AS n FROM (
    SELECT json_group_array(DISTINCT f.person_id) AS people,
      (SELECT CAST(strftime('%Y', t) AS INTEGER) FROM (SELECT datetime(ph.date_time, '+330 minutes') AS t)
       WHERE t >= '1990-01-01' AND t < date(?, '+2 days')) AS year
    FROM photos ph CROSS JOIN faces f ON f.photo_id = ph.id
    WHERE f.person_id IS NOT NULL AND +f.assign_status IN ('auto','confirmed') AND +f.ignored_at IS NULL ${scopeSql}
    GROUP BY ph.id
  ) GROUP BY people, year),
py AS MATERIALIZED (SELECT m.value AS id, s.year, SUM(s.n) AS n FROM s CROSS JOIN json_each(s.people) m GROUP BY 1, 2),
top AS MATERIALIZED (SELECT id, SUM(n) AS photos FROM py GROUP BY id HAVING SUM(n) >= 5 ORDER BY photos DESC, id LIMIT 100),
ly AS MATERIALIZED (SELECT m.value AS a, n.value AS b, s.year, SUM(s.n) AS n
  FROM s CROSS JOIN json_each(s.people) m CROSS JOIN json_each(s.people) n ON n.value > m.value
  WHERE m.value IN (SELECT id FROM top) AND n.value IN (SELECT id FROM top) GROUP BY 1, 2, 3),
l AS (SELECT a, b, SUM(n) AS photos FROM ly GROUP BY a, b HAVING SUM(n) >= 2),
kept AS MATERIALIZED (SELECT a, b, photos FROM (
    SELECT a, b, photos, ROW_NUMBER() OVER (PARTITION BY who ORDER BY photos DESC, a, b) AS rn
    FROM (SELECT a AS who, a, b, photos FROM l UNION ALL SELECT b, a, b, photos FROM l))
  WHERE rn <= 6 GROUP BY a, b ORDER BY photos DESC, a, b LIMIT 600)
SELECT json_object(
  'people', json((SELECT json_group_array(json_object('id', id, 'photos', photos, 'years',
     json((SELECT json_group_array(json_array(year, n)) FROM py WHERE py.id = top.id AND year IS NOT NULL)))) FROM top)),
  'links', json((SELECT json_group_array(json_object('a', a, 'b', b, 'photos', photos, 'years',
     json((SELECT json_group_array(json_array(year, n)) FROM ly WHERE ly.a = kept.a AND ly.b = kept.b AND year IS NOT NULL)))) FROM kept))
) AS data
```

  Write the numbers as named constants. If the correlated subqueries over `py` and `ly` read too many rows or too much time, group them once in a further CTE and join.
- [ ] **Step 4: Run** `cd worker && npm test && npm run typecheck`, then `npm test` at the root. Expected: PASS.
- [ ] **Step 5: Record** the measured rows and time in a new `docs/agents/galaxy.md`. Add its row to the table in `AGENTS.md`. Commit `feat: add the galaxy data route`.

### Task 2: Worker route `GET /people/together`

**Files:**
- Modify: `worker/src/routes/galaxy.ts`, `index.ts`, `types.ts`, `wrangler.toml`, `functions/api/[[path]].ts`
- Test: `worker/test/galaxy.test.ts`, `query-plans.test.ts`, the proxy test

**Interfaces:**
- Produces: `TogetherData = { total: number; photos: { id: string; thumbnailUrl: string; year: number | null }[] }`
- Produces: `togetherRoute`, `togetherSql(scopeSql)`, `spreadByYear<T extends { year: number | null }>(rows: T[], max = 12): T[]`, `TOGETHER_LIMITER` (namespace `7410064`, 30 in 60 s)

- [ ] **Step 1: Failing tests**
  - 400 without `a` or `b`, or with `a === b`.
  - Only photos with both people. Ignored faces do not count. An invisible album does not count. An unknown id gives `{ total: 0, photos: [] }`.
  - `spreadByYear`: input is sorted best first in each year. With 3 years, rows take turns by year. With 20 years, it returns the best of 12 evenly spaced years, first and last included. Output is oldest first, `null` years last.
  - 429 from the limiter. 0 rows written. Rows read under 8 for each face of `a` (100 faces of `a`, 2,000 of `b`).
  - Plan: faces of `a` by a person index, `b` probed by `idx_faces_photo_id`.
- [ ] **Step 2: Run** `cd worker && npm test -- galaxy query-plans`. Expected: FAIL.
- [ ] **Step 3: Implement.** The statement drives from the faces of `a` with an `EXISTS` probe for `b` (unary `+` on `person_id` of the probe, status and `ignored_at`). It ranks each year by `COMBINED_SCORE_SQL`, keeps 12 rows for each year, and returns `COUNT(*) OVER ()` as the total of all hits. The Worker applies `spreadByYear`.
- [ ] **Step 4: Run** `cd worker && npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the shared photos route`.

### Task 3: Client, model, layout and groups

**Files:**
- Create: `src/galaxy/model.ts`, `layout.ts`, `groups.ts`, tests in `src/galaxy/__tests__/`
- Modify: `src/types/api.ts`, `src/services/api/WorkerApiClient.ts`, `dev/mockApi.ts`

**Interfaces:**
- Produces: `GalaxyData`, `TogetherData` in `types/api.ts`; `getGalaxy(): Promise<GalaxyData>`, `getTogether(a: string, b: string): Promise<TogetherData>`
- Produces: `visibleData(data: GalaxyData, ids: ReadonlySet<string>): GalaxyData`, `yearsOf(data): number[]` (sorted, distinct), `closest(data, id, max = 3): string[]`
- Produces: `layoutGalaxy(data, groups): Map<string, [number, number, number]>` (all inside radius 1)
- Produces: `findGroups(data): Map<string, number>` (0 is the largest group, -1 is a lone star)

- [ ] **Step 1: Failing tests**
  - `visibleData drops an unknown person and each of its links` (Review focus 1).
  - `findGroups`: two 5-person cliques with one weak bridge give 2 groups. A separate pair is its own group. A person with no link gives -1. The same input gives the same answer.
  - `layoutGalaxy`: same input, same output, also for a different array order. Mean distance of linked pairs is less than that of unlinked pairs. Lone stars have a larger radius than each linked person. No two faces are nearer than 0.06. 1 person and 0 links work.
  - Client: the two paths, with encoded ids.
- [ ] **Step 2: Run** `npm test -- galaxy`. Expected: FAIL.
- [ ] **Step 3: Implement.** Groups: greedy modularity moves in id order until no move helps. Layout: start places from a hash of the id, 300 force steps, group centres first, small islands and lone stars on an outer shell. No `Math.random`, no clock. Mock: about 28 invented people with 3 groups, 1 pair island and 3 lone stars, years 2012 to 2026, for the existing mock people ids and more.
- [ ] **Step 4: Run** `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the galaxy model and layout`.

### Task 4: Timeline, music spans and shared export

**Files:**
- Create: `src/galaxy/timeline.ts`, `src/galaxy/settings.ts`, `src/components/mosaic/useShowExport.ts`, tests
- Modify: `src/mosaic/music/synth.ts`, `composer.ts`, `worker.ts`, `soundtrack.ts`, `src/mosaic/capture.ts`, `src/components/mosaic/MosaicPage.tsx`

**Interfaces:**
- Produces: `YEAR_MS = 2000`, `YEAR_MIN_MS = 1000`, `YEAR_MAX_MS = 5000`, `FINAL_MS = 6000`; `showMs(years: number, yearMs: number): number`; `playerHolds(years, yearMs): number[]` = `[years * yearMs + FINAL_MS]`
- Produces: `type GalaxyMoment = { kind: 'intro'; progress: number } | { kind: 'year'; index: number; progress: number } | { kind: 'final' }`; `momentOf(t, years, yearMs)`; `yearStart(index, yearMs)`; `stepYear(t, by: 1 | -1, years, yearMs): number`
- The galaxy player is `createPlayer({ faces: 1, holds: playerHolds(...) })`. `player.ts` does not change.
- Produces: `interface Span { start: number; ms: number }` in `synth.ts`; `renderSpans(id, spans, totalMs): Sound`; `Composer.spans(id, spans, totalMs)`
- Produces: `createSoundtrack(player, { spans?: (state: PlayerState) => Span[], composer?, context? })`. Without `spans` it uses the face parts. It loops only with 2 or more faces.
- Produces: `galaxySpans(totalMs): Span[]` (equal parts after the intro, `round((totalMs - INTRO_MS) / 8000)`, 1 at least)
- Produces: `fileName(extension, date, prefix = 'pixdex-mosaic')`
- Produces: `useShowExport(o: { frames: (size: number, forVideo: boolean) => FrameSource | null; time: () => number; faces: () => number; holds: () => readonly number[]; sound?: () => Promise<Sound>; prefix: string; changeKey: string })` that returns `{ saving, savePicture, choice, video, making, downloadVideo, cancelVideo, closeVideo, download, share?, failed }`
- Produces: `readGalaxyShow(viewer)`, `writeGalaxyShow(viewer, { track, yearMs })`, key `pixdex.galaxy.show`

- [ ] **Step 1: Failing tests**
  - `showMs(15, 2000)` is `2500 + 30000 + 6000`. `momentOf` boundaries at the intro, each year and the final.
  - `with no dated photo the show is intro and final` (Review focus 2): `showMs(0, 2000)` is 8500, and `stepYear` stays in range.
  - A player with `playerHolds` stops at `showMs` and starts again at 0.
  - `galaxySpans` covers the time after the intro with no gap. `renderSpans` has the length of `totalMs` and ends in silence.
  - Soundtrack with spans: the next span is scheduled, the last has `last: true`, and nothing follows it.
  - Settings clamp `yearMs` and drop an unknown track.
- [ ] **Step 2: Run** `npm test -- galaxy music capture`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `renderShow` calls `renderSpans` with the face spans. Move the picture, video, share and clean-up code of `MosaicShow` into `useShowExport` with no change of behaviour (phone pause, no save without a tap on a phone, `removeVideoFiles`, cancel on `changeKey`).
- [ ] **Step 4: Run** `npm test && npm run lint`. Expected: PASS, with all Mosaic tests unchanged.
- [ ] **Step 5: Commit** `feat: add the galaxy timeline and share the show export`.

### Task 5: Scene (camera, picking, link view)

**Files:**
- Create: `src/galaxy/camera.ts`, `scene.ts`, `pick.ts`, `unfold.ts`, tests

**Interfaces:**
- Produces: `interface Camera { yaw: number; pitch: number; zoom: number; target: [number, number, number] }`; `project(point, camera, width, height): { x, y, scale, depth }`; `orbit(t: number, totalMs: number): Camera`; `ease(from: Camera, to: Camera, share): Camera`
- Produces: `type Selection = { kind: 'none' } | { kind: 'person'; id: string } | { kind: 'link'; a: string; b: string }`
- Produces: `buildScene(o: { data; layout; groups; slots: Map<string, number>; moment: GalaxyMoment; years: number[]; camera; width; height; seconds; selection; unfold: number; motion: boolean }): Scene`
- Produces: `interface Scene { width; height; seconds; faces: Float32Array /* x,y,r,alpha,group,slot,ring,0 */; links: Float32Array /* ax,ay,cx,cy,bx,by,width,alpha,groupA,groupB,phase,speed */; clouds: Float32Array /* x,y,r,alpha,group */; stars: Float32Array /* x,y,alpha */; year: number | null; faceIds: string[]; linkIds: [string, string][] }` (faces far first)
- Produces: `pickAt(scene, x, y, selection): { kind: 'person'; id } | { kind: 'link'; a; b } | null`
- Produces: `tileSlots(width, height, count): { x; y; size }[]`, `endpoints(width, height): [{x,y},{x,y}]`

- [ ] **Step 1: Failing tests**
  - A year moment: a person appears in the first year with a photo. A link appears in the year of its second shared photo. Counts add up. A final moment includes undated counts.
  - Face radius grows with the square root of photos. Link width grows with the log of the count.
  - A link quiet for 3 years has less alpha than the same link at 2 years. The final moment uses the last year of the data.
  - A person selection dims people who are not linked. A link selection with `unfold: 1` puts the two faces at `endpoints` and dims the rest.
  - `motion: false` gives `speed` 0.
  - `pickAt`: a face wins over a line. A face has a target of 22 px at least. A line hits within 18 px of its curve. With a person selected, only that person's lines hit.
  - `tileSlots`: 12 tiles do not overlap and stay between the endpoints at 393 x 760 and 1280 x 800.
- [ ] **Step 2: Run** `npm test -- galaxy`. Expected: FAIL.
- [ ] **Step 3: Implement.** Take sizes, bend and slots from the "Nebula" mockup rules: portrait endpoints at 19% and 72% of the height, tile `min(52, height * 0.058, width * 0.15)`; landscape endpoints at 14% and 86% of the width, tile `min(70, width * 0.065)`.
- [ ] **Step 4: Run** `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: build the galaxy scene`.

### Task 6: WebGPU renderer

**Files:**
- Create: `src/galaxy/renderer.ts`, `shader.ts`, `__tests__/shader.test.ts`
- Modify: `src/mosaic/pictures.ts`

**Interfaces:**
- Produces: `loadFaceBitmap(cover: SerializedFace, signal): Promise<ImageBitmap>` (128 px, from `cropUrl`, else the `portraitCut` of the thumbnail)
- Produces: `createGalaxyRenderer(canvas, onLost): Promise<GalaxyRenderer>` with `resize(width, height, pixelRatio)`, `setFace(slot, bitmap)` (copies), `draw(scene)`, `snapshot(size): { canvas: OffscreenCanvas; draw(scene); destroy() }`, `destroy()`
- Produces: `GROUP_HUES: readonly [number, number, number][]`, `UNIFORM_FLOATS`, `FACE_FLOATS = 8`, `LINK_FLOATS = 12`, `CLOUD_FLOATS = 5`

- [ ] **Step 1: Failing test:** the WGSL `Uniforms` size equals `UNIFORM_FLOATS` (as `src/mosaic/__tests__/shader.test.ts`), and the float counts match the `Scene` comments.
- [ ] **Step 2: Run** `npm test -- galaxy/__tests__/shader`. Expected: FAIL.
- [ ] **Step 3: Implement.** Draw order: background, stars, clouds (additive), links (instanced strips along the curve, glow, one moving light), faces (atlas 10 x 10 with mip levels, ring, glow; a slot without a picture shows a disc in the group colour), year text (a texture drawn from a 2D canvas, only if `year` is not null). A snapshot draws opaque, outside the page, and submits at once. WGSL reserves many words.
- [ ] **Step 4: Run** `npm test && npm run lint`. Expected: PASS. The shader gets its browser check in Task 7.
- [ ] **Step 5: Commit** `feat: add the galaxy renderer`.

### Task 7: Page, stage and exploration

**Files:**
- Create in `src/components/galaxy/`: `GalaxyPage.tsx`, `GalaxyShow.tsx`, `GalaxyStage.tsx`, `PersonCard.tsx`, `LinkView.tsx`, tests
- Modify: `src/App.tsx` (lazy route `/people/galaxy`), `People.tsx`, `PersonPage.tsx`, `src/index.css`, `src/components/mosaic/MosaicControls.tsx` only if `Control` needs an export

**Interfaces:**
- Consumes: Tasks 3 to 6, `useFullView`, `TileCard` (`Picked`), `inParallel`, `PARALLEL`, `personOptions`, `useHistoryState`, `hasWebGpu`
- Produces: `GalaxyStage` with `ref: { frames(size: number, forVideo: boolean): FrameSource | null }` and props `{ data, people, player, years, yearMs, selection, onSelect, camera state, locked, full, onReady, onError, nameOf }`

- [ ] **Step 1: Failing tests** (mock the client, the stage in page tests, the renderer in stage tests, `hasWebGpu`)
  - Entry: the People page button shows with WebGPU and 2 people with 5 photos. The person page button shows for a person with 5 photos. Otherwise they are absent.
  - Page: loading, no WebGPU, failed request with "Retry", 429 text, and the text for fewer than 2 people.
  - `?person=<id>` selects that person. An id outside the galaxy selects nobody.
  - Names: "Unnamed person" for a null name.
  - Gestures: a drag does not select. `a finger that lifts after a pinch selects nothing` (Review focus 4). Wheel and pinch change the zoom inside limits.
  - `a failed face picture or a missing cover keeps the galaxy usable` (Review focus 3).
  - Person card: name, photo count, 3 closest, "Open person". A lone star says that it has no shared photos.
  - Link view: requests with the smaller person as `a`, once for each link in a visit. Shows tiles with years, "See all" to `/timeline?people=a,b`, error with "Retry". A tile opens `TileCard`.
  - A selection pauses the player. A paused year selection shows "all years" on the link card.
  - Escape order: card, then selection, then full screen, then close. Space plays. Left and right step one year.
  - Back from a photo restores time, pause, selection and camera.
  - The stage draws no frame in a hidden or locked state, and stops its loop with reduced motion after the picture is stable.
- [ ] **Step 2: Run** `npm test -- galaxy People PersonPage`. Expected: FAIL.
- [ ] **Step 3: Implement.** The page is a dark `<dialog>` like the Mosaic. Queries: `['people']`, `['galaxy', viewer]` (`staleTime` Infinity, no retry), `['together', viewer, a, b]`. Load face pictures with `inParallel(..., PARALLEL)`. Names and link tiles are HTML over the canvas. The year shows as large HTML text. Never draw inside a player listener. The camera turns slowly until the first touch. Reduced motion: final view, no turn, cross-fade for fly-to. Back state keys: `galaxy:time`, `galaxy:paused`, `galaxy:selection`, `galaxy:camera`. Back restores before autoplay.
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS, and the galaxy is its own chunk.
- [ ] **Step 5: Check in a browser** with `PIXDEX_MOCK=1 npm run dev`: no console or shader error; 393 x 760 touch and 1280 x 800 mouse; turn, zoom, fly, link, card, Back. Compare screenshots with the mockup. Measure the median frame time.
- [ ] **Step 6: Commit** `feat: add the People Galaxy page`.

### Task 8: Player bar, music, picture, video, full screen

**Files:**
- Create: `src/components/galaxy/GalaxyBar.tsx` and its test
- Modify: `GalaxyShow.tsx`, `src/components/mosaic/ShowControls.tsx` (export `Panel`, add `MusicPanel`)

**Interfaces:**
- Consumes: `useShowExport`, `createSoundtrack` with `spans: (s) => galaxySpans(showMs(years.length, yearMs))`, `VideoProgress`, `galaxy` settings
- Produces: `MusicPanel(props: { track: TrackId | null; onChange(track) })`

- [ ] **Step 1: Failing tests**
  - Bar: play, native range "Timeline" with a value text that names the year, clock, "People" list (selects a person), music, "Time for each year" (1 to 5 s), picture, video, full screen, close.
  - A change of the year time keeps the share of the show.
  - Picture and video show only after each face picture settled. Video hides if `videoChoice` gives null.
  - A video source uses `orbit`, no selection and the year. A picture uses the viewer camera, no selection. Neither has names.
  - A video of a show with sound asks `Composer.spans`. The file name starts with `pixdex-galaxy-`.
  - Reduced motion: no play, no music, no time button; picture and video stay.
- [ ] **Step 2: Run** `npm test -- galaxy Mosaic`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Reuse the `.pdx-mosaic-bar` styles. Create the sound context in the tap. While a video is made, lock the stage.
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 5: Check in a browser:** play with sound, scrub, save a picture and a video on mock data, full screen, and the Mosaic once more (picture, video, music).
- [ ] **Step 6: Commit** `feat: add the galaxy player, picture and video`.

### Task 9: Documents, final checks and pull request

**Files:**
- Modify: `docs/agents/galaxy.md`, `docs/agents/mosaic.md` (shared parts), `docs/browsing.md`, `docs/people.md` if it lists the People page, the spec (link tiles and names are HTML, not renderer parts)

- [ ] **Step 1:** Write the parts, behaviour, binding rules, measured costs and "Not measured" in `docs/agents/galaxy.md`. Include how to measure live rows and CPU (`wrangler d1 insights`, `wrangler tail`). Add the user steps to `docs/browsing.md`.
- [ ] **Step 2: Measure** the galaxy calculation on a local D1 with 16,000 photos and 15,000 named faces: rows read, rows written, time. **If it reads more than 60,000 rows, stop and tell the owner before the pull request.**
- [ ] **Step 3: Run** `npm test && npm run lint && npm run build`, `cd worker && npm test && npm run typecheck`, `cd agent && npm test && npm run typecheck`, `graphify update .`. Expected: all PASS.
- [ ] **Step 4: Commit** `docs: describe the People Galaxy`.
- [ ] **Step 5:** Push `feat/people-galaxy` and open the pull request. State the D1 rows, the Worker CPU review, what was not tested (real iPhone, real photos, live D1 and CPU, music by ear), and that the merge deploys. Do not merge.
