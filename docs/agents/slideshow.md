# Agent: album slideshow

Read this file before you change the slideshow. Read [shows](shows.md) for the player, music and video.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Design:
[album slideshow](../superpowers/specs/2026-11-29-album-slideshow-design.md).

## Parts

| File | Task |
|---|---|
| `worker/src/routes/slideshow.ts` | `GET /albums/slideshow?name=`: candidate photos of one album |
| `src/slideshow/pick.ts`, `random.ts` | The photos of one seed. No other random source |
| `src/slideshow/timeline.ts`, `settings.ts` | Scenes, lengths, still moments; saved look, length and track |
| `src/slideshow/layout/` | `buildFrame`: one moment as a flat list of sprites. `drift`, `table`, `river`, hit test |
| `src/slideshow/pack.ts`, `shader.ts`, `renderer.ts` | WebGPU: one quad per sprite, 48 photo layers of 400 px |
| `src/slideshow/pictures.ts` | Thumbnail files, 12 at a time |
| `src/components/slideshow/` | `SlideshowPage` (lazy route), `SlideshowShow`, `SlideshowStage`, `SlideshowBar` |

## Rules

- Route: the answer is `{ total, photos: [{ id, hash, bucket, rank }] }` in date order. No names, paths or dates.
- The route reads the album by primary key first. An album that the viewer cannot see gives 404.
- SQL builds the list and the Worker passes the text on. Keep all grouping in SQL.
- Do not add a pass over the photos. `slideshow.test.ts` fails above 20,000 rows. A reason: `NTILE` read 4 rows per
  photo (34,000 for 3,000), so the query counts places with `ROW_NUMBER`.
- Thumbnails only, no originals. The preview card has `original={false}`. Do not add a loader of originals.
- The screen, a picture and a video use `buildFrame` through the stage. A layout has no clock and no state.
- The ribbon of the river has one formula in `river.ts` and one in the shader. Change both.
- `SLIDESHOW_LIMITER` allows 20 requests in 60 s per viewer (`namespace_id` 7410065).

## Behaviour

- The photos form 100 equal groups by place in date order. Each group keeps its 9 best by combined score, so the
  answer has at most 900 photos. Undated photos come last and have their share of groups.
- The browser asks once per album in a visit.
- No text over the photos. The album name shows only on the intro card of a video.
- A scene lasts 6 s and has 10 photos. 1, 2 or 3 minutes give 10, 20 or 30 scenes. A small album has fewer.
- The player is the Mosaic player with one face: its hold is all scenes.
- Units: the shorter side of a frame is 1080. A frame taller than wide is "upright".
- A photo of scene `k` shows from `k - 0.4` to `k + 1.2` scene times, so three loaded scenes are enough.
- Upright, `drift` and `table` show a scene as 2 groups of 5. The river fades far cards.
- A card with `blur` 2.5 or more is a soft background picture and cannot be picked.
- Photo `i` uses texture layer `i % 48`. Each view (screen, picture, video) has its own layers: 41 MB each.
- A frame source loads its photos in `prepare(t)`. A video draws a frame only after that.
- Reduced motion: still moments with "Previous" and "Next", no play or music, and a silent video that moves.
- Video: 3840 by 2160, else 1920 by 1080, with the two PixdeX cards. A phone gets 4K for 1 minute only.
- Picture: 3840 by 2160.
- Back state: `slideshow:seed`, `time`, `paused`, `still`. Saved choices: `pixdex.slideshow.show`.

## Costs

Local D1 (2026-11-29), one album:

| Photos | Rows read | Rows written |
|---|---|---|
| 3,000 | 19,003 | 0 |
| 16,000 | 97,003 | 0 |

- 2 statements per request: the album by primary key, then the pool.
- Worker CPU: the Worker passes one text on (900 rows at most) and builds no object per photo.
- Thumbnails: about 100 for 1 minute and 300 for 3 minutes. Each is a proxy request, a D1 query and an R2 read. The
  browser keeps them for one year.
- Memory: each view has 41 MB of texture (calculated).

Chrome, Apple GPU, mock data (891 candidates, 60 JPEG pictures of 400 px):

| Value | Measured |
|---|---|
| Frames | Median 16.7 ms, longest 17.7 ms: all looks at 1280 by 850 (ratio 2) and 393 by 760 (ratio 3), `drift` at 2560 by 1080 |
| Video, 1 min, 3840 by 2160, music | 65.5 s, 191 MB, made in 45 s |
| Video, 2 min, 1920 by 1080, phone size and pause | 125.5 s, 158 MB, made in about 204 s |
| Picture | 3840 by 2160, 4.4 MB |
| JavaScript heap | 86 to 163 MB |
| Page chunk | 35 kB (14 kB gzip), loads only on the slideshow |

Not measured: a real iPhone (touch, speed, memory, video save), a 3 minute video, real photos, live D1 rows, live
Worker CPU (`wrangler d1 insights`, `wrangler tail`), and a video in a hidden tab.
