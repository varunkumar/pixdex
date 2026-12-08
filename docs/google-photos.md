# Index photos from Google Photos

Use this for favourites that are not on the iPhone. Run the command again when you have new ones. The general setup
is in [index photos](indexing.md). Implementation rules are in the [Google Photos note](agents/google-photos.md).

## Set up

1. In your Google Cloud project, enable the "Google Photos Picker API".
2. Add the scope `photospicker.mediaitems.readonly` to the OAuth consent screen.
3. Set the same `GOOGLE_OAUTH_*` values in `agent/.env` as for Google Drive.

The first run asks you to sign in again. In "testing" mode, a login expires after 7 days.

## Import

Start Ollama and the sidecars first. Each photo takes about as long as in [index photos](indexing.md#models).
For many photos, import in some smaller selections.

Run this command in `agent/`:

```bash
npm run dev -- index-google-photos
```

1. The Google Photos picker opens in the browser.
2. Select at most 500 photos. Use the favourites filter.
3. Select "Done".
4. Wait for the totals. The agent downloads, indexes and then deletes each photo.

To process more than one photo at a time, set [`INDEX_PARALLEL`](indexing.md#parallel-indexing).

If a photo fails, run the command again and select it again. The `Failed` line gives the capture time, so you can
find the photo. When Google answers "too many requests" (status 429), the agent waits and downloads again.

The log has the same lines as the Drive indexer:

- One line for each photo, with the count, the rate and the time left (`ETA`).
- The reason for each skipped photo.
- A `Progress` line every 5 minutes and a `Summary` line at the end.

## Which photos to select next

The command shows the date through which your favourites are indexed. Select the favourites that are newer.

- At the end of a run, the date moves to the newest capture date that you selected. It does not move back.
- If a photo fails, the date stays before that photo.
- The picker has no date filter, so you select by hand. Also select older photos that you made favourites later.
- The date is in `agent/.index-state/google-photos.json`. You can edit it.

## What you get

- The album is `Mobile Uploads <year>`. A photo without a camera date takes the date that Google Photos shows.
- A JPEG that ends too early is repaired before indexing. The log gives `Repaired a damaged JPEG`.
- Date and camera details stay. Google removes the GPS position, so these photos have no place.
- Google gives a JPEG copy, also for HEIC and RAW photos. The sizes in pixels stay.
- PixdeX stores no original. Editors open the photo in Google Photos with the "Photos" link.
- The agent skips videos.
- The agent skips a photo that is already indexed with the same bytes.
- The same picture from the iPhone, Drive or a folder has other bytes, so it shows twice. Do not select it.
