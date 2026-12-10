# Album journey video: design

Date: 2026-12-10. Status: draft for owner approval. A builder check was done; its points are in the text. The owner accepted the interactive mockups v1 to v5.

## Intent

Make a short "travel boast" video of a trip, to share on Instagram and similar apps. A car, a plane or a walker moves
on a tilted map from stop to stop. Each stop shows its name and 1 or 2 photos. A red pill shows the distance of each
leg. The video is about places, with few photos.

The owner makes one album for each place (for example Conowingo Dam, Statue of Liberty, Central Park). Most albums
have no GPS. So one journey uses many albums, and a stop can come from GPS, from an album, or from the owner's hand.

## Goals

- A journey uses 1 to 10 albums that the viewer can see. It has 2 to 10 stops.
- Three stop kinds:
  - `gps`: found from the photo coordinates of one album. One album can give many stops.
  - `album`: one album with no GPS is one stop. Its place comes from a search or a pin.
  - `manual`: the owner adds a stop (for example Times Square inside the New York album), with a name, a place and
    photos picked from the selected albums.
- Stops adapt to the scale: one tourist spot, one city, or many cities.
- Each leg has a mode: walk, car or flight. The default comes from the distance. The user can change it.
- Road and foot legs follow real roads and paths, with smooth lines. Flights follow a curved great-circle path.
- The user picks 0 to 2 photos for each stop, from its top 10 by combined score.
- Look: light or dark map, car (Sedan or SUV), vehicle colours. Time: pace, and time for each stop and each leg.
- Journeys are saved on the server. The creator can open, change and make the video again later.
- The video is MP4, 9:16, 1080 by 1920, with the PixdeX music. It fits a Reel (at most 90 s).
- The page works when a public map service is down. It uses fallbacks and says what is missing.

## Non-goals

- The map of all photos ("photos on a map"). That is a later project.
- Sharing a journey with other users, or a public journey link. The video file is the thing to share.
- Reverse geocoding of photos. The stop name comes from `photos.place`, the album name or the user.
- Offline map tiles in the app. The no-network fallback is a plain background.
- Live GPS tracks (GPX import). Stops only.
- A 16:9 or square video in the first version.

## Anti-goals

- No photo, face, person name or album name goes to a public service. Only coordinates and the text the user types
  into the place search go out.
- No call to a public service when the user only opens or plays a saved journey, except map tiles.
- No route call while a video is made. The routes are in the saved journey.
- No new server work that scales with the number of photos on a hot path.

## Constraints

- The core rules of `AGENTS.md` apply: viewer scope (404 and 403), `guardedWrite`, `zod/mini` in `worker/`, additive
  migrations, `albums` derived by triggers, and the performance review.
- The slideshow rule "Do not add a server pick of photos" stays for the slideshow. The owner approved this exception
  for journeys: a journey stores its picks on the server.
- Ranking uses `COMBINED_SCORE_SQL` from `worker/src/db/rating.ts`.
- The export reuses the shared show parts (`useShowExport`, `capture.ts`, `cards.ts`, `video.ts`, music). The rules
  in `docs/agents/shows.md` apply, also "the video loop waits only for the encoder".
- The map library loads only on the journey page (lazy route).

## Approaches

| Approach | Trade-offs |
|---|---|
| A. MapLibre GL JS (npm) with OpenFreeMap vector tiles | Real 3D tilt, smooth camera, styles that can be recoloured, free tiles with no key. Adds about 220 kB gzip, on the journey page only. Picked by the owner. |
| B. Own 2D canvas with raster tiles (OSM tiles) | Small. No real tilt. The OSM tile policy forbids bulk use, and a video asks for many tiles. |
| C. Mapbox or Google Maps | Best look. Needs an API key and an account, a billing risk, and terms that limit video use. |

The owner picked A.

## User flow

1. On an album page, the owner selects "Journey". A new journey opens with that album. The `/journeys` page lists
   saved journeys and has "New journey".
2. The editor has an album list (checkboxes, at most 10). The albums are in date order.
3. The app builds the stops (see below). An album with no GPS and no saved place shows "needs a place".
4. The user can:
   - search a place (Photon), type `lat, lon`, or drop a pin,
   - rename, reorder and remove stops,
   - add a manual stop and pick its photos,
   - set the mode of each leg,
   - pick 0 to 2 photos for each stop,
   - set the look and the time.
5. Play shows the journey on the screen. "Video" makes the MP4 file.
6. Each change saves the journey (debounced, see "Persistence").

Mockup: `journey-mock-v5.html` in the brainstorm folder (not committed). The page layout, the controls and the
fallback states in the mockup are the reference.

## Stops

### GPS stops

- Input: photos of the album with `latitude` and `longitude`, in time order.
- Spread: the largest distance between two photos of the album.
- Stop radius: `clamp(spread * 0.04, 25 m, 25 km)`. A photo joins the current stop if it is in the radius of the
  stop centre. Else it starts a new stop.
- Name: the most frequent `photos.place` of the stop (the town part). If none, the album name with a number.
- Cap: if there are more than 10 stops in total, join the two nearest adjacent GPS stops of the same album, again and
  again. Never join album or manual stops. If the count is still above 10, the page warns and the user removes stops.

### Album stops

- An album with no GPS photos is one stop. The stop name is the album name.
- Its place: the saved album place (see below), else "needs a place".
- The place is always saved in the journey `data`. For the album owner, the place box has a checkbox "Also save on
  the album" (on by default). It sends one `PUT /albums/place` when the place is confirmed, not on each autosave.
  A viewer does not see the checkbox (builder call).

### Manual stops

- Name, place (search, `lat, lon` or pin) and photos picked from any selected album.
- The search box starts with the stop name. An empty box does not search.

### Order and photos

- Default order: album date order, then photo time inside an album. Manual stops go after the stop that was
  selected when the user added them. The user can reorder.
- Candidates of a stop: its top 10 photos by combined score. For a manual stop, the user picks from the album photo
  list (existing `GET /search?album=&sort=rating`).
- Default picks: the best 1 photo of each stop.
- Each stop has a stable id (random, made once). Each pick stores its photo id and its album.

### Album changes after edits (builder call)

- Add an album: merge. The new album's stops go in date order between the existing stops. All earlier edits stay
  (names, order, picks, manual stops, leg modes and times). The cap of 10 joins GPS stops of the new album only.
- Remove an album: its GPS and album stops go. A manual stop stays and loses only the picks of that album.
- The legs next to a changed stop are new legs. They get a route call (this is an edit, not an open).

## Legs and routes

- Default mode by straight distance: walk below 2 km, car up to 300 km, flight above.
- Walk and car: OSRM at `routing.openstreetmap.de` (`routed-foot`, `routed-car`), `overview=full&geometries=geojson`.
- Requests go one at a time, with a 10 s timeout and 2 retries with a back-off (the public server limits the rate).
- Smoothing (owner request): Douglas-Peucker simplify with `tol = clamp(dist * 0.006, 4 m, 3000 m)`, then 3 Chaikin
  passes. The journey stores the smoothed line, rounded to 5 decimals.
- Flight: a great circle, bowed toward the nearer pole: `k = 0.2` below 1500 km, `0.12` below 5000 km, else `0.05`.
  It is computed in the browser, never fetched.
- An approximate leg is saved with `approx: true`. It is not fetched again on open. "Retry routes" fetches it again.
- Fallback when OSRM fails: a soft curve between the stops, and the straight distance shown with "~" (for example
  "~4.2 km"). The leg shows "approximate line". A "Retry routes" action tries again.
- A route is fetched only when a leg is new or its ends or mode change. Play and video use only stored routes.

## Look and time

- Theme: light (OpenFreeMap `liberty`) or dark (OpenFreeMap `dark` with a night recolour: blue water #0d3556, land
  #1d2129, light labels). The mockup recolour is the reference.
- Vehicles are SVG, with no circle behind them: car (Sedan or SUV), plane, walker (two legs that swing in turn).
- Colours: Red #d7262e, Black #1f2228, Blue #1f5fd6, White #f4f5f7, Yellow #f2b705, Green #1f9d55,
  Orange #f26b1d. One colour for each vehicle kind.
- Timeline (at pace 1):
  - intro 1.6 s, outro 2.8 s,
  - a stop: 2.6 s with picks, 1.0 s without,
  - a leg: `clamp(2.6 + log10(1 + km) * 0.9, 2.6, 5)` s, a flight 5.2 s (from the mockup).
- Pace: Fast 0.7, Normal 1, Slow 1.4. It scales all times.
- Each stop can override its time (1.5, 2.5 or 4 s). Each leg can override its time (2, 3, 4, 6 or 8 s). The
  default is "auto".
- The page shows the video length. Above 90 s it warns that the video does not fit a Reel. It does not block.
- Camera: it follows the vehicle with a tilt of 50 degrees. A long leg zooms out to show both ends, then zooms in.

## External services and fallbacks

| Service | Use | When it is called | Fallback |
|---|---|---|---|
| OpenFreeMap (`tiles.openfreemap.org`) | Style, vector tiles, fonts, sprites | Each map view | VersaTiles (`colorful`, `colorful-dark`) |
| VersaTiles (`tiles.versatiles.org`) | Second tile provider | Only when OpenFreeMap fails | Plain background (local style with no network) |
| OSRM (`routing.openstreetmap.de`) | Walk and car routes | New or changed leg only | Soft curve and "~" distance |
| Photon (`photon.komoot.io`) | Place search | Only on text that the user types and confirms | `lat, lon` text or a pin |

Rules:

- Provider choice: probe each style URL with a 4 s timeout. On the map, 6 tile errors move to the next provider.
- A video starts only when the tiles of its first frame load. `prepare(t)` waits at most 15 s for the tiles of a
  frame. If tiles fail during a video, the export starts again from frame 0 with the plain background, so the video
  does not change look in the middle. The page says so (builder call: the export time can double in this rare case).
- The page has a small service status line ("Map: OpenFreeMap", "Routes: 2 approximate", "Search: not reachable").
- All calls are from the browser. The Worker does not call these services. No secret is used.
- All four send CORS headers that allow the page (checked in the mockup). No CSP exists today. If a CSP is added
  later, it must allow these hosts.
- The attribution "© OpenStreetMap contributors, OpenFreeMap" shows on the map and in the outro card of the video.

## Persistence

### Table `journeys` (new migration)

| Column | Type | Note |
|---|---|---|
| `id` | TEXT PRIMARY KEY | Random id from the Worker |
| `owner_email` | TEXT NOT NULL | The creator, lowercase |
| `title` | TEXT NOT NULL | Default from the album names, editable |
| `albums` | TEXT NOT NULL | JSON array of album names, at most 10 |
| `data` | TEXT NOT NULL | JSON: stops, picks, legs with routes, look, time. At most 256 kB |
| `created_at`, `updated_at` | INTEGER | Unix ms |

Index: `idx_journeys_owner ON journeys(owner_email, updated_at DESC)`.

The `data` JSON has a `version: 1` field. A stop stores its kind, name, place (`lat`, `lon`), album, and photo ids
(candidates are not stored, the picks are). A leg stores mode, time, distance, `approx` and the route line.

### Routes (Worker)

| Route | Who | D1 |
|---|---|---|
| `GET /journeys` | Signed-in user: own journeys only, newest first, at most 50 | Index range read, at most 50 rows. No `data` column in the list |
| `GET /journeys/:id` | The creator. Others get 404 | 1 primary-key read |
| `POST /journeys` | A user who can see every listed album | 1 albums read (json_each over the names), 1 insert |
| `PUT /journeys/:id` | The creator. Albums checked as for POST | 1 PK read, 1 albums read, 1 update |
| `DELETE /journeys/:id` | The creator | 1 delete |
| `GET /journeys/photos?albums=` | A user who can see the albums (404 if one is not visible) | See below |
| `PUT /albums/place` | Album owner only (404 no access, 403 viewer) | 1 albums PK read, 1 update |

- All writes use `guardedWrite` and go in the Pages proxy `WRITE_PATHS` (`PUT /journeys/:id`, `POST /journeys`,
  `DELETE /journeys/:id`, `PUT /albums/place`). `GET /journeys*` goes in `ALLOWED_PATHS`.
- Bodies are validated with `zod/mini`. The Worker checks the body size (256 kB) before it parses the JSON.
- Opening a journey also scopes to the viewer (one albums read with json_each). Photo thumbnails keep their own
  access checks.

### An album that is no longer visible (builder call)

- The stored journey does not change. Nothing is deleted, so access that comes back restores all.
- `GET /journeys/:id` returns the hidden album names in `hiddenAlbums`. For the stops of those albums, it removes the
  photo ids (picks of hidden albums), and keeps name, place and legs. Manual stops lose only the hidden picks.
- The editor shows "Album X is no longer visible. Its photos are not shown." The stops and the routes stay, so no
  route call is needed on open.
- `PUT /journeys/:id` checks only the albums that the body adds. The Worker keeps the stored picks of hidden albums:
  it merges them back by stop id before it writes. So an autosave never fails and never loses data.
- The user can remove the hidden album from the journey (an explicit edit).

### Album place (owner edit)

- New column `albums.place` (TEXT, JSON `{ name, lat, lon }`), in an additive migration.
- Like `cover_framing`, it is not in the trigger `COLUMNS` or the `DO UPDATE SET` list, so a refresh keeps it. Add it
  to the owner-edited exceptions in `AGENTS.md` and `docs/agents/albums.md`.
- Only `PUT /albums/place` writes it. A null body value clears it.
- Note: an album row is deleted when its last photo goes. Its place goes with it. This is the same as
  `cover_framing`.

### Saving

- The editor saves 1.5 s after the last change (one PUT). It saves at once before Play or Video, and on page hide.
- A conflict check is not needed: one creator, and the last write wins.

## Photo data route: `GET /journeys/photos?albums=a,b`

- Returns, for each album: photos with `id`, `content_hash`, `date_time`, `latitude`, `longitude`, `place` and the
  combined score, and the album `place` and date.
- It returns all GPS photos of the album (for the stops), and the top 10 photos by score of each no-GPS album.
- Cap: 10 albums. At most 2,000 GPS photos for each album; above that, the route takes every n-th photo in time
  order, so the result stays near 2,000.
- Rows read: about the photo count of the selected albums (through `idx_photos_album`, then a table lookup for the
  coordinates). For 10 albums of 200 photos, about 2,000 rows. This happens on journey creation and when the user
  adds an album, not on each open: the saved journey has its stops and picks.
- Worker CPU: one pass over the rows to map them (no embeddings, no blob decoding). About 1 ms for 2,000 rows
  (estimate).
- The stop clustering runs in the browser, not in the Worker.
- Builder: check the plan with `EXPLAIN QUERY PLAN`. If a large album makes it slow, a covering index
  `(album, latitude, longitude, ...)` is an option, measured first.

## Video export

- A `FrameSource` of 1080 by 1920 uses a second MapLibre map in a hidden container (`preserveDrawingBuffer: true`,
  `interactive: false`).
- `prepare(t)` sets the camera for `t` and waits for the map to finish the tiles of that view (`idle` or the source
  loaded events). It then calls `map.redraw()` (a synchronous draw).
- `draw(t)` copies the map canvas into the 2D frame and draws the route line progress, the vehicle, the stop cards,
  the photos, the distance pill and the title.
- Photos in the cards use the thumbnails, and the originals of the picks (at most 20), loaded in `prepare` as in the
  slideshow.
- Music: the shared tracks, with spans from the journey timeline.
- Intro and outro cards: the PixdeX cards, with the journey title, dates and the map attribution.
- Builder risk: MapLibre draws with `requestAnimationFrame`. The shows rule says that the video loop must run in a
  hidden tab. `map.redraw()` must be checked in a hidden tab. If it does not work there, the page asks the user to
  keep the tab visible, and the docs say so.

## Frontend parts (proposed)

| Path | Task |
|---|---|
| `src/journey/stops.ts` | GPS clustering, cap, album and manual stops, default order. Pure |
| `src/journey/geo.ts` | Distance, great circle and bow, smoothing (simplify, Chaikin). Pure |
| `src/journey/timeline.ts` | Times of intro, stops, legs and outro; pace and overrides; length. Pure |
| `src/journey/services.ts` | Tile provider chain, OSRM, Photon, timeouts, status |
| `src/journey/style.ts` | Night recolour, plain style |
| `src/journey/vehicles.ts` | SVG of the car, SUV, plane and walker, with colours |
| `src/journey/frames.ts` | Frame source for the video |
| `src/components/journey/` | `JourneysPage` (list), `JourneyEditor`, `JourneyStage` (lazy routes) |

Routes: `/journeys` and `/journeys/:id`. The album page gets a "Journey" action that creates a journey with that album.
Back state: the selected stop and the play time in `useHistoryState`.

Pure modules get unit tests (clustering, cap, defaults, smoothing, timeline, flight path). Worker routes get tests
for access (404, 403), size limits and the album place.

## Performance review

| Request | D1 rows | Worker CPU |
|---|---|---|
| `GET /journeys` | At most 50 index rows | Small, no JSON parse |
| `GET /journeys/:id` | 1 PK row + 1 albums read | Parse of at most 256 kB of JSON to drop hidden stops (about 1 ms, estimate) |
| `PUT /journeys/:id` | 1 PK + 1 albums read, 1 row written | zod check of at most 256 kB |
| `GET /journeys/photos` | About the photo count of the albums (2,000 for 10 x 200) | One pass over the rows |
| `PUT /albums/place` | 1 read, 1 write | Small |

- No change to a hot path: search, albums, timeline and the shows do not change.
- The new cost is on the journey page only, which the owner uses a few times a month.
- Writes: one row per debounced save. The 1.5 s debounce keeps this to a few writes per edit session.
- Browser: MapLibre adds about 220 kB gzip on the journey page only. A video loads map tiles (public services) and at
  most 20 originals.
- Measure after the build: `wrangler tail` for CPU of `GET /journeys/photos` with a large album, and
  `EXPLAIN QUERY PLAN` for its query.

## Left to the builder

- Exact component layout inside the editor, following the mockup.
- Exact camera easing and card animation.
- How the GPS row cap (2,000) samples, if a simpler cap works.
- The text of the service status line.
- Docs: a new `docs/agents/journey.md` (feature note, added to the `AGENTS.md` table), a section in
  `docs/shows.md` or a new user guide, and the album place in `docs/agents/albums.md`.
