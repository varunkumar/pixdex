# Albums: cover banner, People and Species tabs

Read this note before you change the album page, the cover banner, framing, album tabs, `/albums/contents`,
`/albums/carousel`, `species=` or "Go to album".

## Go to album

- Parts: `components/AlbumJump.tsx` and `services/recentAlbums.ts`.
- The header popover and the phone drawer share `AlbumJump`. It loads `['album-names']` only when it opens.
- In the drawer, the box is closed until the user selects the arrow. The burger resets it.
- Its `Combobox` store is always `opened`, else Mantine ignores Enter and the arrow keys. So it handles Escape itself.

## Slideshow menu and pick mode

- `SlideshowMenu` shows with 1 photo or more. "Play all photos" opens the carousel ([shows](shows.md)).
- "Create slideshow" needs WebGPU and `MIN_SLIDESHOW_PHOTOS` (4). Owners and viewers see it.
- "Map" shows only when `/albums/contents` gives `hasGps: true`. It opens `/map?album=` ([map](map.md)).
- Pick mode is `pick=1` in the URL, so pages, filters and Back keep it. It waits for `/me`.
- The picks are in the browser only (`src/slideshow/picks.ts`, key `pixdex.slideshow.picks`), for each viewer and
  album. A failed storage keeps them in memory. At most 20 (`MAX_PICKS`).
- A pick is a photo id and its thumbnail hash. A photo with no thumbnail cannot be picked.
- In pick mode a tile is a button, not a link, and shows no cover control. A full list leaves other tiles inert.
- `PickBar` shows Play at 4 picks. Play opens the [slideshow](slideshow.md).
- Pick mode adds no request, no Worker CPU and no D1 read.

## Parts

| Area | Files |
|---|---|
| Banner | `src/components/AlbumHero.tsx`, `HeroFraming.tsx`, styles `pdx-hero*` |
| Banner storage | `src/services/heroImage.ts`, `heroStore.ts`, `framing.ts` |
| Tabs and filter | `src/components/AlbumPhotos.tsx`, `AlbumTiles.tsx`, `AlbumFilterChip.tsx`, `src/services/albumFilter.ts` |
| `PUT /albums/framing` | `worker/src/routes/framing.ts`, `worker/src/db/framing.ts` |
| `PUT /albums/place` | `worker/src/routes/album-place.ts`. Used by [journeys](journey.md) |
| `GET /albums/contents` | `worker/src/routes/album-contents.ts` |
| `GET /albums/carousel` | `worker/src/routes/carousel.ts` |
| `species=` on `GET /search` | `worker/src/db/species.ts` (`speciesFilterSql`) |

## Rules

- Favourites is a virtual album with the name `@favourites`. Read [favourites](favourites.md) before you change an album route.
- The Worker stores and serves no banner image. The browser keeps the original.
- Only the owner changes framing (`guardedWrite`). Only `PUT /albums/framing` writes `albums.cover_framing`.
- Person names in `/albums/contents` come only from `PERSON_NAME_SQL`. Never select `p.name` raw.
- Both routes are read-only, except `PUT /albums/framing`.
- `albums.place` (migration `0030`) is JSON `{ name, lat, lon }`, owner-edited like `cover_framing`. The triggers
  do not name it, so a refresh keeps it. It goes with the album row. Only `PUT /albums/place` writes it; null clears it.
- The album page has one filter at a time. Precedence is people, then known, then species.

## Behaviour

### Banner

- The banner shows when the album summary has a `coverThumbnailUrl`: 340 px high, 220 px below 576 px.
- It shows the name and `photoCount`. Without a cover thumbnail, the old header stays.
- A blurred thumbnail shows until the original does. Without an original, it stays, with no error text.
- The image is the original file as served: no resize, no re-encoding, no size limit.

### Banner storage

- IndexedDB database `pixdex`, store `heroes`, key: album name. One record for each album.
- Record: `{ album, contentHash, status, image?, updatedAt }`.
- The query is `['album-hero', name, hash]`: `staleTime` Infinity, `gcTime` 0, `retry: false`.
- Each IndexedDB operation has a 3 s limit. A failed, full or cleared store only means that the browser fetches again.
- A new fetch is one `GET /api/originals/:coverId` with `cache: 'no-store'`, for owners and viewers.

| Record | Result |
|---|---|
| `ready` for this cover | Show it. No request |
| `unavailable` | Try again on each album page visit. Causes: network error, non-OK status, not `image/*`, 30 s with no byte |
| `undecodable` (for example HEIC in Chrome) | Do not try again until the cover changes |
| None, or another cover | Fetch |

- A stored image that the banner cannot show becomes `unavailable` (`markHeroUnavailable`).
- Storage grows by about one original for each album that a person visits. Old album names are not cleared.
- A stored copy stays after access is removed, but the album page that shows it no longer loads.

### Framing

- Only the owner sees "Reposition", after the sharp image shows. `FramingSurface` and `FramingToolbar` also serve the
  species cover ([species](species.md)), for any viewer.
- Drag, pinch, slider (1x to 3x), arrows (1%, 10% with Shift), `+`, `-`, "Reset", "Cancel", "Save".
- A failed save stays in edit mode. A 409 also refreshes `['album-summary', album]`.
- Framing is `{ x, y, zoom }`, x and y 0 to 100. `frameStyle` renders it with CSS, on the thumbnail also.
- `albums.cover_framing` (migration `0022_album_framing.sql`) is JSON `{ hash, x, y, zoom }`. NULL is centre at 1x.
- It applies only while `hash` is the current cover. A new cover shows centred. The old cover gets it back.
- It is lost if the album becomes empty and its row is removed.
- `PUT /albums/framing` body `{ album, contentHash, x, y, zoom }`: 400 invalid, 404 not visible, 403 viewer,
  409 not the current cover (checked in the `UPDATE`).
- The paged `GET /albums` returns `coverFraming` or `null` to owners and viewers.

### Tabs

- Tabs are Photos, People and Species. The last two show only if the album has entries.
- `tab=people|species` in the URL. Only the active panel is mounted.
- A tile sets one filter (`people`, `known` or `species`), returns to Photos and resets the page.
- The photo grid uses `GET /search` with `album` and the filter.
- A chip shows and clears the filter. For an own person or an album species, it
  also links to "View all photos of <name>".
- Empty result: "No photos in this album match this filter."
- Species colour is `SPECIES_COLOR`, beside own (blue), known (violet) and album (teal).

### `GET /albums/contents?name=`

Returns `{ people, known, species, hasGps }` for one album that the viewer can see. `hasGps` is `true` if a photo
of the album has GPS.

| List | Item fields |
|---|---|
| `people` | `id`, `name`, `canEdit`, `photoCount`, `cover` |
| `known` | `id`, `name`, `photoCount`, `cover` |
| `species` | `scientific`, `common`, `photoCount`, `coverPhotoId`, `thumbnailUrl` |

- 400 without `name`. 404 for an album that the viewer cannot see. The name is not trimmed.
- Each list has 200 items at most (`MAX_TILES`), sorted by `photoCount`, then name, then id.
- `photoCount` is distinct photos. People count only `auto` and `confirmed` faces.
- A person that the viewer does not own shows the viewer's label, or `null` ("Unnamed").
- Face covers come from a window function. The species cover is the photo with the best score.
- Species tiles read `species_photos` (the effective species, with the owner's override) with score 0.9 or more
  (`LIST_MIN_SCORE`), like the Species page. Do not read `photos.species` here.
- The query key is `['album-contents', name]`, stale time 5 minutes.

### `GET /albums/carousel?name=&after=`

Returns `{ total, photos: [{ id, hash }], next }`: 500 photos at most, for an album that the viewer can see.

- Order: dated photos oldest first, then `date_time` NULL, then `date_time` empty, each by id.
- `next` is a cursor (`0|<date>|<id>`, `1||<id>`, `2||<id>`) or null at the end. A bad cursor gives 400.
- It has no filter, names, paths or dates. SQL builds the list. Do not add a loop over photos in the Worker.
- It uses `idx_photos_album_order` (migration `0027_album_order.sql`) with `INDEXED BY`. The index is partial
  (`content_hash > ''`), so that other album queries keep their covering index. Keep that term in the query.
- Do not add `date_time > ''` to the dated part: SQLite then starts the range there, not at the cursor.

### `species=<scientific name>`

- The name is bound, 200 characters at most. A blank value is ignored.
- It reads `species_photos` (the effective species, with the owner's override), not the JSON.
  It keeps only score 0.9 or more (`LIST_MIN_SCORE`), so the photos match the species count.
- It combines with `album` and other filters with AND, and counts as a filter for the unfiltered-total shortcut.

## Costs

Not measured on real D1. Measure with `wrangler tail` and `wrangler d1 insights`.

| Action | Cost |
|---|---|
| Stored banner | No request |
| New banner | One original view: access check (about 2 rows), one Drive call for a Drive photo. No Worker image bytes, no R2 |
| `GET /albums` | One more column, no more rows, one small JSON parse for each framed album (48 at most) |
| Save framing | 1 `albums` primary-key read, 1 row written |
| `/albums/contents` | One `DB.batch` of 7 statements, 0 written, cached 5 minutes in the browser |
| `/albums/carousel` page | 1 album row and about 1,500 rows read (16,000 photos, local D1), 0 written |
| `species=` filter | One `species_photos` index range plus the album's photo rows (rows and `COUNT`) |

- `/albums/contents` reads the album's photos (`idx_photos_album_cover`) and its faces about 4 times
  (`idx_faces_photo_id`), plus one pass over photo rows for species.
- The label probe runs once for each people row and cover (400 at most), not once for each face.
- `worker/test/query-plans.test.ts` shows no scan of `photos` or `faces`.
- Worker CPU maps at most 200 tiles for each list and 400 cover rows.
- Worst case to measure: an album with thousands of faces.
