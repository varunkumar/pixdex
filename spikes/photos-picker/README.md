# Google Photos Picker spike

Throwaway. Not shipped. It tests if the Picker API can index Google Photos favourites with originals, GPS and links.
Run from this folder with the OAuth client of `agent/.env`. Downloads go to `out/` (git ignored, personal photos).

| File | Purpose |
|---|---|
| `pick.mjs` | One session. Downloads each pick and reports EXIF, GPS and size |
| `probe.mjs` | Tries routes that could fetch a picked item again by id |
| `pick2.mjs` | Two sessions (same photos), then the Library API with `photoslibrary.readonly` |
| `upload.mjs` | Uploads files, reads them back by id, compares EXIF and bytes. Adds real items to the library |
| `readback.mjs` | Lists the items that this app created. Read only |

## Results (2026-12-06)

- `=d` gives a JPEG with full pixel size. HEIC and NEF originals come back as JPEG. A video gives a still.
- EXIF stays (camera, date). GPS is missing in all 20 photos.
- An item has `id`, `createTime`, `filename`, `mimeType`, camera metadata and a `baseUrl`. No `productUrl`.
- The `baseUrl` needs the OAuth token. It lasts 60 minutes.
- The picker offered a favourites filter. The docs say it does not. `maxItemCount` is a spike setting (500 accepted).
- No fetch by id: Picker `GET /mediaItems/{id}` is 404. The Library API gives 403 for `mediaItems/{id}`,
  `batchGet` and `list`, also with `photoslibrary.readonly` granted.
- Same photo in two sessions: same `id` and same bytes (two samples).
- Link: `https://photos.google.com/lr/photo/<picker id>` opens the photo (two samples, checked by eye).
  Google does not document this for Picker ids.
- Upload of new bytes (a Picker JPEG): read by id works. Date, camera and exposure stay. The bytes change a little.
- Upload of a photo that is already backed up: Google returns the existing item. Read by id gives 404.
- `readback.mjs`: `mediaItems.list` gave empty pages (more than 50 pages).
- Not tested: GPS after upload, and a second upload of the same new bytes.

Conclusion: no upload is necessary for a link. Index the Picker copy, store the id, link to Google Photos.
