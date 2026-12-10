# Album journey video: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A saved, multi-album journey that plays on a tilted MapLibre map and exports a 9:16 MP4 for Reels.

**Architecture:** The Worker stores journeys (one D1 row each), an owner-edited album place, and serves the photo
data of the selected albums. The browser does all map work: stops, routes (OSRM), place search (Photon), smoothing,
timeline, playback and video. Public services have fallbacks. The video reuses the shared show export.

**Tech stack:** Hono, D1, `zod/mini` (Worker). React 19, Mantine, MapLibre GL JS (new npm dependency), mediabunny
through `useShowExport` (frontend). Vitest in both.

**Spec:** `docs/superpowers/specs/2026-12-10-album-journey-design.md`. Read it first. Mockup with working reference
code: `.superpowers/brainstorm/24734-1796874397/content/journey-mock-v5.html` (local only, not committed). Port its
logic; do not copy its global state.

## Global constraints

- Follow `AGENTS.md`: viewer scope (404 not visible, 403 viewer write), `guardedWrite`, `import * as z from 'zod/mini'`
  in `worker/`, additive migrations mirrored in `worker/migrations/index.ts`.
- Ranking: `COMBINED_SCORE_SQL` from `worker/src/db/rating.ts`.
- Limits: 10 albums, 10 stops, 10 candidates per stop, 2 picks per stop, `data` at most 256 kB (262,144 bytes),
  2,000 GPS photos per album, 50 journeys in the list.
- Mode defaults: walk below 2 km, car up to 300 km, flight above.
- Times: intro 1.6 s, outro 2.8 s, stop 2.6 s (picks) or 1.0 s (none), leg `clamp(2.6 + log10(1 + km) * 0.9, 2.6, 5)`,
  flight 5.2 s. Pace Fast 0.7, Normal 1, Slow 1.4. Stop overrides 1.5, 2.5, 4. Leg overrides 2, 3, 4, 6, 8. Reel 90 s.
- Colours: Red #d7262e, Black #1f2228, Blue #1f5fd6, White #f4f5f7, Yellow #f2b705, Green #1f9d55, Orange #f26b1d.
- No photo, name or album data goes to a public service. No route call on open, play or video.
- Map library only in the lazy journey routes.
- Text: ASD-STE100, no em dashes. Brand: PixdeX. Commits end with
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bypass the pre-commit hook.
- After code changes, run `graphify update .`.

## Review focus

1. A journey whose album the viewer lost: open and autosave must work, and the hidden picks must survive the save
   (Task 2 test `keeps hidden picks on save`).
2. A body over 256 kB or with 11 albums or 11 stops: 400, no write (Task 2 tests `rejects big data`, `rejects 11`).
3. All public services down: the editor still opens, plays and exports on the plain style (Task 7 tests for each
   fallback, Task 10 manual check with blocked hosts).
4. Photos at the same place or one photo with GPS: spread 0 gives one stop, no division by zero (Task 5 test
   `one photo`, `same place`).
5. A leg across the antimeridian (for example Tokyo to Los Angeles): the flight line does not wrap the world
   (Task 4 test `crosses 180`).

---

### Task 1: Album place column and `PUT /albums/place`

**Files:**
- Create: `worker/migrations/0030_journeys.sql`, `worker/src/routes/album-place.ts`, `worker/test/album-place.test.ts`
- Modify: `worker/migrations/index.ts` (mirror), `worker/src/index.ts`, `functions/api/[[path]].ts` (`WRITE_PATHS.PUT`
  add `/^albums\/place$/`), `worker/src/routes/` album list serializer (add `place` to the album summary),
  `src/types/api.ts` (`AlbumSummary.place?: AlbumPlace | null`), `src/services/api/WorkerApiClient.ts`,
  `dev/mockApi.ts`

**Interfaces:**
- Produces: `type AlbumPlace = { name: string; lat: number; lon: number }` in `src/types/api.ts`;
  `workerApiClient.setAlbumPlace(album: string, place: AlbumPlace | null): Promise<void>`.
- Migration 0030 holds both parts of this feature:
  ```sql
  ALTER TABLE albums ADD COLUMN place TEXT;
  CREATE TABLE IF NOT EXISTS journeys (id TEXT PRIMARY KEY, owner_email TEXT NOT NULL, title TEXT NOT NULL,
    albums TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_journeys_owner ON journeys (owner_email, updated_at DESC);
  ```

- [ ] **Step 1: Write failing tests** in `album-place.test.ts`, modelled on `framing.test.ts`:
  `owner saves a place` (200, column is `{"name":"Central Park","lat":40.78,"lon":-73.97}`),
  `null clears it`, `viewer gets 403`, `stranger gets 404`, `bad lat (91) gives 400`,
  `a photo ingest keeps the place` (insert another photo, the column is unchanged),
  `album list returns place`.
- [ ] **Step 2: Run** `cd worker && npx vitest run test/album-place.test.ts`. Expected: FAIL (404 route).
- [ ] **Step 3: Implement** the migration, its mirror, `putAlbumPlaceRoute` (body `{ album, place: {name 1-120 chars,
  lat -90..90, lon -180..180} | null }`, `albumRole`, one `UPDATE albums SET place = ? WHERE name = ?`), and register
  it with `app.use('/albums/place', requireReadToken)` and `guardedWrite('PUT', '/albums/place', ...)`. Add the
  proxy path, the client method and a mock handler.
- [ ] **Step 4: Run** `cd worker && npm test && npm run typecheck` and `npm test -- functions`. Expected: PASS,
  including `sharing-writes.test.ts`.
- [ ] **Step 5: Commit** `feat(worker): album place, an owner edit`.

### Task 2: Journey routes

**Files:**
- Create: `worker/src/routes/journeys.ts`, `worker/src/db/journeys.ts` (zod schema and merge), `worker/test/journeys.test.ts`
- Modify: `worker/src/index.ts`, `functions/api/[[path]].ts` (`ALLOWED_PATHS`: `/^journeys$/`, `/^journeys\/[^/]+$/`,
  `/^journeys\/photos$/`; `WRITE_PATHS`: `POST /^journeys$/`, `PUT` and `DELETE /^journeys\/[^/]+$/`)

**Interfaces:**
- Produces the shared `data` shape (also copied to `src/journey/types.ts` in Task 4):
  ```ts
  interface JourneyData {
    version: 1;
    stops: { id: string; kind: 'gps' | 'album' | 'manual'; name: string; lat: number | null; lon: number | null;
      album: string | null; picks: { photoId: string; album: string }[]; seconds: number | null }[];
    legs: { mode: 'walk' | 'car' | 'flight'; seconds: number | null; km: number; approx: boolean;
      line: [number, number][] }[];            // legs.length === stops.length - 1, line is [lon, lat]
    look: { theme: 'light' | 'dark'; car: 'sedan' | 'suv'; colors: { car: string; plane: string; walk: string } };
    pace: 0.7 | 1 | 1.4;
  }
  ```
- Routes: `GET /journeys` gives `{ journeys: { id, title, albums, updatedAt }[] }`. `GET /journeys/:id` gives
  `{ id, title, albums, data, hiddenAlbums: string[] }`. `POST /journeys` body `{ title, albums, data }` gives
  `{ id }`. `PUT /journeys/:id` same body gives 204. `DELETE /journeys/:id` gives 204.
- `mergeHidden(stored: JourneyData, incoming: JourneyData, hidden: Set<string>): JourneyData` in `db/journeys.ts`.

- [ ] **Step 1: Write failing tests:** `creates and lists own journeys only`, `list has no data and at most 50`,
  `other user gets 404 on get, put and delete`, `post with an album the user cannot see gives 404`,
  `rejects big data` (`Content-Length` or text over 262,144 bytes gives 413 before parse), `rejects 11 albums`,
  `rejects 11 stops`, `legs must be stops - 1`, `get of a journey with a hidden album strips its picks and lists it in
  hiddenAlbums`, `keeps hidden picks on save` (PUT the stripped body, then the stored picks are still there),
  `put may keep a hidden album but not add one`.
- [ ] **Step 2: Run** `cd worker && npx vitest run test/journeys.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Id: `crypto.randomUUID()`. Album check: one statement,
  `SELECT value FROM json_each(?) WHERE value NOT IN (SELECT name FROM albums WHERE owner_email = ? OR EXISTS
  (SELECT 1 FROM json_each(albums.shared_with) WHERE value = ?))`, using the same rule as `albumRole`. Favourites
  albums are not allowed in a journey (400). Read the body with `c.req.text()`, check its length, then `JSON.parse`
  and `safeParse`. On PUT, `hidden` = stored albums the user cannot see; new albums must all be visible;
  `mergeHidden` puts back the picks of hidden albums by stop id.
- [ ] **Step 4: Run** `cd worker && npm test && npm run typecheck`, and the functions tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): saved journeys`.

### Task 3: `GET /journeys/photos`

**Files:**
- Modify: `worker/src/routes/journeys.ts`, `worker/test/journeys.test.ts`

**Interfaces:**
- `GET /journeys/photos?albums=A,B` (comma list, URL-encoded names, 1 to 10) gives
  `{ albums: { name: string; date: string | null; place: AlbumPlace | null; gps: JourneyPhoto[];
  top: JourneyPhoto[] }[] }` with `JourneyPhoto = { id, contentHash, dateTime, lat, lon, place, score }`.
- `gps`: photos with both coordinates, in time order, at most 2,000 (every n-th when more). `top`: the 10 best by
  combined score (all photos of the album, with or without GPS).

- [ ] **Step 1: Write failing tests:** `returns gps photos in time order`, `top is by combined score`
  (a photo with `user_rating` 5 beats a higher `aesthetic_score`), `hidden album gives 404`, `11 albums gives 400`,
  `caps gps at 2000` (seed 2,500 rows in one batch).
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Implement** with one `DB.batch` of 2 statements per album (gps and top). Sampling: count first in
  the gps statement with a window `ROW_NUMBER() OVER (ORDER BY date_time, id)` and keep `rn % step = 0` where
  `step = ceil(count / 2000)`; a simpler correct cap is fine. Run `EXPLAIN QUERY PLAN` in a test log or by hand and
  note the result in the commit body.
- [ ] **Step 4: Run** worker tests and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): journey photo data`.

### Task 4: Geometry (`src/journey/geo.ts`, `src/journey/types.ts`)

**Interfaces:**
- `type LngLat = [number, number]` (lon, lat).
- `km(a: LngLat, b: LngLat): number` (haversine, earth radius 6371).
- `defaultMode(km: number): 'walk' | 'car' | 'flight'`.
- `flightLine(a: LngLat, b: LngLat, steps = 96): LngLat[]` (great circle, bow `k` 0.2 below 1500 km, 0.12 below
  5000 km, else 0.05, toward the nearer pole; longitudes unwrapped so neighbours differ by less than 180).
- `approxLine(a: LngLat, b: LngLat): LngLat[]` (the soft curve of the mockup).
- `smoothRoute(line: LngLat[], km: number): LngLat[]` (Douglas-Peucker with `tol = clamp(km * 1000 * 0.006, 4, 3000)`
  metres, then 3 Chaikin passes that keep both ends; round to 5 decimals).
- `types.ts` holds `JourneyData` from Task 2 and `AlbumPlace`.

- [ ] **Step 1: Write failing tests** in `src/journey/__tests__/geo.test.ts`: `km London to Paris is 343 ± 2`,
  `defaultMode 1.9 walk, 2.1 car, 300 car, 301 flight`, `flight ends at both points`, `flight bows north in the north`,
  `crosses 180` (Tokyo to Los Angeles: no step over 10 degrees of longitude), `smooth keeps ends and has fewer points
  than a dense input`, `smooth of 2 points is the same 2 points`.
- [ ] **Step 2: Run** `npx vitest run src/journey/__tests__/geo.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** by porting the mockup functions.
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): journey geometry`.

### Task 5: Stops (`src/journey/stops.ts`)

**Interfaces:**
- Consumes `JourneyData`, `km`, the `/journeys/photos` album shape (`JourneyAlbum`).
- `gpsStops(album: JourneyAlbum): Stop[]` (radius `clamp(spread * 0.04, 0.025, 25)` km; name = most frequent
  town part of `photos.place` (text before the last comma), else `"<album> <n>"`).
- `albumStop(album: JourneyAlbum): Stop` (place from `album.place`, else lat/lon null).
- `capStops(stops: Stop[], max = 10, only?: Set<string>): Stop[]` (join the nearest adjacent pair of GPS stops of the
  same album, only for albums in `only` when given).
- `buildStops(albums: JourneyAlbum[]): Stop[]` (albums in date order; picks default to the best 1 candidate).
- `addAlbum(data: JourneyData, album: JourneyAlbum): JourneyData` and `removeAlbum(data, name)`; both rebuild the
  legs next to changed stops as new legs (`line: []`, so Task 7 fetches them).
- `candidates(stop, albums): JourneyPhoto[]` (top 10 by score: the stop's GPS photos, or the album `top`).
- `newStopId(): string` (`crypto.randomUUID()`).

- [ ] **Step 1: Write failing tests:** `one photo` gives one stop, `same place` (5 photos at one point) gives one
  stop, `city album splits at 25 m scale`, `two cities split`, `cap joins only same-album gps stops`,
  `cap never joins album or manual stops`, `addAlbum keeps names, order, picks and manual stops`,
  `removeAlbum drops its stops and keeps a manual stop without its picks`, `no-gps album gives one album stop`.
- [ ] **Step 2: Run** the test. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): journey stops`.

### Task 6: Timeline (`src/journey/timeline.ts`)

**Interfaces:**
- `type Segment = { kind: 'intro' | 'stop' | 'leg' | 'outro'; index: number; start: number; end: number }`.
- `buildTimeline(data: JourneyData): { segments: Segment[]; total: number }` (seconds).
- `at(timeline, t: number): { segment: Segment; progress: number }` (progress 0 to 1, eased for legs).
- `REEL_MAX = 90`.

- [ ] **Step 1: Write failing tests:** `default times` (2 stops with picks, one 10 km car leg: 1.6 + 2.6 + leg + 2.6 +
  2.8), `flight is 5.2`, `leg clamps at 5`, `pace 1.4 scales all`, `overrides win over auto and are scaled by pace`,
  `stop without picks is 1.0`, `at() at the end returns outro progress 1`.
- [ ] **Step 2 to 5:** run (FAIL), implement, run (PASS), commit `feat(web): journey timeline`.

### Task 7: Services and styles (`src/journey/services.ts`, `src/journey/style.ts`)

**Interfaces:**
- `PROVIDERS` (OpenFreeMap liberty/dark, VersaTiles colorful/colorful-dark, plain).
- `pickStyle(theme, fetchFn = fetch): Promise<{ provider: 'openfreemap' | 'versatiles' | 'plain'; style: StyleSpecification | string }>`
  (4 s probe each).
- `fetchRoute(a, b, mode: 'walk' | 'car', fetchFn = fetch): Promise<{ line: LngLat[]; km: number; approx: boolean }>`
  (OSRM, 10 s timeout, 2 retries with back-off 1 s and 3 s; on failure `approxLine` and straight km with
  `approx: true`; on success `smoothRoute`).
- `routeAll(data, onLeg, fetchFn)`: fetches legs with an empty `line`, one at a time; flights use `flightLine` and no
  fetch.
- `searchPlace(q, fetchFn = fetch): Promise<{ status: 'ok' | 'down'; results: AlbumPlace[] }>` (Photon, 6 s timeout,
  empty `q` gives no call). `parseLatLon(text): AlbumPlace | null`.
- `nightStyle(style)`, `plainStyle(theme)` in `style.ts` (port the mockup `NIGHT` map).

- [ ] **Step 1: Write failing tests** with a fake `fetchFn`: `first provider ok`, `falls back to versatiles`,
  `all down gives plain`, `route success is smoothed and not approx`, `route failure after retries gives approx line
  and straight km`, `flight leg makes no fetch`, `empty search makes no fetch`, `search down gives status down`,
  `parseLatLon "40.7, -73.9"` and rejects `"91, 0"`.
- [ ] **Step 2 to 5:** run (FAIL), implement, run (PASS), commit `feat(web): journey services with fallbacks`.

### Task 8: Client, mock data and routes skeleton

**Files:**
- Modify: `package.json` (`npm install maplibre-gl`), `src/services/api/WorkerApiClient.ts`, `dev/mockApi.ts`
  (journeys in memory; the four no-GPS albums and one GPS album from mockup v4/v5), `src/App.tsx` (lazy
  `/journeys` and `/journeys/:id`), `src/components/slideshow/SlideshowMenu.tsx` (menu item "Journey video", which
  creates a journey with the album and navigates to it; hidden when the photo count is 0)
- Create: `src/components/journey/JourneysPage.tsx` (list with "New journey" and delete)

**Interfaces:**
- Client: `listJourneys()`, `getJourney(id)`, `createJourney(body)`, `saveJourney(id, body)`, `deleteJourney(id)`,
  `getJourneyPhotos(albums: string[])`.

- [ ] **Step 1: Write failing tests:** client tests for each method path and method; `JourneysPage.test.tsx`: lists
  journeys, "New journey" posts and navigates, delete asks first; `SlideshowMenu` test: "Journey video" item posts
  with the album.
- [ ] **Step 2 to 5:** run (FAIL), implement, run `npm test && npm run lint` (PASS), commit
  `feat(web): journey list and entry`.

### Task 9: Map stage and playback

**Files:**
- Create: `src/journey/vehicles.ts` (SVG strings: sedan, suv, plane, walker with two swinging legs; colour argument),
  `src/journey/camera.ts` (`cameraAt(data, timeline, t): { center, zoom, bearing, pitch: 50 }` and the vehicle point
  and heading), `src/components/journey/JourneyStage.tsx` (MapLibre map, route layers, vehicle marker, photo cards,
  distance pill, player from `src/mosaic/player.ts`)

**Interfaces:**
- `cameraAt` is pure and drives both the screen and the video (Task 11).
- `drawOverlay(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, frame: OverlayFrame, images)`
  in `src/journey/overlay.ts`: one drawing of the line progress, vehicle, cards, pill and title, used on screen
  (canvas over the map) and in the video.

- [ ] **Step 1: Write failing tests:** `cameraAt` at leg start, middle and end (vehicle on the line, heading toward
  the next point), long leg zooms out at the middle; `vehicles` gives valid SVG with the colour; stage test with a
  mocked `maplibre-gl` module renders and calls `setStyle` once.
- [ ] **Step 2 to 4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Check in a browser** with `PIXDEX_MOCK=1 npm run dev`: play a mock journey in light and dark; both
  walker legs show; no console errors.
- [ ] **Step 6: Commit** `feat(web): journey map stage`.

### Task 10: Editor

**Files:**
- Create: `src/components/journey/JourneyEditor.tsx`, `StopList.tsx`, `PlaceFinder.tsx`, `LookPanel.tsx`,
  `ServiceStatus.tsx`, `src/journey/useJourney.ts` (load, autosave 1.5 s debounce, save now on Play, Video and
  `pagehide`)
- Test: `src/components/journey/__tests__/JourneyEditor.test.tsx`, `src/journey/__tests__/useJourney.test.ts`

Behaviour from the spec: album checkboxes (at most 10), "needs a place", place search and pin, "Also save on the
album" for the album owner only (calls `setAlbumPlace` once on confirm), rename, reorder, remove, add manual stop and
pick photos (from `GET /search?album=&sort=rating`), 0 to 2 picks, leg mode, times, look, video length and the Reel
warning, hidden album banner, service status, "Retry routes".

- [ ] **Step 1: Write failing tests:** `autosave debounces to one PUT`, `saves at once on play`, `owner sees save on
  album, viewer does not`, `third pick is refused`, `at 10 albums the unchecked boxes hide and the note "10 albums at most"
  shows` (AGENTS.md: hide, do not disable), `hidden album banner shows`, `over 90 s shows the
  Reel warning`, `approx leg shows ~ and Retry routes`.
- [ ] **Step 2 to 4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Check in a browser** with mock data: build the New York journey of mockup v4 (4 no-GPS albums,
  Times Square manual stop); block `tiles.openfreemap.org`, `routing.openstreetmap.de` and `photon.komoot.io` in
  DevTools request blocking and check each fallback.
- [ ] **Step 6: Commit** `feat(web): journey editor`.

### Task 11: Video export

**Files:**
- Create: `src/journey/frames.ts` (`createJourneyFrames(data, size, images): FrameSource`)
- Modify: `src/components/journey/JourneyEditor.tsx` (Video button through `useShowExport` with
  `choices: [{ width: 1080, height: 1920 }]`, music spans from the timeline, prefix `pixdex-journey`)

`createJourneyFrames` makes a hidden 1080 x 1920 container with a second map (`interactive: false`,
`preserveDrawingBuffer: true`, `pixelRatio: 1`). `prepare(t)` applies `cameraAt`, waits for `map.loaded()` and
`areTilesLoaded()` through events (at most 15 s), loads pick originals (at most 20) and then calls `map.redraw()`.
`draw(t)` copies the map canvas and calls `drawOverlay`. On a tile timeout, `prepare` throws `TilesFailed`; the
editor catches it, switches to `plainStyle` and starts the export again from frame 0, with a note on the page. The
intro and outro use `cards.ts`, with the attribution on the outro.

- [ ] **Step 1: Write failing tests:** with a fake map: `prepare waits for tiles then redraws`, `tile timeout throws
  TilesFailed`, `draw calls drawOverlay after the map copy`; editor test: `TilesFailed restarts on plain`.
- [ ] **Step 2 to 4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Check in a browser:** make a video of the mock journey; the MP4 is 1080 x 1920 and plays. Make one
  with the tab hidden and record whether it finishes (spec risk); write the result in the notes.
- [ ] **Step 6: Commit** `feat(web): journey video`.

### Task 12: Docs, graph and pull request

**Files:**
- Create: `docs/agents/journey.md` (parts, rules, behaviour, costs with measured numbers), `docs/journeys.md` (user
  guide)
- Modify: `AGENTS.md` (one row in the feature table; `albums.place` and `PUT /albums/place` in the owner-edited
  exception), `docs/agents/albums.md` (album place), `docs/agents/access.md` (journeys: creator only),
  `docs/agents/slideshow.md` (note the approved exception to "no server pick"), `docs/architecture.md` (public
  services), `docs/sharing.md` (what goes to public services)

- [ ] **Step 1:** Write the docs (follow `docs/style.md`).
- [ ] **Step 2: Run** `npm test && npm run lint && npm run build`, `cd worker && npm test && npm run typecheck`.
  Expected: all PASS. Note the journey chunk size from the build output.
- [ ] **Step 3: Run** `graphify update .`.
- [ ] **Step 4: Commit** `docs: album journey notes and guide`.
- [ ] **Step 5:** Push `feature/album-journey` and open a pull request with the performance review (rows and CPU of
  each route, chunk size, hidden-tab result). Do not merge.
