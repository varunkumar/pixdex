# Mosaic: the face of a person made of photos

Agent notes. Read this file before you change this area. Update it with each change.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.
Design: [`2026-11-28-living-mosaic-design.md`](../superpowers/specs/2026-11-28-living-mosaic-design.md).

## Parts

| File | Task |
|---|---|
| `worker/src/routes/mosaic.ts` | `GET /people/mosaic?ids=`: 1 to 4 people, at most 400 photos, ids and thumbnail addresses only |
| `src/mosaic/layout.ts` | Grid, colour match, tile order, portrait cut. No random values |
| `src/mosaic/show.ts` | Phases and times as a reducer |
| `src/mosaic/board.ts` | Board rectangle, pointer to cell, shared constants |
| `src/mosaic/saved.ts` | Saved photo lists in `localStorage` (`pixdex.mosaic`) |
| `src/mosaic/pictures.ts` | Thumbnail and portrait loading, 12 at a time |
| `src/mosaic/renderer.ts`, `shader.ts` | WebGPU drawing: one instanced quad per tile, 20 by 20 picture atlas with 4 mip levels |
| `src/mosaic/support.ts` | `hasWebGpu`. Keep it apart, so the person page does not load the renderer |
| `src/components/mosaic/` | `MosaicPage` (lazy route), `MosaicStage`, `TileCard`, `MosaicControls` |

## Behaviour

- The person page shows the "Mosaic" icon only with a cover, 12 photos or more, and `navigator.gpu`.
- Route: `/people/:id/mosaic?with=<id>,<id>`. The page keeps at most 3 visible others from `with`.
- The flight starts only after the renderer and the portrait are ready (`ready` event). This keeps the show times and
  the renderer times together.
- Photos that load after the intro fade in. A new layout at rest counts as a face change (`move` event): no lens and
  no picks. An intro that ends on its own sends no new layout.
- "Retry" after a picture failure asks the server for a new list. A failed request keeps the saved list.
- Times: the flight starts at 60% of the pictures or after 3 s. Intro 3.5 s. Next face after 8 s. A face change
  takes 1.8 s. The show waits while the lens or card is active, and 3 s more.
- Grid: 56 by 56 tiles. Below 700 px width: 40 by 40. The page reads the width once.
- Reduced motion: no intro, no automatic change, a cross-fade between faces, no pause or replay icon.
- Back state (`useHistoryState`): `mosaic-face` (person id), `mosaic-paused`, `mosaic-seen`.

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
- Pictures: the first show requests up to 400 thumbnails and 4 covers. Each thumbnail is one proxy request, one D1
  query and one R2 read. The browser keeps thumbnails for one year.
- Chrome, Apple GPU, 1280 by 850 at pixel ratio 2, 3,136 tiles: median frame 16.7 ms in the intro and in a face
  change. 95% of frames took 18 ms or less. The longest frame took 18.7 ms.

Not measured: live D1 rows, live Worker CPU, a real phone, and thumbnail reuse from the browser cache (the mock sends
`no-store`). Check the live route with `wrangler tail` and `wrangler d1 insights`.
