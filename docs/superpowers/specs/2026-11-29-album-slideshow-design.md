# Album slideshow: design

Date: 2026-11-29. Size: project. Pull request 2 of 2, after the [leave warning](2026-11-29-leave-warning-design.md).
Read first: [mosaic](../../agents/mosaic.md), [galaxy](../../agents/galaxy.md), [albums](../../agents/albums.md).

## Intent

A "wow" show of the memories of one album: a moving collage with rich visual elements, for iPhone (Chrome) and desktop,
with the same player features as the other shows. It must not use originals.

## Goals

- Play, timeline, music, picture, video, full screen and the PixdeX video cards.
- Three looks that the viewer can pick. Icon buttons and the existing colours.
- A high-resolution 16:9 video.
- Touch and mouse. WebGPU.

## Non-goals and anti-goals

- No originals, on the screen, in the preview card, in a picture or in a video.
- No names, captions, dates or other text over the photos. The album name shows only on the intro card of a video.
- Not every photo of a large album.
- No new storage, migration or agent change.

## Approaches

| Subject | Options | Picked |
|---|---|---|
| Picture quality | Originals; new previews in R2; thumbnails | **Thumbnails** (owner). Many small photos hide the softness. |
| Selection | A candidate pool and a pick in the browser; a new Worker pick for each play; paging `/search` | **Pool**. One request. Replays are free. |
| Drawing | New WebGPU renderer; 2D canvas; extend the galaxy renderer | **New renderer**. iPhone canvas has no blur filter. The galaxy draws only round faces. |

## Looks

Mock images used placeholder pictures. All three drop the text that the mocks had.

| Look | Description |
|---|---|
| Depth drift (default) | Photo cards in 3 depth layers over a dark brand gradient, light trails and particles. One card comes forward with a glow, then drifts back. Back layers are blurred. |
| Memory table | Prints with white borders and tape on a warm wooden table, soft shadows. The camera glides. New prints drop in. |
| Story river | A ribbon of light in the brand colours, in date order. Cards hang from points on it. The camera follows. A blurred photo fills the back. |

## Route `GET /albums/slideshow?name=<album>`

- Answer: `{ total, photos: [{ id, hash, bucket, rank }] }`, photos in date order. No names, paths or dates.
- Scope: `scopeFor`. An album that the viewer cannot see gives 404. An empty or missing name gives 400. Never trim it.
- The photos form 100 equal groups by their place in date order (`ROW_NUMBER`). Each group keeps its 9 best by
  `COMBINED_SCORE_SQL`. At most 900 photos. Photos with no date come last, with their share of the groups. (Changed
  during the build: one group of undated photos gave an album with no dates only 9 photos.)
- One statement. It must use `idx_photos_album_cover` as a covering index. SQL builds the JSON, and the Worker passes
  the text on. Pin the plan in `query-plans.test.ts`.
- Add it to the Pages proxy GET allowlist.
- `SLIDESHOW_LIMITER`: 20 requests in 60 s for each viewer, `namespace_id` 7410065. No binding means no limit.
- Browser: query key with the viewer email and the album, `staleTime` Infinity, `retry: false`.

## Show

- Length: 1 (default), 2 or 3 minutes (owner). A scene lasts 6 s and brings 10 new photos: 100, 200 or 300 photos.
- The browser picks from the pool with a seed. It takes turns over the groups, so the show covers the whole date range.
  A better score has a higher chance. The final order is date order.
- The same seed gives the same photos and layout. Layouts have no clock and no other random source.
- Screen, picture and video use one path: layout(look, seed, shape, time) gives a flat list of sprites.
- Every shape shows the same photos in the same scene. On an upright screen, they are larger and enter in turn, so fewer
  show at one moment. The video is always 16:9.
- A sprite is at most about 700 px wide in a 1920 px frame (twice that in 4K), to limit softness.
- The player is `player.ts` with 1 face, as in the galaxy. Its time covers a 2.5 s intro and the scenes. No change to
  `player.ts`. It stops at the end, and play starts again.
- Timeline: one block for each scene. Left and right keys and swipes go to the previous or next scene. Space plays or
  pauses. Escape goes back one level: card, full screen, page.
- Music: the 5 tracks and "Off", with `composer.spans` and parts of about 8 s.

## Page

- Entry: an icon button in the album header row. It shows with `navigator.gpu` and 12 photos or more, for owners and
  viewers. The show uses the whole album and ignores the page filter.
- Route `/albums/:name/slideshow`, lazy, in a modal dialog like the other shows.
- Controls: full screen, close, play, timeline, time, look, length, music, new mix (new seed), picture, video.
- A tap or click on a photo pauses and opens the preview card with the thumbnail, "Open photo" and "Close".
- Reduced motion: no play, no music, still scenes with previous and next, silent video.
- Look, length and track are saved for each viewer (`pixdex.slideshow.show`). Time, pause and seed are Back state.
- New code: `src/slideshow/` and `src/components/slideshow/`.

## Changes to shared code (agreed)

Mosaic and Galaxy output must not change. Their tests must pass.

| Part | Change |
|---|---|
| `videoChoice`, `cards.ts`, `capture.ts` | Width and height, not one size |
| `FrameSource` | Optional `prepare(t): Promise<void>`. The video loop awaits it. No timer or animation frame in it. |
| `useShowExport` | Passes the size. Holds a screen wake lock while a video builds (all shows). |
| `TileCard` | An option that stops the original load. **New in this document.** |

Reused with no change: `player.ts`, `music/`, `useFullView`, `VideoProgress`, `MusicPanel`, `Control`, `videoStore.ts`.
The leave warning comes with `useShowExport`.

## Picture and video

- Picture: PNG of the moment, 3840 x 2160, no cards.
- Video: MP4, H.264, 60 fps, with AAC. Intro card (1.5 s, album name), the show, end card (1.5 s).
- Desktop: 3840 x 2160 at 24 Mbit/s, else 1920 x 1080 at 10 Mbit/s.
- Phone (owner): 4K for 1 minute only. 2 and 3 minutes use 1080p.

| Video (estimate, not measured) | Size | Mac | iPhone |
|---|---|---|---|
| 1 min, 4K | 180 to 230 MB | 0.5 to 2 min | 2 to 4 min |
| 3 min, 4K | 540 to 680 MB | 1.5 to 6 min | not offered |
| 3 min, 1080p | about 230 MB | 1 to 3 min | 5 to 8 min |

## Memory and loading

- Load the thumbnails of the picked photos, 12 at a time. Play starts after the first scenes are ready.
- Keep GPU textures only for the previous, current and next scene (about 30 photos).
- A failed thumbnail leaves its place empty. If all fail, show a message with "Retry".

## Cost

- D1: about 3 to 5 rows read for each album photo (estimate): 9,000 to 15,000 for 3,000 photos. 0 written. Once for each
  visit. Measure on local D1. Tell the owner if 3,000 photos read more than 20,000 rows.
- Worker CPU: one text passed on. Target under 10 ms. Check with `wrangler tail` after the deploy.
- Requests: 1 route, then 1 thumbnail request for each new photo (proxy, 1 D1 access query, 1 R2 read): about 4 MB for
  100 photos. The browser keeps thumbnails for one year.
- Originals: none from the show. "Open photo" goes to the photo page, which behaves as today.

## Privacy

The route returns only photos of a visible album. A viewer of a shared album can save a picture and a video. The files
stay after the share ends, as for the other shows.

## Limits

- Thumbnails are 400 px, so large photos look soft in 4K.
- Old thumbnails can show sideways (sensor frame).
- Near-equal burst photos can show together.

## Calls of the builder (change them in review)

- A small album: the show is shorter (1 scene for each 10 photos). A length shows only if the album can fill more than
  the length below it.
- "New mix" button, tap behaviour, entry rule, limiter, 100 groups of 9, and the whole-album rule.
- Renderer details, particle counts and exact layout numbers. The screen renders at a pixel ratio of 2 at most.

## Checks

- Worker: scope for a shared viewer, 404, limits, undated photos, query plan, rows on 3,000 and 16,000 photos.
- Frontend: pure tests for the pick, layouts and timeline. Component tests for controls, entry, reduced motion and Back.
- Browser, on a mock album of 3,000 photos: each look, upright phone, sideways phone, desktop, ultrawide, pixel ratios
  1, 2 and 3, full screen, a picture and a video in 4K and 1080p. Frame times and memory.
- The owner checks touch, video save and the leave warning on the iPhone.
- Documents: new `docs/agents/slideshow.md`, its row in `AGENTS.md`, `docs/browsing.md`, notes for the shared changes.
