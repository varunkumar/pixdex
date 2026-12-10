# Photo map design

Date: 2026-12-10. Status: draft, for owner approval.

## Intent

The owner wants to find photos by place on a map, as the Google Photos map does. A heatmap shows where the photos
are. A grid next to the map shows the photos in the visible area. The page is for exploring in the app. It is not a
video and it has no time axis.

It reuses the map parts of [journeys](../../agents/journey.md) (MapLibre and the public tile services), but it is a
separate page. It does not change journeys.

## Goals

- A new page `/map`. It shows the GPS photos that the viewer can see as a heatmap.
- A grid next to the map shows the photos inside the visible map area, with a count. A pan or a zoom updates the
  grid and the count at once, with no request to the Worker for the points.
- At close zoom (zoom 10 or more), count pins show: a round badge with the count, no photo (owner's choice). The
  grid next to the map shows the photos. Select a pin to zoom in to it (or, at the maximum cluster zoom, to filter the grid to its photos).
- The page has the same filters as the Timeline filter bar: `album`, `people`, `known`. They are in the URL. There is
  no date filter: the owner asked for no time aspect (my call, from that answer).
- The album page gets a **Map** link. It opens `/map?album=<name>`. The link shows only when the album has GPS
  photos.
- Select a photo in the grid to open it, as in the other grids.
- Desktop: the grid is at the right of the map. Phone: the grid is in a bottom sheet over the map.

## Non-goals

- No time axis, scrubber or playback.
- No place search box in the first version.
- No editing of photo locations. Photos with no GPS do not show. Album places (`albums.place`) do not show.
- No new data from the agent. The page uses `photos.latitude` and `photos.longitude` as they are.

## Anti-goals

- A viewer must never see a point, a count or a photo of an album that they cannot see. A point leaks a place even
  with no thumbnail.
- A pan or a zoom must not send a request for the points. The page must not feel slower than Google Photos.
- The page must not load MapLibre on other pages. The main bundle must not grow.
- Photo data and thumbnails must not go to a map service. Only tile requests (which hold the map area) go to them.

## Constraints

- Production has about 30,000 photos (2026-12-10). The number with GPS is not known. Measure it before the build
  (see "Costs").
- There is no index on `latitude` or `longitude`.
- GPS `0, 0` means no fix (see `worker/src/insights/places.ts`, `WITH_GPS`). Skip these points.
- The Worker is on the paid plan, but the owner wants low D1 reads. The AGENTS.md performance review applies.
- `worker/` uses `zod/mini`.
- New Worker read paths must go in the Pages proxy allowlist (`functions/api/[[path]].ts`).

## Approaches

| Approach | How | Trade-off |
|---|---|---|
| 1. One points request, the browser does the rest (chosen) | The Worker sends `[id, lat, lon]` for each visible GPS photo for the filter set. The browser draws the heatmap and pins, and finds the photos in view. Grid details come from a "photos by IDs" route in pages. | One read of the filtered GPS photos for each page load or filter change. Pans are free. About 200 kB of JSON for 10,000 points (about 60 kB gzip). |
| 2. The Worker groups for each map move | New index on GPS columns. Each move returns cell counts and a grid page. | Less data to the browser. More D1 reads: a world-zoom move reads all GPS photos again. Slower pans. |
| 3. Cell table kept by triggers | A table of counts for each cell and zoom. | Cheap reads. More cost at each ingest. Hard to scope for each viewer and filter. |

The owner chose approach 1. Move to approach 2 only if the GPS photo count goes above about 200,000.

## Design

### Worker

`GET /map/points` (new file `worker/src/routes/map.ts`).

- Query: the Timeline filters `album`, `people`, `known`. Reuse the Timeline filter parsing and
  `scopeFor` (`worker/src/routes/timeline.ts`, `worker/src/db/visibility.ts`). Builder's call: move the shared
  `scopeSql` and `filtersOf` into a shared module if that is cleaner than an import from the route file.
- Bad filter values give 400, as on `/timeline`.
- SQL: `SELECT id, latitude, longitude FROM photos WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND NOT
  (latitude = 0 AND longitude = 0)` plus the scope and filters. Sort by combined score (`COMBINED_SCORE_SQL`),
  best first, so that the browser can show the best photos first with no extra data.
- Response: `{ points: [[id, lat, lon], ...] }`. Round lat and lon to 5 decimals (about 1 m) to keep the JSON small.
  Builder's call: a flat array (`[id, lat, lon, id, lat, lon, ...]`) is fine if it is smaller.
- No cache header change. The Pages proxy (`cacheControlFor` in `functions/api/[[path]].ts`) sends
  `private, no-cache` for this path, and the proxy is not changed. The browser keeps the points in the React Query
  cache (`staleTime` 5 minutes, key = the filter set), so Back and a return to the page in the same visit do not
  read again (my call).
- Cap: 50,000 points. Above the cap, return the best 50,000 and `truncated: true`. The page then says "Showing the
  best 50,000 photos".

`GET /map/photos?ids=...` (same file).

- Returns `{ photos: SerializedPhoto[] }` for at most 60 IDs (one grid page), in the order of the IDs. Use
  `serializePhoto` with `canEditFor`, as Timeline does.
- Scope the read with `scopeFor`. An ID that the viewer cannot see is dropped, not an error.
- Use one statement with `json_each` for the IDs. No N+1.

Add `/^map\/points$/` and `/^map\/photos$/` to `ALLOWED_PATHS`. Do not use `photos/...` paths: `photos/:id` already
matches them.

### Album page link

- The album page needs to know if the album has GPS photos. Builder's call: add a `hasGps` flag to the existing
  album read only if it is cheap (an `EXISTS` on `idx_photos_album`). Else show the link always, and the map page
  says "No photos with a location" for an album with none.

### Frontend

- New lazy route `/map` in `src/App.tsx` (`src/components/map/MapPage.tsx`). Load `maplibre-gl` only in this chunk.
- Add **Map** to the main navigation, next to Timeline.
- Reuse the journey tile chain (`src/journey/services.ts`, `style.ts`: OpenFreeMap, VersaTiles, plain style). Use the
  light style. If it is cleaner, move the shared parts to a common module, but do not change journey behaviour.
- Filters: reuse the Timeline filter bar (album `Select` and `PeopleFilter`), with the same URL parameters. One pick makes
  one URL update.
- The map view (center and zoom) goes in the URL (`at=lat,lon,zoom`) with a replace navigation on `moveend`, so Back
  and a shared link restore the view. With no `at`, fit the map to all points.
- Heatmap: a MapLibre `heatmap` layer on a GeoJSON source of the points. It fades out at zoom 10 to 12.
- Pins: a second GeoJSON source with `cluster: true`. From zoom 10, draw a round count badge for each cluster (a
  single photo shows 1). Use `circle` and `symbol` layers, not HTML markers, so 200 or more pins stay smooth. Pins
  carry no thumbnail: thumbnails load by content hash, and the points have only `[id, lat, lon]`. The owner chose
  this over a larger points list or a read for each pan.
- Grid: on `moveend`, filter the points in the map bounds in the browser (they are already in score order). Show
  "N photos in this area". Load the first 60 with `GET /map/photos`, and the next 60 on scroll. Use `PhotoGrid`.
  Cancel an older request when the map moves again.
- Phone: the grid is a bottom sheet with a handle. Closed, it shows the count and one row of thumbnails.
- Empty states: "No photos with a location" (no points at all), and "No photos in this area" (none in the bounds).
- Map service failure: the plain style, as in journeys. The grid still works.
- The page keeps the grid scroll position in `useHistoryState` for Back.

### Mock data

Add GPS values to the photos in `dev/mockApi.ts` and the two new routes, so `PIXDEX_MOCK=1 npm run dev` shows the map.

## Costs

| Request | D1 rows | Worker CPU |
|---|---|---|
| `GET /map/points` (no filter) | All photos the viewer can see that pass the scope (the WHERE on GPS is not indexed) | One pass over the rows, plus JSON of the points |
| `GET /map/points?album=` | The album's photos (`idx_photos_album`) | Small |
| `GET /map/photos` | At most 60 primary-key rows | Small |
| A pan or a zoom | 0 | 0 |

- Before the build, measure on production D1: the count of GPS photos, and the rows read and the time of the points
  query. If the unfiltered read is too high, add a partial index (for example on `photos(id) WHERE latitude IS NOT
  NULL`) in a new numbered migration, with `EXPLAIN QUERY PLAN` before and after.
- A reload reads again (the proxy sends `no-cache`). In one visit, the React Query cache prevents a second read for
  the same filter set for 5 minutes.
- No hot path changes. Search, Timeline, albums and journeys get no new reads, except the optional album `hasGps`
  check.
- Browser: the map chunk is about the size of the journey chunk (MapLibre, about 300 kB gzip). It loads only on `/map`.

## Docs to update in the same change

- New `docs/agents/map.md` and a row in the AGENTS.md "Feature notes" table (a new area).
- A section in `docs/browsing.md` for users, with a screenshot of dummy data.
- `docs/agents/albums.md` for the album page link.

## Left to the builder

- Where the shared filter and map service code lives.
- The exact sheet behaviour on a phone, inside the rules above.
