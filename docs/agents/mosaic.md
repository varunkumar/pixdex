# Mosaic: the face of a person made of photos

Agent notes. Read this file before you change this area. Update it with each change.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.
Design: [`2026-11-28-living-mosaic-design.md`](../superpowers/specs/2026-11-28-living-mosaic-design.md), then
[`2026-11-29-mosaic-player-design.md`](../superpowers/specs/2026-11-29-mosaic-player-design.md), then
[`2026-11-29-mosaic-morph-design.md`](../superpowers/specs/2026-11-29-mosaic-morph-design.md), then
[`2026-11-29-mosaic-music-design.md`](../superpowers/specs/2026-11-29-mosaic-music-design.md), then
[`2026-11-29-mosaic-shimmer-design.md`](../superpowers/specs/2026-11-29-mosaic-shimmer-design.md). Each one replaces parts
of the ones before it.

## Parts

| File | Task |
|---|---|
| `worker/src/routes/mosaic.ts` | `GET /people/mosaic?ids=`: 1 to 4 people, at most 400 photos, ids and thumbnail addresses only |
| `src/mosaic/layout.ts` | Grid, colour match, tile order, portrait cut. No random values |
| `src/mosaic/timeline.ts` | The show as a function of one time: intro, holds and movements. No state |
| `src/mosaic/player.ts` | The time, play, pause, seek and waits, in a store outside React |
| `src/mosaic/frames.ts` | The tile buffer of one movement. No random values and no window size |
| `src/mosaic/board.ts` | Board rectangle, pointer to cell, shared constants |
| `src/mosaic/saved.ts` | Saved photo lists in `localStorage` (`pixdex.mosaic`) |
| `src/mosaic/settings.ts` | Track and time for each person in `localStorage` (`pixdex.mosaic.show`), 20 sets |
| `src/mosaic/music/tracks.ts` | Track ids and names. The only music file that the page needs before a pick |
| `src/mosaic/music/score.ts`, `synth.ts` | Notes of each part, and samples from notes. Pure. `synth.ts` runs only in the worker |
| `src/mosaic/music/composer.ts`, `worker.ts` | The Web Worker that composes the sound |
| `src/mosaic/music/soundtrack.ts` | Playback with Web Audio. The player owns the time |
| `src/mosaic/shimmer.ts` | The light on a still face, as a function of seconds. Pure |
| `src/mosaic/pictures.ts` | Thumbnail and portrait loading, 12 at a time |
| `src/mosaic/renderer.ts`, `shader.ts` | WebGPU drawing: one instanced quad per tile, 20 by 20 picture atlas with 4 mip levels. `snapshot` draws outside the page |
| `src/mosaic/capture.ts` | Frame source, file names, file save and the PNG picture (4000 px) |
| `src/mosaic/cards.ts` | The PixdeX cards of a video, drawn on a 2D canvas over a frame source |
| `src/mosaic/videoStore.ts` | The video file in browser storage. No library import |
| `src/mosaic/video.ts` | MP4 with WebCodecs and `mediabunny`, loaded with `import()` on download |
| `src/mosaic/support.ts` | `hasWebGpu` and `videoChoice`. Keep it apart, so the person page does not load the renderer |
| `src/components/mosaic/useShowExport.ts` | Picture and video of a show: progress, cancel, share, save. The People Galaxy uses it too |
| `src/components/mosaic/useLeaveGuard.ts`, `LeaveDialog.tsx`, `keepOpen.ts` | The question before an unsaved video is lost |
| `src/components/mosaic/` | `MosaicPage` (lazy route), `MosaicStage`, `PlayerBar`, `ShowControls`, `VideoProgress`, `useFullView`, `SavedList`, `TileCard`, `MosaicControls` |

## Behaviour

- Shared with the People Galaxy ([galaxy](galaxy.md)) and the album slideshow ([slideshow](slideshow.md)): the player,
  `music/` (`Span`, `renderSpans`, the `spans` option of the soundtrack), `capture.ts`, `cards.ts`, `video.ts`,
  `useShowExport`, `LeaveDialog`, `TileCard` (not the Galaxy bar). Check all three pages after a change to one of them.
- `useShowExport` gives `frames` a width and a height. `choices` gives the video sizes (square without it) and `picture`
  the picture size. A `FrameSource` can have `prepare(t)`: the picture and the video await it before `draw`.
- `useShowExport` holds a screen wake lock while a video is made (`wakeLock.ts`).
- The person page shows the "Mosaic" icon only with a cover, 12 photos or more, and `navigator.gpu`.
- Route: `/people/:id/mosaic?with=<id>,<id>`. The page keeps at most 3 visible others from `with`.
- The stage turns the player time into one movement and a progress. It sends a movement to the renderer only when it
  changes. The screen, a picture and a video must use this same path.
- Times: intro 2.5 s, movement 2 s, and each face 3 to 15 s (default 5). The times are `holds` in the player state,
  one for each face. Give them to each `timeline.ts` function: without them it uses 5 s. With 2 or more people the show loops to the end
  of the intro. With 1 person it stops at the end, and play starts it again.
- Time sliders: one for each selected person. The settings keep them by person id, and `holdsFor` in `MosaicPage`
  puts them in face order. `player.setHolds` keeps the face and its share. Give new people and their times to the
  player in one call (`setFaces`).
- Music: Off (first visit), Sunshine, Forever (for people who passed away), Celebration, Serenity (Indian flute),
  Festival (Indian drums). The owner approved the first three by ear. Ask the owner to listen before you change a
  sound. The Indian tracks have one chord (D), so their harmony does not change.
- A part is the intro or one face with its movement. Four phrases repeat, and the count goes on when the show loops.
  A part has a whole number of bars. With 1 person, and at the end of a video, the last bar is a final chord.
- The soundtrack follows `player.playing`. It is silent in pause, lens, card, drag, bridge wait and a hidden tab. It
  starts a part again if audio and show differ by 0.2 s. It schedules the next part ahead, so parts join exactly.
- Create the `AudioContext` and call `setTrack` in the tap. A saved track after a reload starts at the first tap or key.
- The choices are saved for each viewer and set of people. A new set keeps the current choices.
- The soundtrack keeps 6 composed parts at most.
- The flight starts after the renderer and the portrait are ready, at 60% of the pictures or after 3 s with 1 picture.
- The time stops while the lens or the card is active, and starts 1 s after. One frame adds at most 100 ms, so a
  hidden tab does not make the time leap.
- Lens and card work only while a face holds. A click during the intro shows the finished face.
- A morph changes each cell in place. A tile never travels between faces. `morphStart` in `frames.ts` gives the face
  oval the whole movement, and the background the middle 12% (`MORPH_EDGE`). Only the intro moves tiles.
- The oval expects the face in the centre of the portrait. A cover cut that touches the photo edge can be off centre.
- A bridge is a 2 s movement on the wall clock, for a change that the timeline does not know: a new photo list or
  people, a finished photo list, or a jump with reduced motion. The show waits during a bridge. A seek ends it.
- A list that finishes during a movement gets its new layout at the next held face.
- "Retry" after a picture failure asks the server for a new list. A failed request keeps the saved list.
- Grid: 100 by 100 tiles. Below 700 px width: 64 by 64. The page reads the width once.
- The board is the largest square that leaves 176 px for the toolbar and the player bar. The
  gap is 6% of a tile, so each output size looks the same.
- The shader puts tile edges and the gap on whole pixels (6% of a tile, rounded,
  so a tile under 9 screen px has none). The uniform `ratio` gives screen pixels for each CSS pixel. A
  gap of a part of a pixel left some rows and columns without one: light lines on a desktop window.
- The lens covers `side * 9 / 56` tiles and its focus tile grows `side * 10 / 56` times, so both keep their size on
  screen for each grid. Near tiles grow up to 5 times. The focus tile can look soft, because the atlas holds 128 px.
- The player bar shows from the start of the flight: current person, play, timeline (a native range input), time and
  actions. The person button opens the selected people. They jump to a face or remove an added person.
- Keys: space plays or pauses, left and right go to the previous or next person, Home and End work on the timeline,
  Escape closes. The lists keep their own keys, and Escape closes only the list.
- The preview card shows the thumbnail at once, then the original (`/api/originals/:id`) when it is decoded. A
  failure keeps the thumbnail with no message. Close stops the load. Do not load an original before a card opens.
- The camera saves the moment at the playhead as a PNG of 4000 by 4000 px. It shows only after every photo and
  portrait is ready. It has no lens, bridge, controls or names, and a solid dark background. It sends no request.
- The video file goes to OPFS as it grows (`videoStore.ts`, `fastStart: false`). Without a writable OPFS it stays in
  memory (`in-memory`). A 2160 px video in memory ended the page on an iPhone 16 Pro Max (likely, not confirmed).
- A stored video holds photos. The page removes it at its next visit and before the next video. Do not remove it right
  after the save: the browser can still read it.
- Phones and tablets wait 25 ms after each frame. The stage is `locked` while a video is made: screen and music stop.
- The video ends with the PixdeX card of 1.5 s (`cards.ts`): `longerEnd` adds the time to the last face, so the
  music covers it. A picture and the screen have no card.
- Leave warning (all shows): `useShowExport` calls `useLeaveGuard` while a video is unsaved: while it is made, and
  while it is ready with no download and no completed share. A desktop auto download counts as saved. The guard covers a
  change of path (not of search parameters), "Close message", a new video over an unsaved one, and `beforeunload`. A
  change of people, photos, track or time cancels a video with no question, and so does "Cancel".
- Each show renders `LeaveDialog` inside `.pdx-mosaic-show`: a native modal dialog, so it is above the preview card and
  in full screen. The window key handler of the show must do nothing while `guard.asking` is true.
- A browser can close a modal dialog on a second Escape. Each page dialog uses `onClose={keepOpen}`.
- The router allows one blocker at a time. Do not add a second `useBlocker` on a show page.
- Download makes an MP4 (H.264, with the picked track as AAC) of 2160 px at 60 fps, else 1080 px. The button is hidden if the browser
  cannot encode either. It holds the intro and each face once, ends on the last face and then shows the card. Full motion, also with
  reduced motion.
- The video loop waits only for the encoder, and on a phone for its pause. Do not add another wait for a timer or an
  animation frame: on a computer it must run in a hidden tab. Close, "Cancel" and a change of people, photos, track or
  time cancel it, and so does "Regenerate".
- If the browser cannot encode AAC, the video has no sound and the page says so. Do not use another audio codec
  without a check on phones.
- Privacy: each viewer who can see a mosaic can save its picture and video, also a viewer of a shared album. The
  files stay after a share ends.
- A picture and a video use `StageHandle.frames`: the same layouts and `buildMove` as the screen, on the timeline only.
- Shimmer: the screen drives it with the wall clock, so it goes on in pause. A video drives it with the show time
  (`frames(size, true)`). A picture has none.
  Random parts come from `Shimmer.seed`: the stage picks a new one for each still face and for each video. `shimmer.ts`
  gives the sweep its time and direction, and the shader picks the tiles with an integer hash. The owner asked for
  random patterns: do not make them repeat. The draw loop runs while a face shimmers, and stops with the card open.
- The size of the WGSL `Uniforms` block must equal `UNIFORM_FLOATS`. A wrong size makes the mosaic blank;
  `shader.test.ts` pins it.
- Full screen (`useFullView`): `requestFullscreen` on `.pdx-mosaic-show`, never on the dialog (a dialog cannot be
  fullscreen). An iPhone has no element full screen, so the view must also work without it. `boardFor(w, h, true)`
  keeps no room for the controls. `data-quiet` hides them after 3 s. A press that starts while they are hidden picks
  nothing. Escape ends the view first.
- A finished video stays in the panel. A phone (coarse pointer) must not save it without a tap: an iPhone showed no
  save choice after the long work (cause not confirmed). "Share or open in" shows only if `navigator.canShare` takes
  the file. `AbortError` from the sheet is not a failure.
- The video panel shows the stage, percent, time left (after 1.5 s and 5% of the frames) and "Cancel".
- Reduced motion: no music button, no time button, no shimmer and a silent video.
- Reduced motion: no intro and no play. The page shows finished faces and cross-fades a jump. No play button. The
  player turns each time in the intro or a movement into the hold of the face that it names.
- Back state (`useHistoryState`): `mosaic-time:<page person>` (saved on pause and before the photo page opens) and
  `mosaic-paused:<page person>`.
- "Saved mosaics" lists the saved groups of this viewer whose people are all visible, without the open group. A row
  opens the group with `replace`, with its page person first. It sends no request. A cross deletes the saved list.
- Never draw inside a player listener. React can still hold the old people at that moment.

## Binding rules

- The route counts only faces with status `auto` or `confirmed` that are not ignored, in visible albums. It returns
  no names. Keep the unary `+` in `mosaicPhotosSql`. `query-plans.test.ts` pins the plan.
- The query is costly. The browser calls it only for a new set of people or for "Regenerate". Do not add a caller
  that runs it automatically. Do not add a retry.
- A saved list has no end date. It is kept for each viewer and set of people, 20 at most. "Regenerate" shows 10
  minutes after the save time. A failure keeps the old list.
- `MOSAIC_LIMITER` allows 5 requests in 60 s for each viewer (`namespace_id` 7410062). Cloudflare counts for each
  location, so the limit is not exact. Without the binding there is no limit.
- Limit of the saved list: until a regeneration it does not get new photos. It can keep a photo after an ignore, a new
  assignment or the end of a share. The browser already keeps thumbnails for one year. A person who the viewer cannot
  see does not show, and a photo that the viewer cannot see does not open.
- WGSL has many reserved words (for example `from`). No unit test compiles the shader. Check each shader change in a
  browser.

## Costs

Local D1, one face on each photo, 40 albums:

| People | Faces for each person | Rows read | Query time |
|---|---|---|---|
| 1 | 3,000 | 21,044 | 10 ms |
| 6 | 500 | 21,058 | 9 ms |
| 6 | 1,000 | 42,058 | 18 ms |
| 6 | 3,000 | 126,058 | 54 ms |

- About 7 rows for each face. For the limit of 4 people with 3,000 faces each: about 84,000 rows (calculated).
- 1 statement, 0 writes. The owner set the limit of 4 people after this measurement (it was 6).
- Worker CPU: at most 400 rows mapped. No embeddings or blobs.
- Preview card: each opened card sends 1 originals request. It costs 1 Pages Function request, 1 D1 access query and no
  writes. The tunnel sends the original, often some MB.
- Pictures: the first show requests up to 400 thumbnails and 4 covers. Each thumbnail is one proxy request, one D1
  query and one R2 read. The browser keeps thumbnails for one year.

Browser, on mock data (152 photos, 3 people), Chrome, Apple GPU, 1280 by 850 at pixel ratio 2, 10,000 tiles:

- Frame: median 16.7 ms, 95% in 18.1 ms or less, longest 18.7 ms. The same median while a video is made.
- With the in-place morph and the larger lens (2 people): median 16.7 ms, longest 18.7 ms for each.
- One layout (Node, 100 by 100): 7 to 10 ms for 12 to 400 photos. With 3 photos: 263 ms, and 42% of tiles have a
  neighbour with the same photo. Only a mosaic with many failed photos can have so few.
- Picture: 4000 by 4000 px, 14.9 MB, 0.8 s.
- Video (before the movement changed to 2 s, 3 people now give 21.5 s): 2160 px, 19.9 s, 1,194 frames, 74 MB (about 30 Mbit/s for a setting of 24), made in 7.4 s.
- Bundle: the video chunk is 204 kB (54 kB gzip) and loads only on download.

Music (2026-11-29, no change to Worker, D1 or requests; no audio files):

- Composing in Node on an Apple computer: a 3 s part in 0.1 to 0.4 s, a 17 s part in 0.5 to 1.5 s.
- A part buffer is 3 to 7 MB (calculated). The cache holds 6 parts at most.
- Video in Chrome (2 people, 3 s, 2160 px): 10.5 s, 37 MB, made in 4.9 s, with an AAC track.
- Estimate for 4 people at 15 s: about 69 s and 250 MB. Not measured.
- Bundle: the worker is 7 kB.

Shimmer (2026-11-29), Chrome, Apple GPU, mock data, 2 people: median frame 16.7 ms, longest 18.8 ms, in play and in
pause. Battery use of a paused page is not measured.

Not measured: music on a real phone, live D1 rows, live Worker CPU, live originals, real photos (they change the file sizes), a real phone,
a video in a real hidden tab (checked only with animation frames off and timers at 1 s), and thumbnail reuse from the
browser cache (the mock sends `no-store`). Check the live route with `wrangler tail` and `wrangler d1 insights`.
