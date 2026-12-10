# Search by colors: design

Date: 2026-12-10. Status: approved (interactive mockup accepted by the owner).

## Intent

Find photos by their dominant colors, as Google Photos does for "red": the results must look red. A click on a color
swatch in the photo detail panel searches for that color. The search box has a row of color dots, and a typed color
word suggests a color chip.

## Goals

- Each photo has at most 3 dominant colors, each with a share of the photo.
- `colors=red,blue` in the search URL filters to photos that have all the picked colors (AND, at most 3).
- With colors and no text, the results are in order of the share of the first picked color.
- The detail panel shows the stored colors. A click opens `/search?colors=<name>` over all visible photos.
- Each new photo gets its colors at index time (agent and, later, iPhone). A backfill command does the rest.

## Non-goals

- Subject masks (colors of the subject only). The center weight is a cheap stand-in. Revisit if results are weak.
- Free color values (hex picker, "similar to this color"). The 13 names are the only search values.
- A color filter on the timeline. The filter is on search only.
- Counts on the color dots. The list is fixed: it costs no D1 read and leaks nothing.
- Owner edits of colors.
- Changes to `photos.colors` (the vision model's free color words). They stay in FTS as they are.

## Color method (version 1)

The input is the photo thumbnail (400 px long edge), resized to 64 x 64 (fill, aspect ratio not kept), RGB.

1. Convert each pixel to OKLCH.
2. Name the pixel (first rule that applies):
   - L < 0.25: Black.
   - C < 0.035: White if L > 0.9, Black if L < 0.35, else Grey.
   - 30 <= h < 100 and C < 0.13: Beige if L > 0.72, else Brown.
   - h < 12 or h >= 345: Pink if L > 0.68, else Red.
   - Hue sectors: below 45 Red, 75 Orange, 115 Yellow, 170 Green, 215 Teal, 280 Blue, 320 Purple, else Pink.
3. Weight the pixel: `(0.15 + min(1, C / 0.15)^2 * 2) * center`, where
   `center = 1 - 0.5 * min(1, dist / 0.7071)` and `dist` is the distance from the image center (0 to 1 axes).
   Vivid pixels count more than neutral ones, and the center counts more than the edges.
4. The share of a name is its weight over the total weight. Its hex is the weighted mean of its pixels.
5. Keep the names with share >= 10%, biggest first (ties by list order), at most 3. Store the share as a whole
   percent.

A spike on 315 real photos checked this method against two others (area count, vivid weight with 18 RGB names). The
other methods gave almost no Red or Green. The hue method found red clothes, foliage, pools, sky and beach sand plus
red clothes, as the owner expected.

One TypeScript module, `shared/colors.ts`, holds the method and the 13 names. The agent, the Worker (names only) and
the browser import it. The iPhone app has a Swift copy. A golden fixture `shared/colors.golden.json` (pixel arrays and
expected results) keeps the copies in step.

## Storage

Migration `0029_photo_colors.sql` (additive):

```sql
CREATE TABLE photo_colors (photo_id TEXT NOT NULL, color TEXT NOT NULL, hex TEXT NOT NULL, share INTEGER NOT NULL,
  PRIMARY KEY (photo_id, color)) WITHOUT ROWID;
CREATE INDEX idx_photo_colors_color_share ON photo_colors (color, share);
ALTER TABLE photos ADD COLUMN palette_version INTEGER;
```

- A side table, not a JSON column: the filter and the order use the `(color, share)` index, and no row of
  `photos` grows. `color` is the lowercase name.
- No foreign key (as `favorites`): every read joins `photos` and the album scope, so an orphan row has no effect.
- `palette_version` NULL means "colors not computed yet". A photo with no color above 10% still gets the version.
- Only ingest routes write the table.

## Access

The table holds no access data. Scope comes from the photo's album, as for all photo reads:

- Search adds `AND photos.id IN (SELECT photo_id FROM photo_colors WHERE color = ?)` for each color, on top of the
  existing `scopeFor(user, 'photos.album')`.
- The photo detail read uses `photoAccess`, so the colors of a photo that the viewer cannot see give 404.

## Worker

- `GET /search?colors=red,blue`: unknown names are dropped, at most 3 are kept. With colors and no text and no sort
  button, the order is the share of the first color (a correlated read of one row by primary key).
- `GET /photos/:id` returns `palette: [{name, hex, share}]` (one extra read of at most 3 rows by primary key).
- `POST /ingest/photo` takes an optional `palette: {version, colors: [...]}`. Present: replace the rows and set
  the version. Absent: keep what is stored.
- `POST /ingest/colors` sets the palette of up to 100 photos by content hash (batch: delete, insert, stamp).
- `POST /ingest/colors/pending` gives photos with `palette_version IS NULL OR palette_version != ?`, rowid cursor,
  100 a page, optional album.
- `POST /ingest/colors/summary` gives the totals and the pending count for each album.
- `GET /ingest/thumbnail/:contentHash` returns the R2 thumbnail with the ingest token (for the backfill). `/ingest/*`
  stays out of the Pages proxy allowlist. A phone token cannot use the color routes.

## Agent

- Index time: `processFile` computes the palette from the thumbnail buffer it already made, and sends it in the photo
  request. Cost: about 5 ms of CPU for each photo.
- `backfill-colors [--list] [--dry-run] [--album <name>]... [--limit <n>]`: reads the pending pages, downloads each
  thumbnail (8 at a time), computes, and sends batches of 100. Five failures in a row stop the run. Thumbnails only:
  no originals, no Drive login.

## Frontend

- Detail panel: the stored swatches with name and share. A swatch is a link to `/search?colors=<name>`. For a photo
  without a stored palette, the browser computes it from the thumbnail with the same module. These swatches are links too.
- Search box: a "Colors" row of 13 dots under Dates. A toggle makes one URL update. Active colors show as chips with
  a remove button. Typing 3 or more letters that start a color name suggests "Red (color)" next to the people and
  albums. A pick adds the filter. Enter alone stays a text search.
- Each dot has the color name as its accessible name and a tooltip: color is not the only signal.

## Costs (31,430 photos)

- Backfill: about 31.4k R2 Class B reads, about 94k color rows plus 31.4k version stamps written, about 31.4k rows
  read for one pending pass. Worker CPU for each batch is small (validation and 100 small statements). Estimated
  time: 15 to 30 minutes. Run it first with `--limit 500` and check `wrangler d1 insights`.
- Search with one color: an index search on `(color)` builds the IN list (rows read = photos with that color, up to
  about 15% of the library for a common color), plus the usual scope and the page. The order by share reads one
  primary-key row for each candidate. The COUNT reads the same rows again. This is bounded by the color's photo count.
- Photo detail: at most 3 more rows read.
- New photo: at most 3 more rows written.

## Left to the builder

- Exact UI layout inside the existing Search drawer and PhotoTags rows.
- The Swift port can follow in the same branch or in a follow-up. Until it ships, iPhone photos stay pending for
  the backfill.
