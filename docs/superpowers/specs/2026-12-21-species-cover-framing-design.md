# Species cover framing: design

## Intent

A viewer can drag and zoom the cover photo of a species. This works like "Reposition" on an album banner.
The reason: the centred crop often cuts the animal.

## Goals

- Any viewer repositions their own cover of a species. The cover is a display choice, so it has no owner check.
- The editor uses the original photo. The small covers use the thumbnail with the saved framing.
- A landscape and a portrait photo share one square frame. The drag moves along the long side. Zoom frees both axes.

## Non-goals

- No frame shapes other than square. No different default for portrait photos.
- No change to the album banner.

## Approaches

1. Thumbnail only. It is cheap, but the editor is soft at high zoom.
2. Original in the editor only (selected). The browser keeps it in IndexedDB. Cost: one original for each species
   that the viewer repositions.
3. Original for all covers. It costs one original for each species that the viewer visits. Rejected.

## Design

- Migration `0034_species_cover_framing.sql`: `ALTER TABLE species_covers ADD COLUMN framing TEXT` (JSON `{ x, y, zoom }`,
  NULL is centre at 1x). Mirror it in `worker/migrations/index.ts`. Do not change the `0033` file.
- `PUT /species/:name/cover/framing`, body `{ photoId, x, y, zoom }`. 400 invalid. 404 if the photo is not visible or
  does not have the species. It upserts the viewer's `species_covers` row: the cover becomes `photoId` and keeps the
  framing. A viewer with the default cover has no row, so the save pins that cover. There is no 409: the framing
  belongs to the row's photo.
- `PUT /species/:name/cover` keeps the framing only if the photo stays the same. A new photo clears it.
- `GET /species` and `GET /species/:name` return `cover.framing` (`{ x, y, zoom }` or null). `viewerCovers` already
  reads the row, so it reads no extra row. The cached list holds only default covers, so a save shows at once.
- The Pages proxy allowlist (`functions/api/[[path]].ts`) gets the new `PUT` path. The dev mock API handles it too.
- Client: `SpeciesCover` shows the thumbnail with `frameStyle`. It is used on `SpeciesCard` and the page header.
  "Reposition" opens the editor with `FramingSurface` and `FramingToolbar`.
- The original loads when the user selects "Reposition". `loadHero` and the `heroes` store keep it with the key
  `species:<scientific>`. If the original is not available, the editor uses the thumbnail.
- Docs: `docs/agents/species.md`, `docs/agents/albums.md` (framing section: the shared editor), the guide `docs/browsing.md`
  if it names covers.

## Performance

- Worker CPU: one small JSON parse for each cover on a list page (48 at most). No loop over table size.
- D1: no extra rows read on `GET /species` or `GET /species/:name`. A save reads 1 row and writes 1 row. A new cover
  writes the same 1 row. No new index, no scan.
- Browser: one original in IndexedDB for each repositioned species. Not measured.

## Left to the builder

- Names of the components and the mock API in `dev/mockApi.ts`.
- Tests: the Worker route, the cover reset, the editor, and the card.
