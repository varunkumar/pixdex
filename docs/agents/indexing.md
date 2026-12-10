# Agent: indexing, Google Drive and originals

Read this file before you change the indexer, Drive, thumbnails, logs or the originals server. The user guide is
[indexing](../indexing.md). [Species](species.md), [Google Photos](google-photos.md) and [known personalities](known.md)
have their own notes.
The core rules are in [`AGENTS.md`](../../AGENTS.md).

## Parts

| Part | Contents |
|---|---|
| `agent/src/cli.ts` | Commands: `index-local`, `index-drive`, `index-batch`, `index-status`, `backfill-*`, `serve-originals` |
| `agent/src/processFile.ts` | The pipeline of one photo |
| `agent/src/batch/` | Resumable multi-folder indexing. State in `agent/.index-state/` |
| `agent/scripts/install-launchd.sh` | Runs the batch at login (macOS) |
| `agent/src/google/`, `driveCli.ts` | `index-drive`: OAuth (read only), listing, staging |
| `agent/src/originals/`, `agent/cloudflared/` | Originals server and tunnel |
| `agent/src/exif.ts`, `thumbnail.ts` | Photo date and thumbnail |
| `agent/src/places/`, `backfillPlaces.ts` | Town names from GPS |
| `agent/src/moveAlbumCli.ts` | `npm run move-album`: moves an album folder and calls `POST /ingest/relocate` |

Pipeline: hash the content, skip if indexed (`check-hashes`), read EXIF, make a thumbnail, ask Ollama for
description, tags, caption and rating, then send to the Worker.
The prompt asks for a "captive" tag ([search](search.md)).

## Photos from the iPhone app

- The iPhone app ([note](iphone-app.md)) uses the same `/ingest/*` routes and payloads as the agent.
  Only `source` is new: `iphone`.
- An `iphone` photo has a `ph://<localIdentifier>` path and no `drive_file_id`. The Worker keeps no original, and the
  Mac agent cannot open one, so `ingest-species` (`OPENABLE`) skips it. Only the app opens its original.
- The app sets `modelProvider` and `modelName` to the Apple model.
- The app sends species only when its species step is on.
- The app keeps a phone token in the iOS Keychain. It never goes to a browser.
- The Worker secrets `INGEST_TOKEN_PHONE` and `INGEST_TOKEN_PHONE_NEXT` are phone tokens. `INGEST_TOKEN` stays for the
  agent and works on every `/ingest/*` route.
- A phone token works only on these routes: `POST /ingest/check-hashes`, `/ingest/photo`, `/ingest/faces`,
  `/ingest/species`, `/ingest/places`, `PUT /ingest/thumbnail/:contentHash` and `PUT /ingest/faces/:faceId/crop`.
  Other routes give 401. The crop route gives 409 for a face of a photo that is not `iphone`.
- `requireIngestToken` (`worker/src/auth.ts`) compares in constant time.
  An unset secret or an empty bearer never matches. It marks a phone caller (`isPhoneCaller`).
- A phone caller writes only `iphone` photos. A reason: the originals server streams the `path` of a `local` photo.
  - `photo` needs `source: iphone`, a `ph://` path and no `driveFileId`, else 400.
  - `photo`, `faces`, `species`, `places` and `thumbnail` give 409 for a photo of another source.
- `check-hashes` with `facesModel` also gives `facesPending`: known `iphone` photos whose faces are not stored.
- Cost: one string compare per ingest request. The source checks read a column of a row that the route reads already.
  Only a phone `thumbnail` adds a read: 1 row by the `content_hash` index.
- To rotate the phone token:
  1. Set `INGEST_TOKEN_PHONE_NEXT` to a new value.
  2. Paste the new value in the app.
  3. Set `INGEST_TOKEN_PHONE` to the new value.
  4. Delete `INGEST_TOKEN_PHONE_NEXT`.

## Rules

- Never turn the photo date into a local `Date` or add a zone.
- Keep the claim of a content hash (`seenThisRun.add`) before any await in `indexOne`.
- Do not set the rating `think` level to `false` or temperature 0.
- Face boxes must be in the same frame as the photo thumbnail, because the UI draws boxes over it.
- `/ingest/relocate` rewrites local `path` values by whole path segments, and has a `dryRun`.
- A face sidecar failure is logged and never fails the photo.

## Behaviour

### Dates and thumbnails

- `extractExifData` takes `DateTimeOriginal`, else `CreateDate`, as text (`reviveValues: false`), sent as
  `YYYY-MM-DDTHH:MM:SS`. `0000:00:00` and dates that do not exist send no date.
- Thumbnails are stored upright (`.rotate()` applies EXIF orientation). Older ones stay in the sensor frame.
- `scanFaces(..., { boxFrame })` is `upright` from `processFile` and `raw` from `backfill-faces`. So a missed scan of a
  rotated photo gets wrong boxes from `backfill-faces`. Re-index it instead.

### Models and overlap

- `analyzeImage` sends `think: true`, `ratePhoto` `think: 'low'`, `generateText` `think: false`.
- With rating `false`, 20 photos moved by up to 6 points between identical runs (`qwen4:35b-a3b-nvfp4`, mean range 1.45
  over 3 runs, 0.55 with `'low'`). `'low'` makes the rate stage about 10 s (3 s without).
- Temperature 0 would break the retry for a caption over 4 words.
- Face and species sidecar calls start after EXIF and run during the vision model. `detectSpecies` is the sidecar half
  of `identifySpecies`; `decideSpecies` runs after `analyze`.
- So stage times on an `Indexed:` line can add up to more than the total. The sidecars can make `analyze` a little
  slower.
- `OllamaClient` uses `fetch` of `undici`, because Node `fetch` stops after 5 minutes.
  `OLLAMA_TIMEOUT_SECONDS` (default 300) applies to each model request.

### Parallel Drive runs (`INDEX_PARALLEL`, 1 to 8, default 1)

- One `running` set holds at most that many `indexOne` tasks. A new download starts only when a slot is free.
- `indexOne` never rejects. A `finally` waits for running tasks before an error leaves the loop.
- Log lines come in completion order. The next photos of the batch download and hash while others are indexed.
- A failed prefetch is reported against its own photo.
- Each sidecar runs one inference at a time. Client limits (face 60 s, species 120 s) include the queue wait.

### Faces at index time

- `processFile` posts the image to the sidecar (`FACE_SIDECAR_URL`, `POST /faces`) and sends boxes, scores, 512-d
  embeddings and model to `/ingest/faces`. Known matching: see [known](known.md).
- `backfill-faces` follows D1, not folders: `POST /ingest/faces/unscanned` pages (by rowid) the local photos not
  scanned with this model, with an optional path prefix. Missing files are counted and tried again later.
- `--recrop` (`missingCrops`) re-scans photos that have a face without a crop. See [people](people.md).

### Drive selection (`scanDriveFolder`, per folder)

- A folder with a `Processed` subfolder (any case) gives only that subfolder. Else its photos plus all subfolders.
- Camera RAW files (`isRawFile`: extension list or `image/x-<vendor>` mime) are always ignored.
- Folders in `DEFAULT_EXCLUDED_FOLDERS` (`*.lrdata`, `*.aep`, `Adobe After Effects Auto-Save`, `(Footage)`, `*_AME`,
  `allresources`, `*.collagefactoryfree`) and `--exclude <glob>` are skipped. A Processed folder is never skipped.
- The album is the first folder under the picked one (`albumFromDrivePath`), so deep trees with names like "001" do
  not merge albums. This differs from local `albumFromPath`.
- Shared drives are included (`corpora: 'allDrives'`, `supportsAllDrives`).
- The folder search shows each result's parent (one `get` per parent, 50 at most; a failure only loses the hint).

### Drive listing, skip and retry

- Listing: 6 folders at a time (`concurrency`), 1,000 entries per page (default is 100). Each folder is indexed as soon
  as it is listed.
- A subfolder that fails after retries is reported (`Failed listing ...`) and counted. A failing root throws.
- Known photos are skipped by `sha256Checksum` before any download. Files with no checksum are downloaded and checked.
- `check-hashes` goes per batch of up to 500 new checksums: at most about `photos / 500` plus a few extra requests.
- 429, rate-limit 403, 5xx and network resets are retried (`withDriveRetry`).
- On `invalid_grant`, the run deletes `agent/.google-token.json` and exits 1.

### Staging (`google/staging.ts`)

- Photos in progress and prefetched ones (at most `2 * INDEX_PARALLEL`) are in `<tmpdir>/pixdex-drive-staging`, each
  deleted after use.
- A file over `DRIVE_STAGING_MAX_MB` (default 1024) is refused before and after download.
- `pixdex-drive-*` files older than 1 hour are removed at the start of a run.

### Dry run (`index-drive --dry-run`)

- Prints a folder tree with counts and ignored items. No download, Ollama, sidecar or writes.
- One read-only `check-hashes` per 500 checksums. A failure only warns.

### Log lines

- Each line starts with an ISO-8601 UTC time. `Indexed:` has album, folder path, size, download, index and total times,
  stage seconds (`StageTimings`) and a running `#N`. `Skipping` and `Failed` have path and size.
- `Listing:` every 5 s, then `Listing finished:`. `Progress:` every 5 minutes, and a final `Summary:`: counts, photos
  per minute (overall and last 20), queued against found, folders listed, elapsed time and an upper-bound ETA.

### Places (migration `0025_photo_place.sql`)

- `photos.place` is NULL until resolved, `''` when no town is near (not searchable).
- `places/gazetteer.ts` reads `agent/.index-state/geonames/cities500.txt` (or `GEONAMES_FILE`), 50 km at most.
- `processFile` sends `place` only when the list is loaded and the photo has GPS. `backfill-places [--dry-run]`
  follows D1.
- `POST /ingest/places/pending` (`{ cursor?, limit }`, 100 at most) and `POST /ingest/places` (100 by content hash).
- `POST /ingest/photo` takes an optional `place`; absent keeps it only for the same GPS position.
  `POST /ingest/exif` clears it when the position changes.

### Originals

- The server serves local files, and Drive files through `openDriveFileStream` (stored token, built lazily, piped with
  no staging). It passes Drive `Content-Type` and `Content-Length`. A bad token or Drive failure gives 404. No Range.
- The browser uses `/api/originals/:id` for both sources. The album hero accepts only `image/*`.
- The photo page shows "Open in Google Drive" (`getDriveUrl`), for the owner only.
- Setup: [tunnel guide](../../agent/cloudflared/README.md). If the server or tunnel is off, local originals fail to load.

## Costs

- Drive indexing, originals, thumbnails and logs change nothing in Worker or D1, except fewer `check-hashes` calls.
- Parallel runs make the same Worker requests and D1 writes, only closer together.
- Places: one full `pending` pass reads each photo row once. Each stored place is one row write plus an FTS rewrite.
- An original view costs one access check, and one Drive API call for a Drive photo.
- A thumbnail rotate is one extra in-memory step per photo.
