# Photo map

Read this note before you change the `/map` page, `GET /map/points`, `GET /map/photos` or `hasGps`.

## Parts

| Part | File |
|---|---|
| `GET /map/points?album=&people=&known=` | `worker/src/routes/map.ts` (`mapPointsSql`) |
| `GET /map/photos?ids=a,b` | `worker/src/routes/map.ts` |
| GPS filter, people and scope SQL | `worker/src/db/photoFilters.ts` (`WITH_GPS_SQL`) |
| `hasGps` in `GET /albums/contents` | `worker/src/routes/album-contents.ts` |
| Point helpers, `at=` format, constants | `src/map/points.ts` |
| URL state | `src/hooks/useMapParams.ts` |
| Page, area grid, map | `src/components/map/` (`MapPage`, `AreaGrid`, `PhotoMap`) |
| Album menu item "Map" | `src/components/slideshow/SlideshowMenu.tsx` |

## Rules

- Scope both routes to the viewer. A photo in an album that the viewer cannot see is never sent.
- A photo has GPS only by `WITH_GPS_SQL`: both values set, and not `0,0`. Use it in every map query.
- Keep the `WHERE` of `idx_photos_gps_album` (migration `0031`) the same as `WITH_GPS_SQL`. Else SQLite does not use it.
- The map has no date filter. Dates belong to the Timeline.
- Pins show counts, not thumbnails. Thumbnails for a whole area would cost one request for each pin.
- Load MapLibre only in lazy routes. The main chunk must not hold it.
- MapLibre 6 is ESM only. Import `* as maplibregl`, and import `src/map/maplibreWorker.ts` before the first map.
- `/map/points` and `/map/photos` are on the proxy allowlist with no edge cache. Points change with each ingest.
- `hasGps` is optional in the frontend type. Pages and the Worker do not deploy at the same moment.

## Behaviour

### Points

- One request gives `[id, lat, lon]` for every GPS photo that matches the filters, best combined score first.
- Values have 5 decimals (about 1 m). At most `MAP_POINT_CAP` (50,000). Over the cap, `truncated` is `true` and the
  page says "Showing the best 50,000 photos".
- `album=@favourites` works as on other routes (`albumPick`).
- The browser keeps the points for 5 minutes (`staleTime`).

### Area grid

- On each `moveend`, the browser finds the points in view (`idsInBounds`). A view across the 180th meridian works.
- `/map/photos` takes 1 to 60 IDs (`MAP_PAGE`) and keeps their order. Other values give 400.
- The grid query key holds the IDs. A late answer for an old area never shows in the grid of a new area.

### URL

- `at=lat,lon,zoom` keeps the camera. A move replaces the history entry.
- A filter change pushes one entry and drops `at`, so the map fits the new points.
- A bad `at` value is ignored. The map then fits all points.

### Layers

- `heat` (heatmap) fades out between zoom 9 and 12. `pins` (clusters) start at zoom 10 (`PIN_ZOOM`).
- A pin click zooms in by 2.
- `pin-count` needs glyphs. On the plain fallback style, pins show with no count.

## Costs

Measured on production D1 on 2026-12-10: 32,745 photos, 2,441 with GPS. The first row was measured before `0031`.

| Request | Cost |
|---|---|
| `/map/points`, owner, no filter | 1 statement, 36,070 rows read, 90 ms D1 time, 2,441 points, about 144 KB JSON before gzip |
| `/map/points` after `0031` | Only the GPS photos of each visible album (`idx_photos_gps_album`): about 2,441 photo rows. Not measured yet |
| `/map/points` with `album=` | Only that album's GPS photos (`idx_photos_gps_album`) |
| `/map/photos` | 1 statement, 60 primary-key reads at most, 0 written |
| `hasGps` | 1 more statement in the `/albums/contents` batch. A covering read of `idx_photos_gps_album`: no photo rows, at most 1 index entry |
| `idx_photos_gps_album` | One entry for each GPS photo (2,441). A photo write changes it only if the photo has GPS |
| `MapPage` chunk | 14.8 KB (5.7 KB gzip). MapLibre is the shared lazy chunk of journeys (275 KB gzip) |

- To measure after the deploy: `wrangler d1 execute` with the points query prints `rows_read`.
- Worker CPU: one JSON encode of the points. At the 50,000 cap it is about 3 MB. Not measured on the Worker.
- `worker/test/query-plans.test.ts` pins `idx_photos_gps_album` for the points query and `hasGps`.
