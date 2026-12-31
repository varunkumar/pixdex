# Agent: search, timeline, dates and AI Search

Read this file before you change search, the timeline, date filters or AI Search.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.

## Parts

| Part | Contents |
|---|---|
| `worker/src/routes/search.ts`, `search/synonyms.ts` | `GET /search`: FTS5 with synonym expansion |
| `search/wildlife-synonyms.json`, `search/word-families.json` | Category words and word families |
| `worker/src/routes/timeline.ts` | `GET /timeline`, `GET /timeline/buckets` |
| `worker/src/db/dateFilter.ts`, `db/cameraTime.ts` | Date filters and camera time |
| `src/components/Timeline.tsx`, `Search.tsx`, `AiResults.tsx` | The pages |
| `src/components/omnibox/`, `hooks/useOmniboxData.ts`, `services/omnibox/`, `services/dateQuery.ts` | Search box |
| `src/services/aiSearch/`, `hooks/usePromptApiSupport.ts` | AI Search pipeline |

[Frontend](frontend.md) has the search box rules.

## Rules

- AI Search runs only in the browser. It uses `GET /search` and thumbnail reads. Do not add a route or an allowlist
  entry.
- `known=` and `people=` are AND filters. They share a cap of 5. People come first and the Worker drops extras.
- `species=` is an AND filter too, 5 at most, with one index probe for each name.
- People filters count only `auto` and `confirmed` faces.
- Quote every FTS term.
- `from`, `to` and `onThisDay` use one parser (`db/dateFilter.ts`) for search and timeline.
- `photos.date_time` is camera clock time with no zone. Do not convert it to a browser time zone.

## Behaviour

### Search

- Filters: text, album, `people=<id>,<id>`, `known=<Q-id>,...`, `species=<scientific name>,...`, `colors=` and dates.
  [Colors](colors.md) has the color filter, its order and its UI.
- Synonyms apply at query time, so a change needs no re-index.
- Category words (for example "big cat" to leopard and tiger) and word families match on word boundaries with plurals
  folded.
- A "hard" family holds nouns and places. A "soft" family holds actions.
- Search tries tiers until one finds photos:
  1. All groups (AND).
  2. All groups without the soft action groups.
  3. Any group (OR, ranked by bm25).
- Negation (`searchPlan`): "without", "no", "not", "except", "excluding", "exclude", "minus", "sans" or a
  leading "-" marks the next group as excluded. "or", "nor" and "and" carry it to the group after. Other words end it.
- Excluded groups keep their family and category expansion. They become one FTS5 `NOT search_primary : (...)` on
  every tier, so the OR tier cannot bring an excluded photo back.
- With only excluded groups, the route subtracts them with `photos.rowid NOT IN (SELECT rowid FROM photos_fts ...)`.
- "wild" with other words becomes an excluded group: the hard family that holds "captive". Alone, it is a word.
- The vision prompt (`analyzeImage.ts`, `AppleDescribe.swift`) asks for the tag "captive" for an animal in a zoo,
  cage, aviary, enclosure or tank. Photos indexed before 2026-12-10 have no such tag; their zoo, enclosure and cage
  words do the same job.
- The captivity family, the one-way `people`, `person`, `vehicle`, `car`, `boat` and `dog` categories, and the
  spelling and plural families (sari, diwali, men, women) come from the most used subjects of the library
  (2026-12-10). `npm run vocab-report` in `worker/` lists the top words that no group covers (one read of
  `photos`, by hand only).
- If the result comes from the OR tier (`anyTier`), the response has `partial: true`. The Search page then shows a
  note above the grid.
- Colour words have families (red, crimson, scarlet). Filler such as "shade" or "background" is ignored.
- Colours are a list for the whole photo, not for a region. These are the vision model's words, not the
  dominant colors of [colors](colors.md).
- To extend the dictionaries, count the values in use:
  `SELECT lower(value), COUNT(*) FROM photos, json_each(photos.subjects) GROUP BY 1 ORDER BY 2 DESC` (also `tags`).
- `photos_fts` has `search_text` (everything) and `search_primary` (subjects, tags, colours, caption, owner overrides).
- Ranking is `bm25(photos_fts, 1.0, 4.0)`, so primary matches rank higher (migration `0008`).
- Ingest, `PATCH photos/:id` and `ingest/rating` write `search_primary` (`primaryTextForRow`).

### Timeline

`GET /timeline` returns `{ groups: [{ key, total, shown, photos }], nextCursor }`, newest first.

| Parameter | Values |
|---|---|
| `zoom` | `year`, `month` (default), `day` |
| `groups` | 1 to 24, default 6 |
| `cursor` | The last key of the previous page |
| Filters | `album`, `people`, `known`, date filters |

| Zoom | Group | Photos shown |
|---|---|---|
| `day` | day | All. The `undated` group is last |
| `month` | month | Score 6.0 or more (`HIGHLIGHT_THRESHOLD`), topped up to the best 3 (`MIN_PER_GROUP`) |
| `year` | month | The best 6 (`YEAR_CAP`) |

- Unrated photos show only at day zoom.
- A photo has a date only if `date_time` starts with a full `YYYY-MM-DD`.
- With `to` set, undated photos fail the date filter. "Back to latest" clears `to`.
- `GET /timeline/buckets` returns `{ buckets: [{ month, total }], undated }` for the scrubber.
- The UI keeps zoom in the URL. Ctrl+wheel and pinch change it.
- A zoom change away from the newest month also writes `to` (end of the active month) in the same replace navigation.
- The scrubber labels months and years. Year labels are at least 12 px apart.
- A failed first page or next page shows a Retry button.

### Date filters and camera time

- `from` and `to` are inclusive `YYYY-MM-DD`. `onThisDay` is `MM-DD` and allows 29 February.
- Bad values, `to` before `from`, or `onThisDay` with `from` or `to` give 400 `{ error }`.
- `/timeline` also gives 400 for a bad `zoom` or `groups`.
- The agent sends `YYYY-MM-DDTHH:MM:SS` from the EXIF text. See [indexing](indexing.md).
- `POST /ingest/photo` converts a `Z` value from an old agent (`db/cameraTime.ts`, plus 330 minutes).
- Groups, buckets, filters and insights use the stored value. The UI shows the stored day in every browser zone.
- "Today" for insights is the India date. The search "Today" chip uses the browser's local date.

### AI Search

- It exists only where Chrome's Prompt API (Gemini Nano) is available. "Ask AI", Cmd+Enter and "Add keywords" need it.
- "Add keywords" opens the keyword row without a model call. "Search again" commits the typed keyword, with no model
  call.
- Enter in the search bar stays a plain search. `/ai-search` redirects to `/search?mode=ai` (`LegacyAiRedirect.tsx`).
- URL state: `mode=ai`, `q`, `kw`, `hidePeople=0`, `room=0`, plus `album`, `people`, `known`, `from`, `to`, `onThisDay`.
- An old `people=0` on `/ai-search` becomes `hidePeople=0`, because `people` is now a list of person ids.

Pipeline (`pipeline.ts`):

1. The model expands the phrase into keywords (`promptApi.ts`).
2. One `GET /search` per keyword (by rating, 100 results) and one library total, all with the active filters.
3. Each keyword hit adds `log(libraryTotal / keywordTotal)` to the photo score (`ranking.ts`).
4. Optionally drop people photos: stored `subjects` and `tags` against a word list, not face data.
5. Keep the top 150 and normalise the keyword score to the best (`renormalize`).
6. If "leave room for text" is on, measure calm space on each thumbnail in a canvas (`textSpace.ts`).
7. Final score: `1.0 x keyword + 0.6 x space + 0.15 x rating/10`. Show the top 48.

## Costs

### Search box (measured with `EXPLAIN QUERY PLAN` on the test D1)

| Request | When | Rows |
|---|---|---|
| `GET /people`, `/people/known`, `/albums` | Once per page load, cached 5 minutes, shared with Timeline | As before |
| `GET /search?...&limit=1` ("Add both" count) | Once per new set of top matches, after 150 ms | One filtered count |
| AI keyword searches | N keywords plus one total | Filters only narrow the scans |

- In AI mode, each chip change runs the whole pipeline again, up to 150 thumbnail reads (one D1 read each).
- The `total` `COUNT(*)` covers every match, so `limit=1` does not make the count cheaper.
- No plan scans `photos` or `faces`. Album and dates use `idx_photos_album_cover`.
- People use `idx_faces_person_status_created`. Known uses `idx_faces_known_shown`.
- `onThisDay` cannot use an index, so its cost follows the size of the filtered set.
- The test D1 has no `ANALYZE` data. Real D1 rows and CPU are not measured.

### Excluded words (measured on the production D1, 2026-12-10, about 30K photos)

| Query | Rows read | D1 time |
|---|---|---|
| `birds without cages` (count before and after the NOT) | 6,272 | 10 ms |
| `no people` (only excluded words, `NOT IN` count) | 63,376 | 53 ms |

- With words to find, the NOT is part of the one MATCH. It adds no query and reads only FTS index pages.
- With only excluded words, the request reads every visible photo twice (page and `COUNT(*)`), as other filtered
  searches do. It is rare. If it becomes common, cache the total.
- 58 bird photos keep a captivity word only in `search_text` (often "zoo" from the album). They stay in the results
  by design.

### Timeline

- Pages use `idx_photos_date_time`. With a cursor, they read only older rows and the page's own date range.
- The first page reads every dated row.
- The undated group at day zoom reads the whole table, but only after the dated days end.

### Scoped lists

- A scoped search ordered by `date_time` reads and sorts every visible row per page (see `TODO.todo`).
- If rows read rise with more users, try a different order or an `album_shares(email, album)` table.

## Search shortcut

`useSearchShortcut` in `Layout.tsx` opens Search and focuses `[data-search-box]` with `⌘K` (Mac) or `Ctrl+K`.
Do not take `Ctrl+K` on a Mac: it edits text.
