# Agent: species identification

Read this file before you change species detection, storage or backfill.
The core rules are in [`AGENTS.md`](../../AGENTS.md).

## Parts

| Part | Contents |
|---|---|
| `agent/sidecar/species_server.py` | Optional sidecar: `POST /species?region=` returns raw candidates |
| `agent/src/species/decide.ts`, `cue.ts` | What to store |
| `agent/src/species/regions.ts`, `agent/species/regions.json` | Region of a photo |
| `agent/src/species/identify.ts` | `identifySpecies`, shared by indexing and backfill |
| `agent/src/species/driveReader.ts` | Reads Drive originals for the backfill |
| Migration `0020_species.sql` | `photos.species`, `photos.species_model` |
| Migration `0033_species.sql` | `photos.user_species`, `species_photos`, `species_covers`, their triggers |
| `worker/src/db/species.ts`, `speciesNames.ts`, `worker/src/routes/species.ts` | Effective species, filter SQL, the routes below |
| Migration `0034_species_cover_framing.sql` | `species_covers.framing` |
| `src/components/species/` | List, detail page, `SpeciesCover`, `SpeciesCoverEditor`, `SpeciesPicker`, `SpeciesEditor` (in `PhotoTags`) |

## Rules

- Never write species into `subjects`. The ingest upsert overwrites it on each re-index.
- Change the thresholds only with new evidence from a labelled evaluation.
- Do not index species names when the owner has set `user_subjects`. The owner's words win. Species stay stored.
- Species routes need the ingest token and stay out of the proxy allowlist.
- Only region names go to GBIF. Species lists stay local.
- `photos.user_species` is the owner's override: NULL is no override, `'[]'` is "Not an animal". Only
  `PUT` and `DELETE /photos/species` write it. The agent and ingest never do.
- `species_photos` is derived. Only triggers write it. The override wins over `photos.species` and has score 1.
- Read species through `effectiveSpecies` (`serializePhoto`) and `species_photos`.
  Do not read `photos.species` for a page.
- The species cover is per viewer (`species_covers`). It is a display choice, so it needs no owner check.
- `species_covers.framing` is JSON `{x, y, zoom}` (x and y 0 to 100, zoom 1 to 3), NULL for the centre at 1x.
  It belongs to the row's `photo_id`: a new cover clears it. Only the two cover routes write it.
- Common names have one style: title case, lowercase after a hyphen. `speciesName`
  (`worker/src/db/speciesNames.ts`) applies it on each write (ingest and owner edit), not on reads.
- To rename a species, add its scientific name to `RENAMES` there. Then post the stored rows again to rewrite them.
- The photo view shows only species with score 0.9 or more (`shownSpecies` in `serializePhoto`). Search still matches
  every stored name.
- `PhotoTags` shows the species row to anyone if there are species, and always to a viewer who can edit. Each edit
  saves the shown list, so hidden low scores do not become the owner's species.
- `PUT /photos/species` takes one species, a list, or null. With `replace`, only that species changes on each photo.
  The species page uses it.
- A batch change of species is one `guardedWrite`. A photo that the viewer does not own gives 403 for the whole batch.

## Behaviour

### Sidecar

- The reason: the vision model names birds badly.
- BioCLIP 2.5 Huge (fp16) on the whole frame, and an OWLv2 bird detector. About 3 GB resident. Loopback only.
- Use `requirements-species.txt` with no virtualenv. `SPECIES_SIDECAR_URL` turns it on.
- Species text embeddings are computed once per region and cached
  (`agent/.index-state/species-regions/<region>.bioclip-2.5.v2.npz`).
- Region names that the model does not know are resolved through GBIF synonyms at that build.

### Decision

- Birds use the bird boxes. Other animals use the whole-frame answer.
- Each species is stored once with its best score. A second animal in a photo is kept.
- A score below 0.5 is dropped. The 0.5 thresholds were tuned on BioCLIP 2 and not re-tuned for 2.5.
- A whole-frame answer below 0.9 also needs an animal sign in the vision subjects (`hasAnimalCue`). The reason: the
  answer always names the closest animal, so people and scenery got toads and turtles. Bird boxes are exempt.
- Region: EXIF position box, else album name pattern, else the default. `build-species-regions` gets the GBIF lists.

### Storage and routes

- `photos.species` is JSON `[{common, scientific, score, box?}]`, default `[]`.
- `photos.species_model` is NULL until scanned. It is set even when nothing was found.
- Names go into `search_primary` (bm25 weight 4) and `search_text` (`speciesWords` in `worker/src/db/photos.ts`).
- `POST /ingest/photo` takes optional `species` and `speciesModel`. Absent keeps the stored values.

| Route | Contents |
|---|---|
| `POST /ingest/species` | Up to 100 photos by content hash. Rebuilds search text from the row |
| `POST /ingest/species/pending` | Rowid cursor, 100 at most, local and Drive photos not scanned with the model, optional `album` |
| `POST /ingest/species/summary` | Total and pending per album, for `--list` |

### Backfill

`backfill-species [--list] [--dry-run] [--album <name>]... [--limit <n>]`

- It follows D1, so it needs no folders.
- It reads local files by path, and Drive files with the stored login only (never a sign-in), in memory, with the
  `DRIVE_STAGING_MAX_MB` cap.
- It writes in batches of 25.
- A missing file, or a Drive photo without a login, stays pending. Five failures in a row stop the run.

### Pages and routes

| Route | Contents |
|---|---|
| `GET /species` | List: `sort` (`name`, `count`), `q`, `limit` (48 at most), `offset`. Score 0.9 or more. Cached 120 s for each viewer |
| `GET /species?all=1` | All names and photo counts, no covers, for the search box. Cached 120 s for each viewer |
| `GET /species/:name` | One species by scientific name, with `canEdit`. 404 if the viewer sees no photo of it |
| `PUT /species/:name/cover` | The viewer's cover. The photo must be visible and have this species. A new photo clears the framing |
| `PUT /species/:name/cover/framing` | Body `{photoId, x, y, zoom}`. Sets the cover and its framing. A viewer with the default cover has no row, so this pins it. 400 invalid, 404 as for the cover |
| `DELETE /species/:name` | Remove one species from the viewer's photos (they keep the others), 200 for each call; the client loops while `remaining`. 404 unseen, 403 for a non-owner |
| `PUT`, `DELETE /photos/species` | Set or reset the override for up to 200 photos the viewer owns |
| `GET /species/suggest?q=` | Names for the picker, from `species_photos` |
| `GET /species/honeycomb` | Rounds for the game. See [honeycomb](honeycomb.md) |

- The list cache is `insights_cache` topic `species`. The owner's own species write drops it. Other viewers see the
  change after 120 s.
- `cover.framing` is in the list and detail answers (null if none).
  `SpeciesCover` shows the thumbnail with `frameStyle`.
- "Reposition" (any viewer) opens `SpeciesCoverEditor`. It shares `FramingSurface` and `FramingToolbar`
  with the album banner ([albums](albums.md)).
  It loads the original with `loadHero` under the key `species:<scientific>` in the `heroes` store.
  It uses the thumbnail while the original loads, or if there is none.
  The browser keeps one original for each species that the viewer repositions.
- The list `common` name is the name on the best rated photo of that species.
- `/wildlife` redirects to `/species`. Migration 0033 drops `idx_wildlife`, which the old page used.
- Species pages need the signed-in viewer's access scope on each read. An invisible album gives no rows.

## Costs

- Worker CPU: a short JSON parse and string build per photo. No embeddings, no loops over table size.
- `POST /ingest/species` of 100 photos: about 100 rows read by the `content_hash` index, 100 written, plus an FTS
  rewrite per photo (not measured locally).
- `pending`: about one photo row per photo over a full pass. `summary`: one pass over `photos`, only for `--list`.
- Search and timeline queries are unchanged. `search_text` and `search_primary` are slightly longer.
- Agent time: about 3 to 5 s per photo.
- First run: use `--limit 200`, then check `wrangler d1 insights` before you scale up.
- `GET /species`: about 1 `species_photos` row and 1 photos probe for each visible species photo, once for each viewer
  in 120 s. A species write adds 1 `photos` update and the trigger rewrites that photo's `species_photos` rows.
- `GET /species?all=1`: one grouped pass over the visible `species_photos` rows, once for each viewer in 120 s. The
  search box asks for it at most once in 5 minutes.
- `PUT .../cover/framing`: 1 indexed read, 1 row written. The framing adds no read to `GET /species` or
  `GET /species/:name`
  (`viewerCovers` already reads the row) and one small JSON parse for each cover on a page (48 at most). Not measured.
- `GET /species/suggest`: a LIKE scan of `species_photos`, because no index serves a substring match.
- Production CPU is not measured. Use `wrangler tail` and `wrangler d1 insights`.
