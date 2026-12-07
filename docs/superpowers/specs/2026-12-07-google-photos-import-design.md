# Google Photos import (design)

Size: small change. Spike and measured results: [`spikes/photos-picker/README.md`](../../../spikes/photos-picker/README.md).

## Intent

The owner has 400 to 500 favourite photos in Google Photos that are not on the iPhone. PixdeX must index them and link
to the photo in Google Photos. The Mac must not keep the files. The date and the EXIF fields must stay.

## Goals and non-goals

- Goal: one agent command imports the photos that the owner selects. The owner can run it again for new favourites.
- Goal: no upload to Google, no database migration, no change to the Drive login.
- Not a goal: automatic sync, places (the Picker removes GPS), originals inside PixdeX, video.
- Failure: a downloaded photo stays on the Mac, or the Drive indexer changes its behavior.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| Agent command with the Picker | Manual runs on the Mac | Selected |
| Import button in the web app | The Worker holds a Google token and queues jobs for the Mac | Rejected: more work, and the Mac must still be on |
| Upload the photos again to read them by id | Duplicates in Google Photos | Rejected: the link needs no upload |

## Design

### Command

`index-google-photos`, in `agent/src/cli.ts`.

1. Sign in with the scope `photospicker.mediaitems.readonly`. Keep this token in `agent/.google-photos-token.json`.
2. Make a Picker session (500 photos at most), open it in the browser and wait for the selection.
3. For each photo: download `baseUrl=d` into the staging folder, hash it, index it, delete the file.
4. Delete the session. Print the totals: indexed, skipped, failed.

- Use the staging folder, file prefix and size limit of the Drive indexer, so its sweep removes leftovers.
- The download is a JPEG, also for a HEIC or NEF name. Name the staged file `.jpg`. Keep the Google file name as the
  photo's `filename`.
- Skip videos.

### Duplicates

The same rule as Drive: SHA-256 of the bytes, in the run and with `check-hashes`. The Picker gives no checksum, so
the agent downloads each photo before it can skip it. A photo that another source indexed has different bytes, so it
appears twice. The owner accepts this.

### Stored values

| Field | Value |
|---|---|
| `source` | `google_photos` |
| `path` | `gphotos://<picker id>` (only editors receive `path`) |
| `album` | `Google Photos <year>` of the capture date. Without a date, the current year |
| `date_time` | From EXIF. Empty without a date |

### Worker and web

- Add `google_photos` to the source list in `worker/src/db/photos.ts`. The phone token still writes only `iphone`.
- Photo detail: show "Open in Google Photos" to editors, with `https://photos.google.com/lr/photo/<picker id>`.
- `getOriginalUrl` gives no URL for this source. The originals server does not change.
- Species and faces run at import. The species backfill cannot open these photos later.

## Risks

- Google does not document the link format for Picker ids (two photos tested). If it stops, only the link breaks.
- A `baseUrl` lasts 60 minutes, and a large run takes longer. List the session again before the URLs expire. This is
  not tested. If the session ends, the owner selects again and the run skips finished photos.
- The duplicate rule needs the same bytes for the same photo (two photos tested).

## Cost

- Worker CPU: one more enum value. No new loop.
- D1: one `check-hashes` request for each selected photo (1 row read at most), then the usual ingest writes.
- No new query on the browse path.

## Rollout

Merge first, so the Worker accepts the new source. Then run the command.

## Left to the builder

Download concurrency, log text, and the tests.
