# Honeycomb

Read this file before you change the Honeycomb game, its rounds route or its video. The guide is
[Species](../species.md). The species pages are in [species](species.md). The game is in `src/components/honeycomb/`.

## Parts

| Part | Contents |
|---|---|
| `HoneycombPage.tsx` | Route page. Calls `honeycombRounds(name?)`. Each visit and each "Play again" fetches new rounds |
| `Honeycomb.tsx` | Rounds, the end screen, the player bar and video export |
| `timeline.ts`, `board.ts`, `video.ts` | 16 clue grids, the Three.js board, the MP4 frames |
| `GET /species/honeycomb[?species=]` | `honeycombRoute` in `worker/src/routes/species.ts` |

## Rules

- There is no setup screen. `/species/honeycomb` is always random. `/species/:name/honeycomb` guesses the album.
- Player controls are icons (`Control`), like the other shows. The light stage has pale tile sides.
- A random round needs one species with a score of at least 0.95 (an override counts as 1).
  The route gives up to 10 rounds.
- Return only game fields: photo id, album, source, thumbnail, rating, the answer and the choices.
- Album mode gives fewer than four choices if the viewer sees fewer than four albums. Random mode gives no rounds if
  fewer than four species qualify.
- Keep 16 grids. A step is at most 1.35 times the one before it. The test fails on a bigger jump.
- Use theme colours and the shared controls. The video button is a themed `Button`.
  The overlay `Control` stays for dark shows.
- `board()` takes a `scheme`. Light has neutral gray tiles.
  The video uses the page theme: body, stage, text and accent (`LOOK` in `video.ts`). The two cards stay dark.
- Video text uses the app fonts: Bricolage Grotesque for headings, DM Sans for the rest. Do not use a serif font.
- Load Three.js only when the game opens. Use one original and prefetch one more. Never include private photos in mocks.

## Behaviour

- Each clue lasts 1.5 seconds. The last grid fades out while the photo fades in over 0.85 seconds.
- Honeycomb and Journeys share `TimelineBar`. The player sets the time for the board and music.
- Honeycomb supplies a slider to the shared bar. Each manual seek moves one clue. Journeys keeps continuous seeking.
- The full reveal ends guessing for that round, even if the viewer goes back.
- The player and MP4 use the same board and times. Use [show export](shows.md) for both orientations.
- The video has 24 seconds of clues and the answer, plus two cards of 1.5 seconds each.
- The texture has at most 2048 pixels on its long side. Export uses the loaded image without another request.

## Costs

- Rounds: one `MAX(rowid)`, then at most 40 probes. Each probe reads about 1 `species_photos`, 1 `photos` and 1 `albums`
  row. Album mode adds one `albums` read. No row is written. No `ORDER BY random()`.
- The seek bar, soundtrack and export add no Worker CPU or D1 reads or writes.
- The finest grid has fewer than 25,000 cells for a 3:2 photo (a test checks it). Frame time on a phone is not measured.
  If it is over 16 ms, lower the top size in `timeline.ts`.
- Each uncached original needs the [access check](access.md). Measure production with `wrangler tail` and `wrangler d1 insights`.
