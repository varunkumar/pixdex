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

## Rules

- Never write species into `subjects`. The ingest upsert overwrites it on each re-index.
- Change the thresholds only with new evidence from a labelled evaluation.
- Do not index species names when the owner has set `user_subjects`. The owner's words win. Species stay stored.
- Species routes need the ingest token and stay out of the proxy allowlist.
- Only region names go to GBIF. Species lists stay local.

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

## Costs

- Worker CPU: a short JSON parse and string build per photo. No embeddings, no loops over table size.
- `POST /ingest/species` of 100 photos: about 100 rows read by the `content_hash` index, 100 written, plus an FTS
  rewrite per photo (not measured locally).
- `pending`: about one photo row per photo over a full pass. `summary`: one pass over `photos`, only for `--list`.
- Search and timeline queries are unchanged. `search_text` and `search_primary` are slightly longer.
- Agent time: about 3 to 5 s per photo.
- First run: use `--limit 200`, then check `wrangler d1 insights` before you scale up.
