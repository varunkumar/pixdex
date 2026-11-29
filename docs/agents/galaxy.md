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

## Binding rules

- The query starts at the visible albums, then photos, then faces by photo. Do not start it at persons or faces: it
  would read the faces of other albums. `query-plans.test.ts` pins the plan.
- Keep all grouping and limits in SQL. The Worker passes the text on.
- Names come only from `GET /people`.
