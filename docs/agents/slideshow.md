# Agent: album slideshow

Read this file before you change the slideshow. Read [shows](shows.md) for the player, music and video.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Design:
[album slideshow](../superpowers/specs/2026-11-29-album-slideshow-design.md).

## Parts

| File | Task |
|---|---|
| `src/slideshow/picks.ts` | The picked photos in the browser. Pick mode: [albums](albums.md) |
| `src/slideshow/random.ts` | The values of one seed. No other random source |
| `src/slideshow/timeline.ts`, `settings.ts` | Scenes, still moments; saved look and track |
| `src/slideshow/layout/` | `buildFrame`: one moment as a flat list of sprites. `drift`, `table`, `river`, hit test |
| `src/slideshow/pack.ts`, `shader.ts`, `renderer.ts` | WebGPU: one quad per sprite, 12 photo layers |
| `src/slideshow/pictures.ts` | Thumbnail files, 12 at a time. Originals, 2 at a time, kept as 1536 px copies |
| `src/components/slideshow/` | `SlideshowPage` (lazy route), `SlideshowShow`, `SlideshowStage`, `SlideshowBar` |

## Rules

- The show has no route of its own. It reads the album summary (`/albums?limit=1&name=`) and the picked
  thumbnails and originals.
- A summary with no album means not found: the viewer cannot see the album. Show nothing of the picks then.
- Do not add a server pick of photos. The old pool route read every photo of an album and did not scale. The one
  approved exception is `GET /journeys/photos` ([journey](journey.md)): 10 photos for each album, on create only.
- Originals only for the picked photos (20 at most). The show starts on thumbnails and does not wait for originals.
- A failed original (offline, unknown format, 30 s with no answer) keeps the thumbnail.
- A video or a picture waits for the originals of its frame in `prepare(t)`.
- The screen, a picture and a video use `buildFrame` through the stage. A layout has no clock and no state.
- The ribbon of the river has one formula in `river.ts` and one in the shader. Change both.

## Behaviour

- Photos play in pick order, 4 to 20 of them. A scene has 4 photos and lasts 12 s. The last scene can be short.
- Each photo is at the front or in the middle for 2 s or more (`turn` in `layout/common.ts`; `layout.test.ts`).
- No text over the photos. The album name shows only on the intro card of a video.
- The player is the Mosaic player with one face: its hold is all scenes.
- Units: the shorter side of a frame is 1080. A frame taller than wide is "upright".
- A card with `blur` 2.5 or more is a soft background picture and cannot be picked.
- Photo `i` uses texture layer `i % 12`: a moment shows 12 photos at most.
- A layer is 1536 px for a picture with a shorter side of 1440 px or more, else 1024 px (`layerPx`).
- A frame source loads its photos in `prepare(t)`. A video draws a frame only after that.
- Reduced motion: still moments with "Previous" and "Next", no play or music, and a silent video that moves.
- Video: 3840 by 2160, else 1920 by 1080, with the two PixdeX cards. Picture: 3840 by 2160.
- "Edit photos" and the "Pick photos" action replace the entry with pick mode (`?pick=1`).
- Back state: `slideshow:seed`, `time`, `paused`, `still`. Saved choices: `pixdex.slideshow.show`.

## Costs

- D1: the show reads only the album summary. The old pool read about 6 rows for each photo of the album.
- Worker CPU: no per-photo work.
- Thumbnails: 4 to 20 per show. Each is a proxy request, a D1 query and an R2 read. The browser keeps them for one
  year.
- Originals: 4 to 20 per show. Each is a proxy request, one access check (a photo and an album primary-key read) and
  a download through the tunnel. The browser keeps them for one hour. The preview card uses the same address.
- Memory: each view has 67 MB (1024 px) or 151 MB (1536 px) of texture (calculated). A 4K video adds a view.

The values below are from the earlier layouts (6 s scenes, 10 photos each). They are not measured again.

Chrome, Apple GPU, mock data (891 candidates, 60 JPEG pictures of 400 px):

| Value | Measured |
|---|---|
| Frames | Median 16.7 ms, longest 17.7 ms: all looks at 1280 by 850 (ratio 2) and 393 by 760 (ratio 3), `drift` at 2560 by 1080 |
| Video, 1 min, 3840 by 2160, music | 65.5 s, 191 MB, made in 45 s |
| Video, 2 min, 1920 by 1080, phone size and pause | 125.5 s, 158 MB, made in about 204 s |
| Picture | 3840 by 2160, 4.4 MB |
| JavaScript heap | 86 to 163 MB |
| Page chunk | 35 kB (14 kB gzip), loads only on the slideshow |

The table also comes from thumbnails only. Not measured: a real iPhone (touch, speed, memory, video save), real
photos and originals, and a video in a hidden tab.
