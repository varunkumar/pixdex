# People Galaxy

Agent notes. Read this file before you change this area. Update it with each change.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.
Design: [`2026-11-29-people-galaxy-design.md`](../superpowers/specs/2026-11-29-people-galaxy-design.md).

## Route `GET /people/galaxy`

- `worker/src/routes/galaxy.ts`. Returns `{ people, links }` as ids and counts. No names and no photo ids.
- Scope: faces with status `auto` or `confirmed`, not ignored, in albums that the viewer can see.
- Limits: 5 photos for each person, 100 people, 2 shared photos for each link, 600 links. A link stays only if it is
  one of the 6 strongest of either person.
- `years` uses the camera date. A photo without a believable date counts in `photos` only.
- Cache: `insights_cache`, topic `galaxy`, one row for each viewer. The key is the India date and a hash of the
  visible album names. Raise `GALAXY_VERSION` when the answer or a rule changes. A hit parses nothing.
- `GALAXY_LIMITER` allows 5 calculations in 60 s for each viewer (`namespace_id` 7410063). A hit does not count.
- `POST /insights/refresh` removes this row too.

## Route `GET /people/together?a=&b=`

- Returns `{ total, photos }`: at most 12 photos with both people, spread over the years (`spreadByYear`), oldest
  first, undated last. In one year the best combined score comes first.
- The faces of `a` drive the query. The browser sends the person with fewer photos as `a`.
- `TOGETHER_LIMITER` allows 30 requests in 60 s for each viewer (`namespace_id` 7410064). 0 rows written.
- The Worker maps at most 12 rows for each year (about 450 rows for 37 years).
- Rows read (local D1, 100 shared photos, 1,900 other faces of `b`): about 9.2 for each face of `a`. The walk and the
  probe read 3, the photo lookup 1, and the two window passes about 5. Grouping in the Worker would save the passes
  but would have no CPU limit.

## Costs

Local D1, 16,000 photos in 40 albums, 15,000 named faces on 7,500 photos, 100 people (2026-11-29):

- Galaxy calculation: 64,474 rows read, 1 row written (the cache), 19 to 27 ms SQL time, 10 kB answer (95 people, 90
  links). The target was 60,000 rows at most.
- Where the rows go: the walk of albums, photos and faces 38,600; one group for each photo 15,000; one group for each
  set of people and year 7,600; people, pairs and limits 3,300. A query grouped in index order or with a subquery for
  each photo did not read fewer rows.
- Cache hit: the visible albums and 1 cache row.
- Link photos: 812 rows for a person with 84 faces.
- Worker CPU: the answer is one text that the Worker passes on. A calculation also hashes the album names.
- Not measured: live rows and live CPU. Use `wrangler d1 insights` and `wrangler tail` after the deploy.

## Binding rules

- The query starts at the visible albums, then photos, then faces by photo. Do not start it at persons or faces: it
  would read the faces of other albums. `query-plans.test.ts` pins the plan.
- Keep all grouping and limits in SQL. The Worker passes the text on.
- Names come only from `GET /people`.

## Page

| File | Task |
|---|---|
| `src/galaxy/model.ts`, `groups.ts`, `layout.ts` | Visible data, groups and fixed places. No random values and no clock |
| `src/galaxy/timeline.ts`, `settings.ts` | The show as a function of one time, and the saved track and year time |
| `src/galaxy/camera.ts`, `scene.ts`, `spread.ts`, `pick.ts`, `unfold.ts`, `labels.ts` | One moment as flat lists in screen pixels, face spacing, taps and names. Pure |
| `src/galaxy/renderer.ts`, `shader.ts` | WebGPU: sky, stars, clouds, lines and faces, drawn from a scene |
| `src/components/galaxy/` | `GalaxyPage` (lazy route), `GalaxyShow`, `GalaxyStage`, `PersonCard`, `LinkView` |

- Route `/people/galaxy`, with `?person=<id>` to select one person at the start. The People page links to it with 2
  people of 5 photos, and a person page with 5 photos. Both need `navigator.gpu`.
- The page drops each id that `GET /people` does not list. Names come from `personOptions`.
- The player is the Mosaic player with one face: its hold is all years and the final hold. `player.ts` did not change.
- Face radius is 0.042 galaxy radii plus a part for the root of the photo count, 0.13 at most. The person with the most
  photos sets the scale. Test with counts of thousands: mock data with low counts hid a face of 99 px.
- `spreadFaces` keeps face centres apart on screen in each scene (100 dense faces: 0.8 ms in desktop Chrome). The selected face and moved faces stay, and others
  give way. Faint faces push nobody. It keeps no state, so keep it continuous: a turn must not make a face jump.
- A drag that starts on a face moves it in the plane of the screen (`moveOnScreen`), 1.6 radii out at most. The camera
  waits during the drag. Moved places stay in history state (`galaxy:moved`), also in the picture and video.
- A name does not show on another face: it goes below its face, else above, else it hides. The name of the selected
  person always shows.
- Names, the year and the link photos are HTML over the canvas. The renderer draws no text.
- Never draw inside a player listener. The stage stops its loop when locked, hidden or with reduced motion.
- A second finger makes a gesture a pinch, and that gesture never picks.
- Escape goes back one level: selection, then full screen, then the page.
- The link view asks once for each pair in a visit, with the person with fewer photos as `a`.
- The size of the WGSL `Uniforms` block must equal `UNIFORM_FLOATS`. `shader.test.ts` pins it. No unit test compiles
  the shader: check each shader change in a browser.

## Player, music, picture and video

- `GalaxyBar` uses the styles of the Mosaic bar. Reduced motion hides play, the timeline, music and the year time. It
  keeps the People list, the picture and a silent video.
- A change of the year time keeps the same year and the same share of it (`sameMoment`).
- A restored selection of a person or link that the data does not have counts as no selection.
- The year time is 1 to 5 s (default 2). The track and the time are saved for each viewer (`pixdex.galaxy.show`).
- The music has parts of about 8 s over the show (`galaxySpans`), not one part for each year.
- The leave warning of an unsaved video comes with `useShowExport`: see [mosaic](mosaic.md).
- Picture and video use `useShowExport` and `withCards`. Both draw the year and no names. A picture keeps the camera
  angle of the viewer and has no cards. A video turns its own camera (`orbit`) and has a card of 1.5 s at each end.
  Neither has a selection.
- The buttons show after each face picture loaded or failed.

## Measured

Chrome, Apple GPU, mock data (28 people, 15 years, 2 s for each year), 393 by 760 at pixel ratio 2:

- Video: 2160 px, 41.5 s, 117 MB, made in 77 s with an AAC track.
- Picture: 4000 by 4000 px, 3.7 MB.
- Bundle: the page chunk is about 34 kB (13 kB gzip) before the player bar.
- Estimate for 37 years at 5 s: about 195 s and 550 MB. Not measured, and probably too large for a phone.
