# Album slideshow

Agent notes. Read this file before you change this area. Update it with each change.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.
Design: [`2026-11-29-album-slideshow-design.md`](../superpowers/specs/2026-11-29-album-slideshow-design.md).

## Parts

| File | Task |
|---|---|
| `worker/src/routes/slideshow.ts` | `GET /albums/slideshow?name=`: the candidate photos of one album |
| `src/slideshow/pick.ts`, `random.ts` | The photos of one seed. No other random source |
| `src/slideshow/timeline.ts`, `settings.ts` | Scenes, lengths, still moments, and the saved look, length and track |
| `src/slideshow/layout/` | `buildFrame`: one moment as a flat list of sprites. `drift`, `table`, `river`, and the hit test |
| `src/slideshow/pack.ts`, `shader.ts`, `renderer.ts` | WebGPU: one quad for each sprite, 48 layers of 400 px for the photos |
| `src/slideshow/pictures.ts` | Thumbnail files, 12 at a time |
| `src/components/slideshow/` | `SlideshowPage` (lazy route), `SlideshowShow`, `SlideshowStage`, `SlideshowBar` |

## Route

- The answer is `{ total, photos: [{ id, hash, bucket, rank }] }`, in date order. No names, paths or dates.
- The photos form 100 equal groups by their place in date order. Each group keeps its 9 best by the combined score.
  So the answer has 900 photos at most. Undated photos come last in the answer and have their share of the groups.
- The route reads the album by primary key first. An album that the viewer cannot see gives 404.
- SQL builds the list, and the Worker passes the text on. Keep all grouping in SQL.
- `NTILE` read 4 rows for each photo, and the query read 34,000 rows for 3,000 photos. The query now counts the places
  with `ROW_NUMBER`. `slideshow.test.ts` fails above 20,000 rows. Do not add a pass over the photos.
- `SLIDESHOW_LIMITER` allows 20 requests in 60 s for each viewer (`namespace_id` 7410065).
- The browser asks once for each album in a visit.

## Behaviour

- Thumbnails only. No originals: the preview card has `original={false}`. Do not add a loader of originals.
- No text over the photos. The album name shows only on the intro card of a video.
- A scene lasts 6 s and has 10 photos. 1, 2 or 3 minutes give 10, 20 or 30 scenes. A small album has fewer scenes.
- The player is the Mosaic player with 1 face: its hold is all scenes. `player.ts` did not change.
- The screen, a picture and a video use `buildFrame` through the stage. A layout has no clock and no state.
- Units: the shorter side of a frame is 1080. A frame taller than it is wide is "upright".
- A photo of scene `k` shows only from `k - 0.4` to `k + 1.2` scene times. So the three loaded scenes are enough.
- Upright, `drift` and `table` show a scene in 2 groups of 5. The river fades the far cards.
- A card with `blur` 2.5 or more is a soft picture behind the screen. It cannot be picked.
- The ribbon of the river has one formula in `river.ts` and one in the shader. Change both.
- Photo `i` uses texture layer `i % 48`. Each view (screen, picture, video) has its own layers: 41 MB each.
- A frame source loads its own photos in `prepare(t)`. A video draws a frame only after that.
- Reduced motion: still moments with "Previous" and "Next", no play, no music, and a silent video that moves.
- Video: 3840 x 2160, else 1920 x 1080, with the two PixdeX cards. A phone gets 4K for 1 minute only. Picture:
  3840 x 2160.
- WGSL has many reserved words (for example `cast`). No unit test compiles the shader. Check each shader change in a
  browser.
- Back state: `slideshow:seed`, `time`, `paused`, `still`. Saved choices: `pixdex.slideshow.show`.

## Costs

Local D1 (2026-11-29), one album:

| Photos | Rows read | Rows written |
|---|---|---|
| 3,000 | 19,003 | 0 |
| 16,000 | 97,003 | 0 |

- 2 statements for each request: the album by primary key, then the pool. The browser asks once for each visit.
- Worker CPU: the Worker passes one text on (900 rows at most) and builds no object for a photo.
- Thumbnails: about 100 for 1 minute and 300 for 3 minutes. Each one is a proxy request, one D1 query and one R2 read.
  The browser keeps them for one year. No originals.
- Memory: each view has 41 MB of texture (calculated).

Chrome, Apple GPU, mock data (891 candidates, 60 JPEG pictures of 400 px):

- Frames: median 16.7 ms and longest 17.7 ms for each look at 1280 x 850 (ratio 2) and 393 x 760 (ratio 3), and for
  `drift` at 2560 x 1080.
- Video, 1 minute, 3840 x 2160, with music: 65.5 s, 191 MB, made in 45 s.
- Video, 2 minutes, 1920 x 1080, phone size with the pause of a phone: 125.5 s, 158 MB, made in about 204 s.
- Picture: 3840 x 2160, 4.4 MB.
- JavaScript heap: 86 to 163 MB.
- Bundle: the page chunk is 35 kB (14 kB gzip) and loads only on the slideshow.

Not measured: a real iPhone (touch, speed, memory, video save), a 3 minute video, real photos (they change the file
sizes), live D1 rows and live Worker CPU (`wrangler d1 insights`, `wrangler tail`), and a video in a hidden tab.
