# Mosaic shimmer and video progress: design

Date: 2026-11-29. Status: approved (shimmer). The progress panel is the builder's design.
Builds on [`2026-11-29-mosaic-music-design.md`](2026-11-29-mosaic-music-design.md).

## Intent

A held face is completely still. The owner wants a little life in it, and a better view of a video that is made.

## Goals

- A still face shimmers.
- The viewer sees what the video work does, how far it is, how long it still takes, and when it ends.

## Non-goals and anti-goals

- No new button. No change to the Worker.
- The feature fails if the light hides the face.

## Approaches

| Shimmer | Trade-off | Result |
|---|---|---|
| Twinkle: single tiles brighten | Alive, small on a phone | |
| Light sweep: a diagonal band | Easy to see, can repeat too much | |
| Both, weak | Richest | **Selected by the owner** |

## Shimmer

- Tiles take turns at their own pace. In each turn, chance picks them again: 12% twinkle, and a few grow to three quarters
  of the lens focus tile and shrink again, with the true photo (about 12 chosen in each round, for any grid). The pattern is random and does not repeat.
- One sweep crosses each held face. Its start (0.4 to 0.7 s), duration (0.8 to 2.3 s) and direction are random.
- A new seed for each still face gives the random parts. A video takes one seed and derives one for each face.
- It shows while a face holds and in pause. It fades in, and fades out before a face change.
- No shimmer under the lens, with the card open, or with reduced motion.
- The video has it, on the show time. The saved picture does not.

## Video progress

- A panel below the toolbar replaces the ring on the download button.
- Stages: preparing, composing the music, drawing the frames, saving the file.
- The frames show a percent, a bar and an estimate of the time that is left. Other stages show a moving bar.
- "Cancel" is in the panel. The download button is hidden while a video is made.
- At the end, the panel has "Download" and, if the device can share the file, "Share or open in" (the share sheet).
  A computer also saves at once. A phone or tablet saves only on a tap, because it can block a save that starts by
  itself after long work. The panel stays until the viewer closes it.

## Video on a phone

The page crashed on an iPhone 16 Pro Max while it encoded a video of about 26 s (3 people). The likely cause is
memory. It is not confirmed. The owner wants full quality, also if it takes longer.

| Approach | Trade-off | Result |
|---|---|---|
| Smaller video on phones | Least memory, less quality | Rejected by the owner |
| Full quality, written to storage, at a slow pace | Slower. Needs a browser that can write to storage | **Selected** |

- Every device makes 2160 px at 60 frames each second, if it can encode it.
- The file goes to the private storage of the site (OPFS) in pieces of 4 MB. Its index is at the end (no fast start).
  A browser that cannot write there keeps it in memory, as before. iOS needs version 26.
- A phone or tablet (coarse main pointer) waits 25 ms after each frame.
- The screen holds still and the music stops while a video is made, on every device.
- The page removes the stored video at the next visit or the next download.

## Full screen

- A button beside "Close" opens and ends the full screen view.
- It uses the browser's full screen where there is one. An iPhone has none for a page, so the view then fills the page.
- The mosaic uses the whole height. The controls hide after 3 s without input, and stay while a panel is open. A
  movement, tap or key shows them. The tap that shows them does not open a photo.
- Escape, the button and the browser's own gesture end it.

## Performance

- Worker, D1 and requests: no change.
- Browser: a paused page now draws each frame. This uses more battery than before.
