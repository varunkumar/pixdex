# Agent: dominant colors and color search

Read this file before you change the color method, `photo_colors`, `colors=`, the color routes or the color UI.
The core rules are in [`AGENTS.md`](../../AGENTS.md). The design record is
[`2026-12-10-color-search-design.md`](../superpowers/specs/2026-12-10-color-search-design.md).

## Parts

| Part | Contents |
|---|---|
| `shared/colors.ts` | The method, the 13 names, `PALETTE_VERSION`. The agent, the Worker (names) and the browser import it |
| `shared/colors.golden.json` | Pixel cases and expected palettes. `shared/colors.test.ts` and the iPhone `PaletteTests` run them |
| `ios/PixdeX/Sources/Pipeline/Palette.swift` | Swift copy of `paletteFromRgb` |
| `agent/src/colors.ts` | `paletteFromImage`: thumbnail JPEG, 64 x 64 fill, then the shared method |
| `agent/src/backfillColors.ts`, `colorsCli.ts` | `backfill-colors` |
| Migration `0029_photo_colors.sql` | `photo_colors(photo_id, color, hex, share)`, `idx_photo_colors_color_share`, `photos.palette_version` |
| `worker/src/db/colors.ts` | Schemas, `parseColors`, the set-based replace statements |
| `worker/src/routes/ingest-colors.ts` | `POST /ingest/colors`, `/ingest/colors/pending`, `/ingest/colors/summary` |
| `GET /ingest/thumbnail/:contentHash` | R2 thumbnail with the ingest token, for the backfill |
| `src/services/colorParam.ts`, `src/components/ColorDots.tsx` | `colors=` parse, the dot samples, the dot row |

## Rules

- Change the method in `shared/colors.ts` and `Palette.swift` together. Regenerate the golden file and check it by eye.
- A method change raises `PALETTE_VERSION` (both copies). Old photos then become pending for `backfill-colors`.
- Always compute from the thumbnail JPEG, never the original. The reason: every source then gives the same palette.
- Only ingest routes write `photo_colors` and `palette_version`. Owners cannot edit colors.
- Color routes need the ingest token. The phone token gets 401 (they are not in `PHONE_ROUTES`).
- Every color read joins `photos` and its album scope. The table has no access data and no foreign key.
- `photos.colors` (the vision model's color words) is a different field. It stays in FTS. Do not mix the two.

## Behaviour

### Method (version 1)

- 64 x 64 sample, OKLCH. Each pixel gets one of 13 names and a weight: vivid pixels and the center count more.
- A name needs a share of at least 10%. At most 3 names, biggest first. `share` is a whole percent.
- The reason for the hue method: on 315 real photos, area counts gave almost no Red or Green.
- `palette_version` NULL means "not computed". A photo with no name above 10% has a version and no rows.

### Ingest

- `POST /ingest/photo` takes an optional `palette: {version, colors}`. Present: replace the rows and stamp the version.
  Absent: keep what is stored. The agent and the iPhone app send it at index time.
- `POST /ingest/colors` takes up to 100 photos by content hash. It answers `{updated, unknown}`.
- `pending` uses a rowid cursor (100 at most) over photos with another or no version, with an optional `album`.

### Backfill

`backfill-colors [--list] [--dry-run] [--album <name>]... [--limit <n>]`

- It reads thumbnails from R2 (8 at a time). It needs no originals and no Drive login.
- A missing thumbnail is counted and stays pending. Five failed photos in a row stop the run.

### Search and UI

- `colors=red,blue`: known names only, at most 3, AND. Unknown names are dropped.
- Colors without text: the first color drives the query (`FROM photo_colors pc0`), order `pc0.share DESC`. The
  frontend then defaults the sort to "Best match". The other colors are `EXISTS` probes by primary key.
- The detail swatches link to `/search?colors=<name>`. A photo without a version gets the browser fallback.
- The search box suggests a color chip for 3 or more letters of a color name (`Gray` matches Grey).
- The dot row hides the unpicked dots when 3 are picked. Each dot has the name as its accessible name.

## Costs

Measured with `EXPLAIN QUERY PLAN` on the test D1 (`worker/test/query-plans.test.ts`). Production rows are not
measured: check `wrangler d1 insights` after the first backfill run.

- Search with colors and no text: an index-only walk of `(color, share)`, no temp b-tree. Rows read: the photos
  with that color, bounded by the color, plus the scope and the page. The COUNT reads them again.
- Each extra color, and each color with text: one primary-key probe for each candidate photo. Do not use an `IN`
  list: it reads every photo with that color, so its cost grows with the library.
- Photo detail: at most 3 more rows by primary key, in parallel with the photo read.
- `POST /ingest/photo` with a palette: 3 more statements, at most 3 rows deleted and 3 written.
- `POST /ingest/colors` of 100 photos: 1 read by content hash, then 3 set-based statements (`json_each`): at most
  300 deletes, 300 inserts and 100 updates.
- `GET /ingest/thumbnail`: no D1 read, one R2 Class B read.
- Worker CPU: schema checks and short JSON for 100 photos at most. No pixel work on the Worker.
- Agent and phone CPU: one 64 x 64 draw and 4,096 pixels for each photo.
- First backfill: run `--limit 500`, then check `wrangler d1 insights`. Estimate for 31.4k photos: 31.4k R2 reads,
  about 94k rows written.
