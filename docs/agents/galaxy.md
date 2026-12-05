# Agent: People Galaxy

Read this file before you change the Galaxy or `/people/galaxy`, `/people/together`. Read [shows](shows.md) for the
player, music and video. The core rules are in [`AGENTS.md`](../../AGENTS.md). Design:
[people galaxy](../superpowers/specs/2026-11-29-people-galaxy-design.md).

## Parts

| File | Task |
|---|---|
| `worker/src/routes/galaxy.ts` | `GET /people/galaxy` and `GET /people/together?a=&b=` |
| `src/galaxy/model.ts`, `groups.ts`, `layout.ts` | Visible data, groups, fixed places. No random values or clock |
| `src/galaxy/timeline.ts`, `settings.ts` | The show as a function of one time; saved track and year time |
| `src/galaxy/camera.ts`, `scene.ts`, `spread.ts`, `pick.ts`, `unfold.ts`, `labels.ts` | One moment as flat lists in screen px. Pure |
| `src/galaxy/renderer.ts`, `shader.ts` | WebGPU: sky, stars, clouds, lines, faces |
| `src/components/galaxy/` | `GalaxyPage` (lazy route), `GalaxyShow`, `GalaxyStage`, `PersonCard`, `LinkView` |

## Rules

- Faces count only with status `auto` or `confirmed`, not ignored, in albums that the viewer can see.
- The query starts at visible albums, then photos, then faces by photo. Do not start at persons or faces, because it
  would read faces of other albums. `query-plans.test.ts` pins the plan.
- Keep all grouping and limits in SQL. The Worker passes the text on.
- Names come only from `GET /people`. The page drops each id that it does not list (`personOptions`).
- `GALAXY_LIMITER` allows 5 calculations in 60 s per viewer (`namespace_id` 7410063). A cache hit does not count.
- `TOGETHER_LIMITER` allows 30 requests in 60 s per viewer (`namespace_id` 7410064).

## Behaviour

### `GET /people/galaxy`

- Returns `{ people, links }` as ids and counts. No names or photo ids.
- Limits: 5 photos per person, 100 people, 2 shared photos per link, 600 links. A link stays only if it is one of the
  6 strongest of either person.
- `years` uses the camera date. A photo without a believable date counts only in `photos`.
- Cache: `insights_cache`, topic `galaxy`, one row per viewer. Key: India date and a hash of visible album names.
- Raise `GALAXY_VERSION` when the answer or a rule changes. `POST /insights/refresh` removes the row.

### `GET /people/together?a=&b=`

- Returns `{ total, photos }`: at most 12 photos with both people, spread over years (`spreadByYear`), oldest first,
  undated last. In one year the best combined score comes first.
- The faces of `a` drive the query, so the browser sends the person with fewer photos as `a`.
- The link view asks once per pair in a visit. 0 rows written.

### Page

- Route `/people/galaxy`, `?person=<id>` selects a person. The People page links to it with 2 people of 5 photos, a
  person page with 5 photos. Both need `navigator.gpu`.
- The player is the Mosaic player with one face: its hold is all years and the final hold.
- Face radius: 0.042 galaxy radii plus a part for the root of photo count, 0.13 at most. The largest count sets the
  scale. Test with counts in thousands: low mock counts hid a face of 99 px.
- `spreadFaces` keeps face centres apart on screen (100 dense faces: 0.8 ms, desktop Chrome). Selected and moved faces
  stay, faint faces push nobody. It keeps no state: keep it continuous, so a turn does not make a face jump.
- A drag that starts on a face moves it in the screen plane (`moveOnScreen`), at most 1.6 radii. The camera waits.
- Moved places stay in history state (`galaxy:moved`), also in the picture and video.
- A name does not cover another face: below its face, else above, else hidden. The selected name always shows.
- Names, year and link photos are HTML over the canvas. The renderer draws no text.
- The stage stops its loop when locked, hidden or with reduced motion.
- A second finger makes a pinch, and a pinch never picks.
- Escape goes back one level: selection, then full screen, then the page.

### Player, picture and video

- `GalaxyBar` uses the Mosaic bar styles. Reduced motion hides play, timeline, music and year time. It keeps the People
  list, the picture and a silent video.
- Year time 1 to 5 s (default 2). Track and time are saved per viewer (`pixdex.galaxy.show`).
- A year time change keeps the same year and share (`sameMoment`).
- A restored selection that the data does not have counts as none.
- Music has parts of about 8 s (`galaxySpans`), not one per year.
- Picture and video use `useShowExport` and `withCards`. Both draw the year and no names, with no selection.
- A picture keeps the viewer's camera angle and has no cards. A video turns its own camera (`orbit`) with a 1.5 s card
  at each end.
- The buttons show after each face picture loaded or failed.

## Costs

Local D1, 16,000 photos, 40 albums, 15,000 named faces on 7,500 photos, 100 people (2026-11-29):

| Value | Measured |
|---|---|
| Galaxy calculation | 64,474 rows read (target 60,000), 1 written (cache), 19 to 27 ms SQL, 10 kB answer (95 people, 90 links) |
| Row split | Album, photo, face walk 38,600; per photo group 15,000; per set of people and year 7,600; people, pairs, limits 3,300 |
| Cache hit | The visible albums and 1 cache row |
| Link photos, person with 84 faces | 812 rows |
| Together (100 shared photos, 1,900 other faces of `b`) | About 9.2 rows per face of `a`: walk and probe 3, photo 1, two window passes 5 |

- A query grouped in index order, or with a subquery per photo, did not read fewer rows.
- Grouping `together` in the Worker would save the window passes but would have no CPU limit. It maps at most 12 rows
  per year (about 450 for 37 years).
- Worker CPU: the answer is one text that the Worker passes on. A calculation also hashes the album names.
- Not measured: live rows and CPU. Check with `wrangler d1 insights` and `wrangler tail`.

Chrome, Apple GPU, mock data (28 people, 15 years, 2 s per year), 393 by 760 at ratio 2:

- Video: 2160 px, 41.5 s, 117 MB, made in 77 s with AAC. Picture: 4000 by 4000 px, 3.7 MB.
- Page chunk about 34 kB (13 kB gzip) before the player bar.
- Estimate for 37 years at 5 s: about 195 s and 550 MB (not measured, probably too large for a phone).
