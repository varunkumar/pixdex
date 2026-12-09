# Agent: dashboard insights, "On this day" and daily pick

Read this file before you change these routes, their cache or their SQL.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.

## Parts

| Part | Contents |
|---|---|
| `worker/src/routes/insights.ts` | `BUILDERS` (topics) and the refresh offsets |
| `worker/src/insights/` | One builder per topic (`time.ts`, `gear.ts`, `wildlife.ts`, `people.ts`, `places.ts`) |
| `worker/src/routes/daily-pick.ts` | The daily pick |
| Migration `0024` | `insights_cache`: one row per user and cached part |
| `worker/test/insights-isolation.test.ts`, `insights-cost.test.ts` | Isolation and row limits |

All routes use `requireReadToken` and are in the proxy allowlist. The POST is in the write allowlist.

| Route | Contents |
|---|---|
| `GET /insights/:topic` | `{ day, facts }`. Unknown topic: 404 |
| `GET /insights/on-this-day?date=YYYY-MM-DD` | `{ date, years: [{ year, photos }] }`. Date within 2 days of India date, else 400 |
| `POST /insights/refresh` | Body `{}`. Deletes the caller's rows older than 5 minutes, returns `{ removed }` |

## Rules

- Scope: only albums that the caller owns (`ownedSql`). Shared albums never count.
- Read isolation: a topic reads only the caller's photos, through album or person indexes. A reason: the test adds a
  second user and fails on a changed answer, a table scan or more rows.
  - Do not add `+` to the album column of a topic query.
  - Do not drive "On this day" from `idx_photos_date_time`, which reads every user's photos of those dates.
- `date_time` is camera time with no zone. Do not add an offset. `datedCte` drops junk dates (before 1990, after
  tomorrow, unreadable). Only `indiaDate` ("today") uses India time.
- The cache holds ids and numbers, never photo rows or names. Each read loads them again and checks ownership.
- Raise `INSIGHTS_VERSION` when a definition or a cached shape changes. The GET writes only the caller's rows.
- Keep the refresh offsets 5 days apart (time 0, gear 5, wildlife 10, people 15, places 20, gear recipe 25), so a
  regular visitor calculates one part per visit.
- Do not make a date text for each year and date in "On this day". That used about 2,000 date operations. A test limits
  the number of date texts.
- Keep People grouping in SQL. Do not move it to the Worker (CPU).
- "On this day" must search the `(album, date_time)` index per owned album and range (`query-plans.test.ts`).

## Behaviour

### Cache

- A row is valid for one `day` key and one `INSIGHTS_VERSION`. A tile part is calculated once per 30-day cycle
  (`periodStart`).
- An empty answer is stored as `empty:<day>` for that day only. The `gear-recipe` row (no route) uses it when there
  are too few photos.
- A new share or owner edit shows at the next refresh. A deleted person or "On this day" photo drops at once. Counts
  and place names in tiles stay until the next refresh.

### "On this day"

- One window of date plus or minus 1 day for each year from 1990, 12 photos per year by combined score.
- 29 February counts as 28 February.
- One calculation covers a 7-day block (`blockStart`). `ON_THIS_DAY_SQL` gives the 12 best per camera day, and the
  Worker gives them to the seven dates. It matches rows by day number (`dayNumber`), with two date texts per earlier
  year and block year (`blockRanges`).

### Topics (a fact below its minimum is not returned)

| Topic | Statements | Facts and minimums |
|---|---|---|
| `time` | 1 | `top-month`, `top-weekday` (100 dated photos); `records` (10 shooting days); `shifts` (4 years of 100 photos) |
| `gear` | 3 | `top-lens` (20 hits); `hit-rate` (2 lenses of 50, top 4); `recipe`, `zoom`, `burst`, `progress`, `cameras` |
| `wildlife` | 1 | `life-list` (5 species); `best-chance` (top 3 species, plus one tiger and one leopard, of 30 photos each) |
| `people` | 1 | `together` (top 3 pairs, 10 shared photos); `missed` (20 photos, last over 365 days ago) |
| `places` | 1 | `travel` (100 GPS photos); `places` (20 photos with a place, top 3 by days) |

- `shifts`: the newer half takes the extra year. It is absent when the peak month is equal.
- Gear `recipe`: weekday, 2-hour slot and focal group of 100 photos. It ranks cells by the low end of the 95% interval
  of the hit rate (Wilson), because the best of about 400 cells is often a lucky small one. The low end must beat the
  average. Times are camera times: a camera with a wrong clock gives a wrong slot. Its own cache part.
- `zoom`: most used lens with max 1.5 times min or more, and 100 photos. `burst`: a new moment after 2 s per camera,
  2 years of 100. `progress`: 2 years of 100. It shows photos for each year, with no score. The camera is context.
  `cameras`: 2 with 20 photos, top 6.
- A hit is a combined score of `HIT_SCORE` (7) or more (16% of the live library, 2026-11-28). Change the "7+" text in
  `factText.ts` with it.
- `life-list`: the year is the current one if it added a species, else the year before.
- `best-chance`: one item for each of the top 3 species, plus the most photographed tiger and leopard (name match).
  The slot is within the species' busiest month. Bad `species` text counts as none.
- People: own people only, `auto` and `confirmed` faces, never ignored. `hydrateFacts` resolves names with
  `PERSON_NAME_SQL` on each read and drops deleted people. `PEOPLE_SQL` starts from the caller's persons.
- Places: dated photos only, GPS 0,0 skipped. `travel` goes from the 0.1 degree cell with the most days to the farthest
  cell. `places` counts places new this year, else the year before.
  With 0 new, the tile shows "Top places" with no "new" count. The agent gives place names (`photos.place`).

### Daily pick

- For nature, wildlife and landscapes: photos whose subjects or description mention a person are never picked (text
  match, because the index has no people field).
- It avoids the album of the latest pick, unless no other album has a candidate. No candidate: 404.
- At most 200 candidates (`PICK_CANDIDATES`), recently picked last. One write, only when the photo is in an album that
  the user owns.

## Costs

Plan: on 2026-11-28 the account used the Workers Paid plan. The free limits (10 ms CPU, 5M rows per day) apply if it
returns to the free plan.

### Rows read

- One pass without a sort reads about 1 row per photo, a `GROUP BY` 2, the burst window 5. Use few statements. A
  `MATERIALIZED` CTE with a row per photo, grouped twice, costs more than two statements. A small one does not.
- Local (`insights-cost.test.ts`, 2,000 photos, 500 faces): all parts 31,225 (before 51,422). Gear 18,181, Time
  4,059, Wildlife 2,859, People 1,543, Places 2,282. The test holds a limit per topic.
- Local People fix (281 sets, 6,582 faces): 18,084 to 24,421 rows, in the same SQL time.

| Live, 2026-11-28, `wrangler d1 execute` | Rows |
|---|---|
| Every visit of a new day before the 30-day cycle (15,768 photos) | 447,641 (Gear 218,126, People 97,747, Wildlife 44,281) |
| One calculation of every part (15,796 photos) | 269,035 |
| Of which Gear | 143,851 (main 95,591, zoom 16,572, recipe 31,688) |
| Of which Time, People, Wildlife | 31,992, 31,194, 23,734 |
| Of which "On this day" (one week), Places | 20,008, 18,256 |

- The live rows are from before the People CPU fix. People now reads about 37,000 (estimate), about 275,000 for all.
- Per user per day: about 11,200 rows on average, about 112,000 on the Gear day (132,000 with a new "On this day"
  block).
- A refresh calculates every part in one visit (about 275,000, estimated). The 5-minute limit stops repeated clicks.
- A cached full visit reads 266 rows for 77 shown photos. Each calculation writes one cache row.
- "On this day" reads one row per owned album and range, plus about 5 per photo in the 11-day ranges, once in 7 days.
  This is the price of read isolation.

### Worker CPU (live, `wrangler tail`, ms, single samples, 2026-11-28)

| Part | Before the cycle | Cycle: first run, refresh | CPU fix: two refreshes |
|---|---|---|---|
| On this day | 8 | 21, 17 | 5, 10 |
| People | 4 | 14, 10 | 3, 5 |
| Gear | 10 | 12, 11 | 8, 14 |
| Wildlife | 5 | 8, 9 | 5, 9 |
| Places | 5 | 8, 5 | 3, 7 |
| Time | 5 | 7, 5 | 3, 5 |

- Refresh request: 0 to 9 ms. Cached reads: 1 to 6 ms (one `time` read 11 ms).
- The high "cycle" values came from date operations in "On this day" and grouping in the Worker in People.
- Local first call (Node, stub database, median of 41): "On this day" 3.2 to 1.5 ms (one date before the cycle: 1.0),
  People 2.2 to 0.1 ms.
- The Worker groups Places, Wildlife, Gear and "On this day" rows. People does no grouping.
- `wrangler d1 insights` is sampled. For exact rows, run the query with `wrangler d1 execute` and read `meta.rows_read`.
