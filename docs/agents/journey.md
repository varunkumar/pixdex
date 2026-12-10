# Agent: album journey

Read this file before you change journeys, the album place or the public map services. Read [shows](shows.md) for the
music and the video exporter. The core rules are in [`AGENTS.md`](../../AGENTS.md). Design:
[album journey](../superpowers/specs/2026-12-10-album-journey-design.md).

## Parts

| File or route | Task |
|---|---|
| `src/journey/stops.ts` | GPS stops in time order, album stops, cap of 10, spare spots, new legs. Pure |
| `src/journey/geo.ts` | Distance, default mode, flight arc, approximate line, smoothing. Pure |
| `src/journey/timeline.ts` | Times of the cards, stops and legs; pace, overrides, music spans. Pure |
| `src/journey/camera.ts`, `overlay.ts`, `images.ts` | Camera of a time, the overlay drawing, vehicle and photo images |
| `src/journey/services.ts`, `style.ts` | Tile provider chain, OSRM, Photon, timeouts, plain and night styles |
| `src/journey/frames.ts` | `createJourneyFrames`: the video frame source with an offscreen map |
| `src/journey/useJourney.ts`, `edit.ts` | Load and autosave; pure stop, leg, pick and card edits |
| `src/journey/music.ts` | The video music, composed in the background before the download |
| `src/components/journey/` | Page, editor, stage and player bar, `StopList`, `CardRow`, `AlbumPicker`, `AddStopMenu`, `PhotoLightbox`, `AlbumPhotos` |
| `GET /journeys`, `POST /journeys` | `worker/src/routes/journeys.ts`, `worker/src/db/journeys.ts` |
| `GET`, `PUT`, `DELETE /journeys/:id` | Same files |
| `GET /journeys/photos?albums=` | Same files. One `albums=` parameter for each album |
| `PUT /albums/place` | `worker/src/routes/album-place.ts` |
| Tables | `journeys`, `albums.place` (migration `0030_journeys.sql`) |

## Rules

- A journey belongs to its creator. Another user gets 404 for it. Every album of a journey must be visible on write.
- Writes use `guardedWrite`. Only `PUT /albums/place` writes `albums.place`, for the album owner (403 for a viewer).
- The Worker does not call a map, route or search service. Only the browser does. No secret goes to them.
- Each public service has a fallback. A failed service never blocks an edit, a save or a video.
- The screen and the video draw through one overlay (`buildOverlay`, `drawOverlay`). Do not add map layers for these.
- Limits: 10 albums, 2 photos for each stop, 256 kB of `data`. The Worker checks the size before it parses.
- The video takes 10 stops at most. `capStops` joins a GPS stop with the next stop of the same album, also across
  other stops. An album added at 10 stops gives 11 stops at most. The Worker stores 20. Autosave keeps the extra stops
  until the owner removes stops.
- `prepare` puts the journey in one longitude space (`nearLon`), so a leg across 180 keeps the camera on the line.
- `GET /journeys/photos` is the one approved server pick of photos (top 10 by combined score). See
  [slideshow](slideshow.md). It runs on create and on "add album" only, not on each open.
- `?albums=` repeats, one name each. Do not use a comma list: album names can hold commas.
- Load `maplibre-gl` only in the lazy journey routes.

## Behaviour

### Stops and legs

- A GPS album gives one stop for each cluster. The radius is 4% of the album spread, from 25 m to 25 km.
- An album with no GPS gives one album stop at `albums.place`. A stop with no place shows "needs a place".
- A manual stop has a name, a place and picks from any journey album.
- Default mode: walk below 2 km, car up to 300 km, else flight. The user can change it for each leg, also to train.
- A train leg is `approxLine`, straight distance, `approx: false`: no public rail router, so no call and no retry.
  `look.colors.train` is optional (older journeys); `trainColor` gives the default.
- Walk and car legs ask OSRM for a route, then smooth it. A flight is a great-circle arc. No route call.
- A route failure gives a soft curve and a "~" distance. The editor tries it again after 30 s, 2 min and 10 min
  (`ROUTE_RETRY_AFTER`). There is no button. Each leg has these 3 tries, also when other legs change.
- `buildStops` puts the GPS stops of all albums in time order. An album stop goes at the album date. No time goes last.
- "Add stop" lists `spareSpots`: the GPS clusters that are not in the journey.
- `addSpot` and `addAlbum` put new stops before the first stop with a later known time. Old stops do not move.
- A third pick replaces the second pick.
- The strip offers `candidates` (10 at most). "All photos of the album" (`AlbumPhotos`) pages the whole album with
  `GET /albums/carousel` (500 a page, time order). A manual stop uses its "Photos from" album. A pick sends its
  thumbnail URL to the editor (`onPhotos`).

### Cards and map

- `data.cards` (optional) holds the opening and closing cards: `on`, `text`, `sub`, `stats`, `seconds`, `photoId`.
  A journey saved without it uses `DEFAULT_CARDS`. Null text or sub gives the default text.
- The credit is on the closing card. When that card is off, the overlay draws the credit in a corner.
- Pins carry the stop number. A stop with no place has no pin. Future stops are grey. The current pin hops, except
  with reduced motion.
- `clipLine` cuts each route at the camera near plane. Points behind the camera made the random red lines.

### Public services

| Service | Use | Fallback |
|---|---|---|
| OpenFreeMap | Style, tiles, fonts | VersaTiles |
| VersaTiles | Second tile provider | Plain style (no network) |
| OSRM (`routing.openstreetmap.de`) | Walk and car routes, 10 s timeout, 2 retries | Approximate line |
| Photon (`photon.komoot.io`) | Place search, on confirm only | `lat, lon` text or "Drop a pin" |

- `pickStyle` probes each style URL with a 4 s timeout. A status line shows the provider and the route state.
- Places and routes of a journey go to these hosts. The photos do not.

### Saving

- The editor saves 1.5 s after the last change, and at once before Play and Video. The last write wins.
- An album that the user can no longer see stays in the journey. `GET /journeys/:id` drops its picks and names it in
  `hiddenAlbums`. `PUT` merges the stored picks back, so an autosave never loses them.

### Video

- `JourneyVideo` uses `useShowExport` with `TALL_CHOICES` (1080 x 1920, H.264). It hides without an encoder and
  above 10 stops.
- `withCards` adds the PixdeX card (`CARD_MS`) at each end, outside the journey's own cards. The preview has no
  PixdeX cards. `musicSpans(timeline, CARD_MS)` gives the cards to the first and the last music part. The video time
  panel adds the cards to the timeline.
- The preview plays the music. `music.ts` composes the video sound 1.5 s after the last change and keeps one (about
  23 MB for 60 s). A new sound or a closed editor stops an old composition, but not one that a download waits for.
  Without a Web Worker, the download composes it.
- The offscreen map is 360 x 640 CSS px with `pixelRatio` 3, so labels match the stage.
- `prepare(t)` moves the camera, calls `map.redraw()`, and waits for the tiles (events and a 500 ms poll), 15 s at most.
- A tile timeout throws `TilesFailed`. The page then makes the video again from frame 0 on the plain style, and stays
  on it for the visit. `useShowExport` hides the error, so a `prepare` wrapper sets the retry flag.
- Originals of the picks load 2 at a time, at most 20, as 720 px copies. A failed original keeps the thumbnail.
- The music choice is not saved.
- Hidden tab: not tested. The video loop uses map events and a 500 ms timer, and a browser slows timers in a
  hidden tab. Keep the tab visible until the video is done.

## Costs

| Request | D1 rows | Worker CPU |
|---|---|---|
| `GET /journeys` | At most 50 rows (`idx_journeys_owner`) | Small, no `data` column |
| `GET /journeys/:id` | 1 primary-key row, 1 albums read | Parse of at most 256 kB of JSON |
| `POST`, `PUT /journeys/:id` | 1 albums read (+1 primary-key read for `PUT`), 1 row written | zod check of at most 256 kB |
| `DELETE /journeys/:id` | 1 row written | Small |
| `GET /journeys/photos` | The GPS photos of the albums (at most 2,000 each) + 10 per album | One pass over the rows |
| `PUT /albums/place` | 1 read, 1 write | Small |

- `EXPLAIN QUERY PLAN` (local D1, 2026-12-10): the photo queries search `idx_photos_album`, the list searches
  `idx_journeys_owner`, the albums read uses the primary key.
- Not measured: Worker CPU of `GET /journeys/photos` on a large album. Use `wrangler tail` on the live Worker.
- No hot path changes. Search, albums, timeline and the shows have no new reads.
- Cards: a few fields in `data`, inside the 256 kB limit. No new table or query.
- "All photos of the album": no new route or query. Each page is one `/albums/carousel` request (see
  [albums](albums.md) costs), only when the user opens the grid or selects "Show more". Cached 5 minutes.
- Train: no request and no D1 change. One more vehicle image in the browser.
- Browser: the journey chunk is 1,105 kB (300 kB gzip) with MapLibre (build of 2026-12-10). A video loads map tiles
  and at most 20 originals.
- Mock video (2026-12-10, Chrome on a Mac, 2 stops, 409 km flight): 17.8 s of 1080 x 1920 MP4, 22 MB, made in 14 s.
