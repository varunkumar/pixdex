# Mosaic player: design

Date: 2026-11-29. Status: approved.
Builds on [`2026-11-28-living-mosaic-design.md`](2026-11-28-living-mosaic-design.md). This document replaces the parts
of that design that it names.

## Intent

The first version of the mosaic works. The owner now wants to control it like a video, to see a finer face, and to
keep the result as a picture or a video to share.

## Goals

- A player bar controls the show: play, pause and a timeline.
- The face is finer, and the motion is faster and smoother.
- The preview card shows a sharp photo.
- A camera button saves a picture. A download button saves a video.
- A viewer can open an earlier mosaic again from a list.

## Non-goals

- Music and sound. They come later.
- 1,000 or more different photos. The limit stays at 400, and the photo selection stays as it is.
  Photos with more of the selected people already come first.
- Original files in the tiles, the picture or the video.
- Upload or share links. Formats that are not square. Video trimming.

## Anti-goals

The feature fails if one of these is true:

- The video stutters, or its motion differs from the show.
- A picture or video contains a name, a control or the lens.
- The app downloads an original file for a card that nobody opened.

## Constraints

- Modern browsers only. All export work happens in the browser. Nothing is uploaded.
- No change to the Worker, the database or the mosaic route.
- The access, privacy and writing rules in `AGENTS.md` apply.

## Approaches

### Video

| Approach | Trade-off | Result |
|---|---|---|
| Draw each frame out of view and encode it with WebCodecs | Exact motion and size. Needs a library that writes MP4. | **Selected by the owner** |
| Record the screen canvas with MediaRecorder | Less code. Size follows the window, stutters show, real time only. | Rejected |

### Show timing

| Approach | Trade-off | Result |
|---|---|---|
| The show is a function of one time value | Replaces the phase reducer. The same code serves play, seek and video. | **Selected** (builder's call) |
| Keep the reducer and add a timeline on top | Smaller change. Seek inside a movement and exact video are hard. | Rejected |

## Player bar

The bar replaces the row of face circles and the caption.

```
 (face) Asha Rao   ⏸   ▓▓▓▓▓▓●░░░│░░░░░░░░│░░░░░░░░   0:04 / 0:21   📷  ⤓
```

- It shows only the current person: face circle and name.
- A click on the face opens a list of the selected people with the photo count. Select a person to jump there. A cross
  removes an added person.
- Play or pause, the timeline, the time, the camera and the download button follow.
- On a narrow screen the bar uses two rows. The timeline has its own row.
- The top toolbar has: add person, saved mosaics, regenerate, close. "Replay" goes away: drag to the start.

## Timeline

| Part | Time |
|---|---|
| Intro | 2.5 s |
| Each face holds | 5 s |
| Movement to the next face | 1.2 s |

- With 2 or more people, the order is: intro, then for each person a hold and a movement. The last movement returns to
  the first face. Play then continues after the intro. Three people give 21.1 s.
- With 1 person: intro and one hold. Play stops at the end. The play button starts again.
- The bar has one block for the intro and one for each person.
- A click or drag shows that exact moment, also inside the intro or a movement.
- The bar appears when the flight starts. While photos load, time starts only when the first picture is on screen.
- Keys: space plays or pauses. Left and right go to the previous or next person. Escape closes.
- The timeline is a slider for screen readers. Its value text names the person and the time.
- The lens and the card work only while a face holds. Time stops while one is active, and starts 1 s after.
- Back restores the time and the pause state.
- Reduced motion: the page starts paused on the first finished face, without a play button. A jump cross-fades.

## Motion

Use shorter delays between tiles, a softer curve and smaller side movement than today. The builder tunes this by eye.
The target is 60 frames each second.

## Resolution

- Grid: 100 by 100 tiles. Below 700 px width: 64 by 64.
- The board fills the free space. It no longer needs a whole number of pixels for each tile.
- The lens keeps about the same size on screen as today, so it covers more tiles.
- With 400 photos, each photo repeats about 25 times on a computer.

## Sharp preview card

- The card opens with the thumbnail at once.
- It then loads `/api/originals/:id` and swaps the picture when the browser has decoded it.
- Close stops the load. A failure, an offline originals server or an unknown format (for example HEIC) keeps the
  thumbnail, with no message.
- The app loads no original before a card opens.
- The card can grow to 900 px or 90% of the smaller window side (today 520 px).

## Picture

- The camera button saves a PNG of 4,000 by 4,000 pixels.
- It shows the moment at the playhead, with the current grid, without the lens, controls or names.
- File name: `pixdex-mosaic-<date>-<time>.png`.

## Video

- The download button saves an MP4 (H.264), 2,160 by 2,160 pixels, 60 frames each second, with no sound.
- If the browser cannot encode that, use 1,080 by 1,080. If it cannot encode H.264 at all, hide the button.
- Content: the intro, then each selected face with its movements, once. It ends on the last face.
- The video has the dark background and no lens, controls or names. It has full motion, also with reduced motion.
- While it is made, the button shows progress. A second click cancels. The show keeps playing.
- It continues in a hidden tab, so it must not wait for animation frames or timers.
- Close, a change of people or "Regenerate" cancels it.
- A failure shows a message, and the show continues.
- Library: `mediabunny` (MPL-2.0), loaded only when the viewer selects download. It can add a sound track later.
  Report its bundle size.

## Camera and download availability

Both buttons show only after all photos of the show finished loading.

## Saved mosaics

- A toolbar button lists the saved groups of this viewer in this browser: face circles and the date made.
- Select one to open it. A cross deletes it.
- A group shows only if the viewer can see all its people. The button is hidden if there is no other group.
- A saved entry also keeps the order of the people, with the page person first. Older entries use any order.

## Privacy

Everyone who can see a mosaic can save its picture and video, also a viewer of a shared album. The files hold photos
from that album, and they stay after a share ends.

## Performance

Estimates. Measure the browser numbers and put them in `docs/agents/mosaic.md`.

- **Worker and D1:** no change to the mosaic route. Each opened card adds one originals request. It costs one Pages
  Function request, one D1 access query and no writes. The tunnel sends the original, often some MB.
- **Picture and video:** no requests. They use pictures that the page already has.
- **Browser:** 60 frames each second with 10,000 tiles. Target 50 ms or less to calculate one layout.
- **Memory:** a 4,000 px picture needs about 130 MB of graphics memory for a short time (colour and depth).
- **Video file size and encoding time:** not known. Measure them.

## Documentation and checks

- Update `docs/agents/mosaic.md`, `docs/browsing.md` and `docs/architecture.md`.
- Run all tests, lint, type check and build.
- Check by hand in Chrome: play, seek, lens, card with and without an original, picture, video file playback,
  cancel, saved list, phone width and reduced motion.

## Left to the builder

Easing, colours and size of the bar, video bit rate, progress display and the layout of both lists.
