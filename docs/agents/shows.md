# Agent: shared show player, music and video

Read this file before you change the player, music, picture, video or full screen of a show.
The shows are [People Galaxy](galaxy.md), [album slideshow](slideshow.md) and [face mosaic](mosaic.md).
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.

## Parts

| File | Task |
|---|---|
| `src/mosaic/player.ts` | The time, play, pause, seek and waits, in a store outside React |
| `src/mosaic/music/tracks.ts` | Track ids and names. The only music file that a page needs before a pick |
| `src/mosaic/music/score.ts`, `synth.ts` | Notes of each part, and samples from notes. Pure. `synth.ts` runs only in the worker |
| `src/mosaic/music/composer.ts`, `worker.ts` | The Web Worker that composes the sound |
| `src/mosaic/music/soundtrack.ts` | Playback with Web Audio. The player owns the time |
| `src/mosaic/capture.ts`, `cards.ts` | Frame source, file names, file save, PNG, and the PixdeX cards |
| `src/mosaic/videoStore.ts`, `video.ts` | The video file in browser storage. MP4 with WebCodecs and `mediabunny` (`import()` on download) |
| `src/mosaic/support.ts` | `hasWebGpu` and `videoChoice`. Keep it apart, so the person page does not load a renderer |
| `src/components/mosaic/useShowExport.ts` | Picture and video of a show: progress, cancel, share, save |
| `src/components/mosaic/useLeaveGuard.ts`, `LeaveDialog.tsx`, `keepOpen.ts` | The question before an unsaved video is lost |
| `src/components/mosaic/useFullView.ts`, `wakeLock.ts` | Full screen and the screen wake lock |

The Galaxy and the slideshow use the player, `music/` (`Span`, `renderSpans`, the `spans` option), `capture.ts`,
`cards.ts`, `video.ts`, `useShowExport`, `LeaveDialog` and `TileCard` (not the Galaxy bar).
The [journey](journey.md) stage uses the player, the soundtrack, `useFullView` and the bar, but draws its own cards.

## Album carousel

`src/components/carousel/` shows all photos of an album at `/albums/:name/carousel`. It uses `useFullView`,
`Control`, `MusicPanel`, `keepAwake`, `ShowDialog.tsx` (with the slideshow) and the `.pdx-mosaic*` classes. It has
no timeline, video or WebGPU. The list is [`/albums/carousel`](albums.md).

- `useOriginals` loads the originals of the current and next photo only, after the photo stays 250 ms. It cancels the
  others. Do not preload more: each one is a request through the originals server.
- The 5 s of a photo start when its original is decoded or has failed. An original with no answer fails after 30 s.
- The thumbnail is always below the original, so a photo is never blank.
- The page asks for the next page of the list 20 photos before the end. Back state is `carousel:index` and
  `carousel:paused`.
- `useCarouselMusic` gives the soundtrack its own clock: a player with 4 parts of 8 s that goes round. It moves only
  while the carousel plays, so a step or a slow original does not change the music. The saved track of each viewer is
  in localStorage `pixdex.carousel.show`.
- Cost: one original for each photo seen (a browser cache of 1 hour applies). No list request for each photo.

## Rules

- Check all three show pages after a change to a shared part.
- Never draw inside a player listener. React can still hold the old data at that moment.
- WGSL has many reserved words (for example `from`, `cast`). No unit test compiles a shader. Check each shader change
  in a browser.
- The size of a WGSL `Uniforms` block must equal `UNIFORM_FLOATS`. A wrong size makes the view blank (`shader.test.ts`).
- The router allows one blocker at a time. Do not add a second `useBlocker` on a show page.
- Create the `AudioContext` and call `setTrack` in the tap. A saved track after a reload starts at the first tap or key.
- The owner approved Sunshine, Forever and Celebration by ear. Ask the owner to listen before you change a sound.
- The video loop waits only for the encoder, and on a phone for its pause. Do not add a timer or animation frame
  wait: on a computer it must run in a hidden tab.

## Behaviour

### Music

- Tracks: Off (first visit), Sunshine, Forever (for people who passed away), Celebration, Serenity (Indian flute),
  Festival (Indian drums). The Indian tracks have one chord (D), so their harmony does not change.
- Four phrases repeat and the count goes on when the show loops. A part has a whole number of bars.
- At the end of a video (and with one face in the mosaic), the last bar is a final chord.
- The soundtrack follows `player.playing`. It is silent in pause, lens, card, drag, bridge wait and a hidden tab.
- It restarts a part if audio and show differ by 0.2 s. It schedules the next part ahead, so parts join exactly.
- It keeps at most 6 composed parts.

### Picture and video

- `useShowExport` gives `frames` a width and a height. `choices` gives the video sizes (square without it).
  `picture` gives the picture size.
- A `FrameSource` can have `prepare(t)`. The picture and the video await it before `draw`.
- The video is MP4 (H.264, the picked track as AAC) at 60 fps. The button is hidden if the browser cannot encode it.
- If the browser cannot encode AAC, the video has no sound and the page says so. Do not use another audio codec
  without a check on phones.
- The video file goes to OPFS as it grows (`videoStore.ts`, `fastStart: false`). Without a writable OPFS it stays in
  memory. A 2160 px video in memory ended the page on an iPhone 16 Pro Max (likely, not confirmed).
- A stored video holds photos. The page removes it at its next visit and before the next video.
- Do not remove it right after the save, because the browser can still read it.
- Phones and tablets wait 25 ms after each frame. A screen wake lock holds while a video is made.
- The stage is `locked` while a video is made: screen and music stop.
- The video ends with the PixdeX card of 1.5 s (`cards.ts`). `longerEnd` adds the time to the last face, so the music
  covers it. A picture and the screen have no card.
- A finished video stays in the panel. A phone (coarse pointer) must not save it without a tap. An iPhone showed no
  save choice after the long work (cause not confirmed).
- "Share or open in" shows only if `navigator.canShare` takes the file. `AbortError` from the sheet is not a failure.
- In the PixdeX app (`isPixdexApp()`), the web view cancels `blob:` loads. So `useShowExport` gives no `savePicture`
  and no `download`, and the shows hide the camera and "Download". `choice` is null unless the app can share an MP4.
- The panel shows stage, percent, time left (after 1.5 s and 5% of the frames) and "Cancel".

### Leave warning

- `useShowExport` calls `useLeaveGuard` while a video is unsaved: while it is made, and while it is ready with no
  download and no completed share. A desktop auto download counts as saved.
- The guard covers a path change (not search parameters), "Close message", a new video over an unsaved one, and
  `beforeunload`.
- A change of people, photos, track or time cancels a video with no question. So does "Cancel".
- Each show renders `LeaveDialog` inside `.pdx-mosaic-show`: a native modal dialog above the preview card, also in full
  screen. The window key handler must do nothing while `guard.asking` is true.
- A browser can close a modal dialog on a second Escape, so each page dialog uses `onClose={keepOpen}`.

### Full screen

- `useFullView` calls `requestFullscreen` on `.pdx-mosaic-show`, never on the dialog (a dialog cannot be fullscreen).
- An iPhone has no element full screen, so the view must also work without it.
- `boardFor(w, h, true)` keeps no room for the controls. `data-quiet` hides them after 3 s.
- A press that starts while controls are hidden picks nothing. Escape ends the view first.

## Costs

Music (2026-11-29, no change to Worker, D1 or requests, no audio files):

| Value | Measured |
|---|---|
| Composing in Node on an Apple computer | 3 s part: 0.1 to 0.4 s. 17 s part: 0.5 to 1.5 s |
| Part buffer | 3 to 7 MB (calculated), at most 6 cached |
| Worker bundle | 7 kB |
| Video chunk | 204 kB (54 kB gzip), loads only on download |

Not measured: music on a real phone.
