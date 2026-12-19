# Relink to Google Drive

Read this before you change `relink-drive` or `POST /ingest/relink`.

## Files

| Path | Role |
|---|---|
| `agent/src/relinkDriveCli.ts` | The `relink-drive` command: login, Drive listing, summary |
| `agent/src/google/relinkDrive.ts` | Filter, batch and count. `parseRelinkArgs`, `relinkImages`, `saveRelinkRecord` |
| `agent/src/cloudflareClient.ts` | `relinkPhotos(items, dryRun)` |
| `worker/src/routes/ingest-relink.ts` | `POST /ingest/relink` |

## Rules

- The route takes 1 to 100 `{hash, driveFileId}` items and an optional `dryRun`.
  It returns `{matched, updated, alreadyDrive}`.
- A row changes only if `content_hash` matches and `source='local'`. It gets `source='google_drive'`,
  `drive_file_id` and `path=NULL`. Rows from other sources never change.
- Album, `user_*` columns, faces, species and thumbnails stay. No migration is needed.
- The `albums` triggers ignore `source`, so they do not fire. The FTS trigger rewrites one row per update.
- The command is a dry run unless you pass `--apply`. It saves the sent list in
  `agent/.index-state/relink-<time>.json` before the first write.
- The command lists Drive only. It downloads nothing. It skips files with no Drive SHA-256.
- Drive files next to a `Processed` folder are not listed (scanner rule), so those photos stay local.
- An edited Drive copy has a new hash and does not match.

## Cost

- At most 100 rows read and 100 rows written per request, through the UNIQUE `content_hash` index.
  The payload is about 8 KB.
- 3,961 photos need about 40 requests. Run it once.
- Not measured on production. Try one small album, then check `wrangler tail` and `wrangler d1 insights`.
