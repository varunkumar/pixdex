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
| `src/galaxy/camera.ts`, `scene.ts`, `pick.ts`, `unfold.ts`, `labels.ts` | One moment as flat lists in screen pixels, taps and names. Pure |
| `src/galaxy/renderer.ts`, `shader.ts` | WebGPU: sky, stars, clouds, lines and faces, drawn from a scene |
| `src/components/galaxy/` | `GalaxyPage` (lazy route), `GalaxyShow`, `GalaxyStage`, `PersonCard`, `LinkView` |

- Route `/people/galaxy`, with `?person=<id>` to select one person at the start. The People page links to it with 2
  people of 5 photos, and a person page with 5 photos. Both need `navigator.gpu`.
- The page drops each id that `GET /people` does not list. Names come from `personOptions`.
- The player is the Mosaic player with one face: its hold is all years and the final hold. `player.ts` did not change.
- Names, the year and the link photos are HTML over the canvas. The renderer draws no text.
- Never draw inside a player listener. The stage stops its loop when locked, hidden or with reduced motion.
- A second finger makes a gesture a pinch, and that gesture never picks.
- Escape goes back one level: selection, then full screen, then the page.
- The link view asks once for each pair in a visit, with the person with fewer photos as `a`.
- The size of the WGSL `Uniforms` block must equal `UNIFORM_FLOATS`. `shader.test.ts` pins it. No unit test compiles
  the shader: check each shader change in a browser.
