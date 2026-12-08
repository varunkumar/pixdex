# Agent: Google Photos import

Read this file before you change `index-google-photos` or `google_photos` photos. The user guide is
[Google Photos](../google-photos.md). The shared pipeline is in [indexing](indexing.md).

## Parts

| Part | Contents |
|---|---|
| `agent/src/googlePhotosCli.ts` | The command: sign-in, picker session, import, cleanup |
| `agent/src/google/picker.ts` | Picker API client: session, items, download |
| `agent/src/google/importGooglePhotos.ts` | Download, dedup, `processFile`, delete |
| `agent/src/google/auth.ts` | `PHOTOS_PROFILE`: its own scope and token `agent/.google-photos-token.json` |
| `getGooglePhotosUrl` in `src/services/originals.ts` | The web link of a photo |

## Rules

- Store `source` `google_photos`, `path` `gphotos://<picker id>` and album `Mobile Uploads <year>`.
- Do not keep a downloaded file. Delete it after use, also after an error or Ctrl-C.
- Without an EXIF date, `item.createTime` (UTC) becomes `date_time` in the time zone of the Mac (`localTime`).
- `repairJpeg` rewrites a truncated JPEG after the content hash, so the hash matches the Google Photos bytes.
- `.index-state/google-photos.json` holds `indexedThrough` (local capture date). It is a hint only: never skip by date,
  because an old photo can become a favourite later.
- Only `download` retries (`withDriveRetry`, 429 and 5xx). A `Failed` log line shows the item `createTime` (UTC).
- Keep the Drive login separate. `invalid_grant` here deletes only the Photos token.
- Do not serve these photos from the originals server. The Picker cannot get an item again by id.

## Behaviour

- The Picker API gives only the photos that the user selects, in one session. It cannot list favourites.
- The measurements are in [the spike](../../spikes/photos-picker/README.md).
- The web link is `https://photos.google.com/lr/photo/<picker id>`. Google does not document this format.
- A `baseUrl` lasts 60 minutes. The import lists the session again after 45 minutes.
- `INDEX_PARALLEL` photos are in progress at once, each with one staged file. There is no download ahead, unlike
  Drive. One new listing serves all photos that wait for it.
- Staging uses the Drive folder and name prefix, so the sweep at the start of a run removes leftovers.
- The staged name ends in `.jpg`, because Google sends JPEG bytes with HEIC and NEF names.
- A duplicate is the same SHA-256 only: in this run, then `check-hashes`.
- Species and faces run at import only. The species backfill cannot open these photos.

## Costs

- For each selected photo: 1 `check-hashes` request (at most 1 row read), then the usual ingest writes.
- No migration, and no new query on a browse route.
