# Wildlife

See the [guide](../wildlife.md). The page and game are in `src/components/wildlife/`.

- Keep the partial index predicate in migration 0032 and the query in `worker/src/routes/wildlife.ts` identical.
- The index starts at 90%. The browser filters each page at 95% before the gallery, picker and game use it.
- Keep the cursor on empty pages. Do not fetch more pages automatically.
- GET `/wildlife` uses the visible album list and two index ranges. The cursor has the last album and photo id.
- An explicit album also gets an access check. An invisible album gives 404.
- Return only game fields. The browser groups loaded photos by scientific name and sorts by combined rating.
- Load Three.js only when the game opens. Use one original and prefetch one more. Never include private photos in mocks.

## Cost

Each page reads up to 161 matching photo records plus album visibility checks and index entries. It writes zero rows.
The Worker serializes up to 160 small records. D1 extracts the species fields.
Ingest maintains one extra index entry per qualifying photo. Migration 0032 builds the index once.
The browser draws all the tiles. Each uncached original needs the [access check](access.md).
Measure production CPU and rows with `wrangler tail` and `wrangler d1 insights`.

Honeycomb and Journeys share `TimelineBar`. The player sets the time for the board and music.
Render the game inside the Wildlife page. Keep the portal theme and navigation visible.
Honeycomb supplies a slider to the shared bar. Each manual seek moves one clue. Journeys keeps continuous seeking.
The full reveal ends guessing for that round, even if the viewer goes back.

## Video

- The player and MP4 use the same board and times. The encoder draws each frame directly.
- Use [show export](shows.md) for both orientations, including music, progress, the leave dialog and PixdeX cards.
- The video has 24 seconds of clues and answer, plus two cards of 1.5 seconds each.
- The texture has at most 2048 pixels on its long side. Export uses the loaded image without another request.
- The seek bar, soundtrack and export add no Worker CPU or D1 reads or writes.
