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

- 12% of the tiles twinkle, each at its own pace. One sweep crosses each held face, from 1 s to 2.8 s.
- It shows while a face holds and in pause. It fades in, and fades out before a face change.
- No shimmer under the lens, with the card open, or with reduced motion.
- The video has it, on the show time. The saved picture does not.

## Video progress

- A panel below the toolbar replaces the ring on the download button.
- Stages: preparing, composing the music, drawing the frames, saving the file.
- The frames show a percent, a bar and an estimate of the time that is left. Other stages show a moving bar.
- "Cancel" is in the panel. The download button is hidden while a video is made.
- After the save, the panel says so until the viewer closes it.

## Video on a phone

The page crashed on an iPhone 16 Pro Max while it encoded a video of about 26 s (3 people). The likely cause is
memory. It is not confirmed.

- A device with a coarse main pointer (phone or tablet) makes 1080 px, 30 frames each second, 8 Mbit/s. Others keep
  2160 px at 60.
- The screen holds still and the music stops while a video is made, on every device.
- Held back: a fragmented MP4 that is written in pieces. Add it if a phone still crashes.

## Performance

- Worker, D1 and requests: no change.
- Browser: a paused page now draws each frame. This uses more battery than before.
