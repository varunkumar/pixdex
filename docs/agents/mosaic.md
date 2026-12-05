# Agent: face mosaic

Read this file before you change the face of a person made of photos. Read [shows](shows.md) for the player, music,
video, leave warning and full screen. The core rules are in [`AGENTS.md`](../../AGENTS.md).

Design specs are in `docs/superpowers/specs/` (`*mosaic*`). Later specs replace parts of earlier ones.

## Parts

| File | Task |
|---|---|
| `worker/src/routes/mosaic.ts` | `GET /people/mosaic?ids=`: 1 to 4 people, at most 400 photos, ids and thumbnail addresses only |
| `src/mosaic/layout.ts` | Grid, colour match, tile order, portrait cut. No random values |
| `src/mosaic/timeline.ts` | The show as a function of one time: intro, holds, movements. No state |
| `src/mosaic/frames.ts`, `board.ts` | Tile buffer of one movement (no random values, no window size); board rectangle and pointer |
| `src/mosaic/renderer.ts`, `shader.ts`, `pictures.ts` | WebGPU: one instanced quad per tile, 20 by 20 atlas with 4 mip levels. Loads 12 pictures at a time |
| `src/mosaic/shimmer.ts` | The light on a still face, as a function of seconds. Pure |
| `src/mosaic/saved.ts`, `settings.ts` | Saved photo lists (`pixdex.mosaic`); track and time per person (`pixdex.mosaic.show`, 20 sets) |
| `src/components/mosaic/` | `MosaicPage` (lazy route), `MosaicStage`, `PlayerBar`, `ShowControls`, `SavedList`, `TileCard`, `MosaicControls` |

## Rules

- The route counts only faces with status `auto` or `confirmed`, not ignored, in visible albums. It returns no names.
- Keep the unary `+` in `mosaicPhotosSql`. `query-plans.test.ts` pins the plan.
- The query is costly. The browser calls it only for a new set of people or for "Regenerate". Do not add a caller
  that runs it automatically. Do not add a retry.
- `MOSAIC_LIMITER` allows 5 requests in 60 s per viewer (`namespace_id` 7410062). Cloudflare counts per location, so
  the limit is not exact. Without the binding there is no limit.
- The screen, a picture and a video use the same path: the stage turns the player time into one movement and a
  progress. `StageHandle.frames` uses the same layouts and `buildMove` as the screen, on the timeline only.
- A seek ends a bridge. The stage sends a movement to the renderer only when it changes.

## Behaviour

### Page and saved lists

- The person page shows the "Mosaic" icon only with a cover, 12 photos or more, and `navigator.gpu`.
- Route: `/people/:id/mosaic?with=<id>,<id>`. The page keeps at most 3 visible others from `with`.
- A saved list has no end date. It is kept per viewer and set of people, 20 at most.
- "Regenerate" shows 10 minutes after the save time. A failure keeps the old list.
- Until a regeneration, a saved list gets no new photos. It can keep a photo after an ignore, a new assignment or the
  end of a share. A photo that the viewer cannot see does not open.
- "Saved mosaics" lists saved groups whose people are all visible, without the open group. A row opens with `replace`,
  page person first. It sends no request. A cross deletes the list.
- "Retry" after a picture failure asks for a new list. A failed request keeps the saved list.

### Time and playback

- Intro 2.5 s, movement 2 s, each face 3 to 15 s (default 5). The times are `holds` in the player state, one per face.
- Give `holds` to each `timeline.ts` function, because without them it uses 5 s.
- With 2 or more people the show loops to the end of the intro. With 1 person it stops, and play starts again.
- One time slider per selected person. Settings keep them by person id (`holdsFor` in `MosaicPage`).
- `player.setHolds` keeps the face and its share. Give new people and times in one call (`setFaces`).
- The flight starts after the renderer and portrait are ready, at 60% of pictures or after 3 s with 1 picture.
- Time stops while the lens or card is active and starts 1 s after. One frame adds at most 100 ms.
- Lens and card work only while a face holds.

### Morph and bridge

- A morph changes each cell in place. A tile never travels between faces. Only the intro moves tiles.
- `morphStart` (`frames.ts`) gives the face oval the whole movement, and the background the middle 12% (`MORPH_EDGE`).
- The oval expects the face in the centre of the portrait.
- A bridge is a 2 s movement on the wall clock for a change the timeline does not know: new photo list or people, a
  finished list, or a jump with reduced motion. The show waits during it.
- A list that finishes during a movement gets its layout at the next held face.

### Screen

- Grid 100 by 100 tiles, 64 by 64 below 700 px width. The page reads the width once.
- The board is the largest square that leaves 176 px for toolbar and player bar. The gap is 6% of a tile.
- The shader puts tile edges and gap on whole pixels (a tile under 9 screen px has none). Uniform `ratio` is screen px
  per CSS px. A gap of a part of a pixel left light lines on a desktop window.
- The lens covers `side * 9 / 56` tiles and its focus tile grows `side * 10 / 56` times. Near tiles grow up to 5 times.
  The focus tile can look soft, because the atlas holds 128 px.
- Keys: space plays or pauses, left and right change person, Escape closes. Lists keep their own keys.
- The preview card shows the thumbnail, then the original (`/api/originals/:id`) when decoded. A failure keeps the
  thumbnail with no message. Close stops the load. Do not load an original before a card opens.

### Picture, video and shimmer

- The camera saves the playhead moment as a 4000 by 4000 px PNG. It shows only after all pictures are ready. It has
  no lens, bridge, controls or names, a solid dark background, and sends no request.
- The video is 2160 px, else 1080 px. It holds the intro and each face once, ends on the last face, then shows the
  card. It uses full motion, also with reduced motion.
- A change of people, photos, track or time cancels a video.
- Privacy: each viewer who can see a mosaic can save its picture and video, also a viewer of a shared album. The files
  stay after a share ends.
- Shimmer: the screen drives it with the wall clock (it runs in pause), a video with show time (`frames(size, true)`),
  a picture has none. The stage picks a new `Shimmer.seed` per still face and per video.
- `shimmer.ts` gives the sweep time and direction, and the shader picks tiles with an integer hash. The owner asked for
  random patterns: do not make them repeat. The draw loop runs while a face shimmers and stops with the card open.

### Reduced motion and Back state

- No music button, time button, shimmer, intro or play. The video is silent. The page shows finished faces and
  cross-fades a jump. The player turns each time in the intro or a movement into the hold of that face.
- `useHistoryState` keys: `mosaic-time:<page person>` (saved on pause and before the photo page) and
  `mosaic-paused:<page person>`.

## Costs

### D1 (local, one face per photo, 40 albums)

| People | Faces per person | Rows read | Query time |
|---|---|---|---|
| 1 | 3,000 | 21,044 | 10 ms |
| 6 | 500 | 21,058 | 9 ms |
| 6 | 1,000 | 42,058 | 18 ms |
| 6 | 3,000 | 126,058 | 54 ms |

- About 7 rows per face. For 4 people with 3,000 faces each: about 84,000 rows (calculated). 1 statement, 0 writes.
- The owner set the limit of 4 people after this measurement (it was 6).
- Worker CPU: at most 400 rows mapped. No embeddings or blobs.
- Pictures: the first show requests up to 400 thumbnails and 4 covers (one proxy request, D1 query and R2 read each).
  The browser keeps thumbnails for one year.
- Preview card: 1 originals request (1 Pages Function request, 1 D1 access query, no writes), often some MB.

### Browser (mock data, 152 photos, 3 people, Chrome, Apple GPU, 1280 by 850 at ratio 2, 10,000 tiles)

| Value | Measured |
|---|---|
| Frame, also with morph, lens, shimmer or video work | Median 16.7 ms, 95% 18.1 ms or less, longest 18.8 ms |
| One layout (Node, 100 by 100) | 7 to 10 ms for 12 to 400 photos |
| Layout with 3 photos | 263 ms; 42% of tiles have a neighbour with the same photo (only with many failed photos) |
| Picture | 4000 by 4000 px, 14.9 MB, 0.8 s |
| Video, 3 people, 21.5 s (movement was longer when measured) | 2160 px, 19.9 s, 1,194 frames, 74 MB, made in 7.4 s |
| Video, 2 people, 3 s, 2160 px, with AAC | 10.5 s, 37 MB, made in 4.9 s |
| Video estimate, 4 people at 15 s | About 69 s and 250 MB (not measured) |

Not measured: live D1 rows and Worker CPU, live originals, real photos (they change file sizes), a real phone, battery
use of a paused page, a video in a really hidden tab (checked with animation frames off and timers at 1 s), and
thumbnail reuse from the browser cache (the mock sends `no-store`). Check live with `wrangler tail` and
`wrangler d1 insights`.
