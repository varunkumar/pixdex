# Switch an indexed album to Google Drive

Use this when photos are indexed from a local folder and the same files are now in Google Drive.
The photos then open from Drive. You can then move or delete the local files.

```bash
cd agent
npm run dev -- relink-drive --folder <drive-root> --album "Trip 2023"          # dry run (default)
npm run dev -- relink-drive --folder <drive-root> --album "Trip 2023" --apply  # switch the photos
```

- `<drive-root>` is the parent folder. The album is the first folder below it, as in `index-drive`.
- Repeat `--album` to name more albums. Without `--album`, the command checks every album.
- `--exclude <glob>` skips folders, as in `index-drive`.
- The command lists Drive and reads each SHA-256. It downloads nothing and does not analyse a photo again.
- A photo switches only if its hash is in the index and its source is `local`.
- Captions, edits, faces and thumbnails stay.
- A Drive copy that you edited has a new hash. That photo stays local.

## Steps

1. Run the dry run. Check the "Matched" count.
2. Run `--apply` on one small album. Open one original in the web app.
3. Run `--apply` on the other albums.
4. Move or delete the local files only after you check the result.

`--apply` saves what it sends in `agent/.index-state/relink-<time>.json`.

See [indexing](indexing.md) for the other commands. Rules and cost: [agent note](agents/relink-drive.md).
