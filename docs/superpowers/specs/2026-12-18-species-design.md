# Species page, species override and Honeycomb changes

Status: waiting for approval. Date: 2026-12-18.

## Intent

The owner wants Wildlife to match People and the other features.

- Many photos have a wrong species. The owner must be able to correct or remove it.
- The Wildlife browse page is a poor fit. It loads 160 photos and groups them in the browser.
- Honeycomb jumps from a coarse board to the sharp photo. It also has UI that differs from Mosaic and Journeys.

## Goals

1. Replace "Explore wildlife" with a **Species** page that works like People.
2. Add a species detail page with the same features as the person page.
3. Let an album owner override the species of a photo, or mark it "Not an animal".
4. Make Honeycomb random, progressive and consistent with the other shows.
5. Move "Daily pick" after "Journeys" in the navigation.

## Non-goals

- No change to the species sidecar, its thresholds or the backfill.
- No setup screen for Honeycomb. No picked photos.
- No new music, video format or share feature.

## Anti-goals

- The override must survive a re-index. The agent and ingest must never write it.
- Do not read all photos on each Species request. Cost must not grow with the library size.

## Approaches

| Choice | Selected | Not selected |
|---|---|---|
| Species data | Derived table `species_photos`, kept by triggers | Live `json_each` over `photos` on each request: cost grows with the library |
| Honeycomb ramp | 16 grids, last grid fades to the photo | One continuous shader: loses the honeycomb look, bigger rewrite |

## Design

### Navigation

- Order: Dashboard, Albums, Timeline, Map, Search, People, **Species**, Journeys, **Daily pick**.
- "Wildlife" becomes "Species" in the nav, titles, docs and tests. The icon stays `MdPets`.
- `/species`, `/species/:name`. `/wildlife` redirects to `/species`. `:name` is the scientific name, URL-encoded.

### Data (migration, additive)

- `photos.user_species` TEXT, default NULL. NULL means no override.
  `[]` means "Not an animal". `[{"common","scientific"}]` means the owner's species.
- Effective species: `user_species` if not NULL, else `species`. An override has score 1.
- `species_photos(photo_id, scientific, common, score)`: one row for each effective species of a photo.
  Triggers on `photos` (insert and update of `species`, `user_species`) keep it in step.
  The migration fills it with `json_each`. Indexes on `(scientific, photo_id)` and `(photo_id)`.
  It holds no rating: ratings change often, so sorts join `photos` (my call).
- `species_covers(user_email, scientific, photo_id)`: the cover that one viewer picked.
  A cover applies while the photo is visible to the viewer and still has that species.
- Rule: the Worker route code never writes `species_photos`. Only triggers do (same rule as `albums`).
- The page lists matches with score at least 0.9. This is the existing index threshold (my call).

### Worker routes

All routes scope reads to the viewer. A hidden photo or album gives 404.

| Route | Purpose |
|---|---|
| `GET /species?sort=name\|count&q=&limit=&offset=` | List: name, scientific name, photo count, album count, cover |
| `GET /species/:name` | One species: same fields and `canEdit` |
| `PUT /species/:name/cover` | Body `{ photoId }`. Writes `species_covers` for the caller |
| `PUT /photos/species` | Body `{ photoIds (1 to 200), species: {common, scientific} \| null }`. `null` is "Not an animal". `DELETE` of the override restores the model value |
| `GET /species/honeycomb?species=` | 10 random rounds: a photo and four answer choices. With `species=`, the choices are album names |
| `GET /species/suggest?q=` | Species names for the editor pick list (10 rows) |

- Each write uses `guardedWrite`. Each photo must be in an album that the caller can edit.
  All or nothing: 404 for an invisible photo, 403 for a photo that is not theirs.
- The override rebuilds `search_text` and `search_primary` for each photo.
  The rule "Do not index species names when the owner has set `user_subjects`" stays.
- The detail page lists photos with the existing `searchPage({ species })` call and the person-page sorts.
  `speciesFilterSql` changes to read `species_photos` instead of `json_each` over `photos`.
- Honeycomb: pick 10 random species among photos with score at least 0.95 (or an override).
  Pick one random photo for each species, weighted to higher rating. Take three other names as choices.
  Photos that have more than one species are not used.
- Ingest route bodies drop `userSpecies`, like the other `user_*` columns.

### Species page (`/species`)

- Layout follows People: title, search box, sort (A to Z, Most photos), page size, `ListPagination`.
  Page, sort, size and query live in the URL (`useListParams`).
- Each card shows the cover, the common name, the scientific name and counts. A card links to the detail page.
- A light icon button "Play Honeycomb" next to the title opens `/species/honeycomb`.
  It is hidden when the browser has no WebGL, like People Galaxy.
- Remove: album filter, pick modal, picks bar, species modal.

### Species detail page (`/species/:name`)

Same features as the person page.

- `BackLink` "All species" (returns the list with its page and sort).
- Header: cover, names, photo count, album count.
- Cover: "Set as cover" on a photo tile, `CoverBadge` on the current cover. Per viewer.
- Photo grid with the shared sort menu, paging and column toggle. Same `PhotoGrid` as the person page.
- Select mode (album owner only): "Change species" and "Not an animal" for the selected photos.
  The first opens the same species picker as the photo editor.
  Photos that the caller cannot edit are not selectable. Hide controls, do not disable them.
- "Play Honeycomb" on this page plays rounds of this species only, in random order. The player guesses the album.
  The answer choices are four album names: the right one and three others that the viewer can see.
  The title reads "Which album is it?". The reveal shows the album as the answer (decided by the owner).

### Photo page editor

- The Species row of `PhotoTags` gets an edit icon for album owners, like `PersonLabelEditor`.
- It opens a small inline editor: a search box with `/species/suggest`, "Use other name"
  (common and scientific name both required), "Not an animal", and "Reset to model" when an override exists.
- A species with an override shows a small "edited" mark and no confidence percentage.
- After a save, invalidate `photo`, `species`, `species-photos` and search keys.

### Honeycomb

- Route `/species/honeycomb` is always random and guesses the species. `/species/:name/honeycomb` guesses the album.
  Both open at once on round 1. No setup screen.
- 10 rounds. At the end: "Play again" and "Back to Species". Back from the game returns to the list or detail page.
- Progressive ramp: 16 grids, `5, 6, 8, 10, 12, 15, 19, 24, 30, 38, 48, 60, 76, 96, 120, 150`
  (about 1.25 times each step). Each level lasts 1500 ms, so the clue time stays 24 s and the video length does not change.
  The last grid fades into the photo over about 0.8 s instead of a hard swap.
- UI consistency: use the same `Control` and `TimelineBar` buttons as Mosaic and Journeys
  (same size, variant and icons for "Download video", music and "Next"). Use theme colors for all buttons and badges.
- Light theme: the board background and the tile side color use theme variables. Check contrast in light and dark.
- Remove `Picker`, `Species`, `wild-bar` and the `wildlife-picks` history state.

## Performance review

| Item | Worker CPU | D1 rows |
|---|---|---|
| `GET /species` (page of 24) | One grouped query, 24 small rows | Reads about one index entry for each species photo in the page range, plus album checks. Needs `EXPLAIN QUERY PLAN`. No `COUNT(*)` on each request: counts come from the same group query |
| Detail photos (existing search route) | Same as search by `people=` | Index range on `(scientific, photo_id)` then join: page size rows |
| `GET /species/honeycomb` | 10 rows, no loops over table size | About 10 index entries, 0 written |
| `PUT /photos/species` of 200 | Rebuilds text for 200 photos: bounded by the 200 limit | 200 photo rows written, about 200 FTS rewrites, about 200 `species_photos` rows by trigger |
| Ingest | Trigger adds 0 to 2 rows for each photo | One extra index and table write for each photo with species |

- Migration cost: one pass over `photos` with `json_each`, once.
- I cannot measure production CPU locally. Use `wrangler tail` and `wrangler d1 insights`.
- Honeycomb: the largest grid has about 20,000 tiles for a landscape photo. Only two grids move at a time.
  Check frame time on a phone. If a frame passes 16 ms, lower the top size.

## Tests

- Worker: list, sort, paging, visibility (404 and 403), override write, trigger sync, `EXPLAIN QUERY PLAN`.
- Frontend: Species list and detail, cover, sort, the editor, nav order, Honeycomb random start and the new ramp.
- Mock API: add the new routes to `dev/mockApi.ts` with invented data.

## Docs to update in the same change

`docs/wildlife.md` becomes `docs/species.md` (guide). Update `docs/agents/wildlife.md`, `docs/agents/species.md`,
`docs/agents/albums.md` only if needed, `docs/agents/database.md`, `docs/agents/search.md` (`species=`),
`docs/architecture.md` and `AGENTS.md` (feature notes table). Bump the version once with `npm run bump`.

## Left to the builder

- Exact trigger SQL and the index design, checked with `EXPLAIN QUERY PLAN`.
- The species picker layout, if it follows `PersonLabelEditor`.
- Mock data and screenshots (dummy data only).

## Calls I made (please check)

1. The cover is per viewer, because species have no owner.
2. The page lists species with score at least 0.9. Honeycomb needs 0.95 or an override.
3. Bulk "Change species" and "Not an animal" on the detail page. Only album owners see them.
4. Honeycomb on a detail page plays that species and guesses the album (your decision). If the species is in fewer than 4 visible albums, the game pads the choices with other album names.
5. `/wildlife` redirects to `/species`.
