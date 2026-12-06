# Google Photos Picker spike

Throwaway. Not shipped. It tests if the Picker API can index Google Photos favourites with originals, GPS and links.
Run from this folder with the OAuth client of `agent/.env`. Downloads go to `out/` (git ignored, personal photos).

| File | Purpose |
|---|---|
| `pick.mjs` | One session. Downloads each pick and reports EXIF, GPS and size |
| `probe.mjs` | Tries routes that could fetch a picked item again by id |
| `pick2.mjs` | Two sessions (same photos), then the Library API with `photoslibrary.readonly` |

## Results (2026-12-06)

- `=d` gives a JPEG with full pixel size. HEIC and NEF originals come back as JPEG. A video gives a still.
- EXIF stays (camera, date). GPS is missing in all 20 photos.
- An item has `id`, `createTime`, `filename`, `mimeType`, camera metadata and a `baseUrl`. No link to the item.
- The `baseUrl` needs the OAuth token. It lasts 60 minutes.
- The picker offered a favourites filter. The docs say it does not. `maxItemCount` is a spike setting (500 accepted).
- No fetch by id: Picker `GET /mediaItems/{id}` is 404. The Library API gives 403 for `mediaItems/{id}`,
  `batchGet` and `list`, also with `photoslibrary.readonly` granted.
- Same photo in two sessions: same `id` and same bytes (one sample). Not proven for more photos.

Open: a re-run with the same 3 photos in both sessions (use a small album), and the GPS and duplicate questions.
