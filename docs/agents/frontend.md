# Frontend: layout, photo grids, navigation and search box

Read this note before you change UI layout, photo grids, Back navigation, the search box or the people filter.

## Parts

All paths are in `src/`.

| Area | Files |
|---|---|
| Search page | `components/Search.tsx`, `components/omnibox/` (`Omnibox.tsx`, `SuggestionPanel.tsx`) |
| Search box data | `hooks/useOmniboxData.ts`, `services/omnibox/matcher.ts`, `services/omnibox/urlState.ts` |
| Timeline people filter | `components/PeopleFilter.tsx`, `services/peopleSelection.ts` |
| Photo grids | `components/MasonryGrid.tsx`, `masonry.ts`, `PhotoGrid.tsx`, `PhotoTile.tsx`, `ColumnsToggle.tsx` |
| Face grid | `components/FaceGrid.tsx`, `faceRows.ts`, `services/faces.ts` |
| Album list | `components/AlbumCard.tsx`, `SortIcons.tsx` |
| URL state | `hooks/useListParams.ts`, `useHistoryState`, `BackLink` |
| Colours | `components/chipStyle.ts`, `--pixdex-ink-*` and `pdx-*` styles in `index.css` |
| Dev data | `dev/mockApi.ts` (repository root) |

AI Search and the timeline behaviour are in [search](search.md).

## Rules

### Search box

- One pick makes one URL update. `onSelection(patch, nextText?)` never runs twice in a row.
- Write the trimmed text to `q` only if the box held the submitted `q`. Else only trim the box.
- Typing alone never filters.
- Colours come only from `chipStyle.ts` (`OWN_COLOR`, `KNOWN_COLOR`, `ALBUM_COLOR`) and the ink variables.
- Colour is not the only signal: a known personality also has a "known" mark.
- While a people or known chip is active, do not render "Hide people photos". Send `hidePeople: false`, keep the URL
  value.
- The AI library total gets the same filters as the keyword calls (`AiFilters`), with no extra calls.

### Navigation state

- A page number or a filter goes in the URL (`useListParams`). People unnamed groups use `groups` and `groupSize`.
- Other state that Back must restore goes in `useHistoryState`: review page and ticks, open sections, suggestions.
- Never use plain `useState` for these.
- Use `BackLink` for in-page back links. It returns to the last address (`useRememberAddress`, `useLastAddress`).
- Its text names the destination, for example "← All albums".
- `useListParams` `update` is stable, reads the latest URL and keeps `location.state`.
- A tab that lives in the URL needs an `aria-label` and `activateTabWithKeyboard={false}`. Enter or Space selects.

### UI patterns

Use these patterns.

- Cover: `CoverBadge` (blue `#2563EB`) and `SetCoverButton`, on photo tiles and person tiles.
- Photo page (`PhotoDetail`): the photo is sticky on the left above 860 px.
  It fills the column, up to the viewport height. It shows the original once it has loaded. The stored thumbnail has
  400 px on its long side, so without the original the box is never wider than that (`photoFillWidth`).
  The box has the image width, so `FaceOverlay` stays aligned. The panel is 340 to 440 px wide and holds the rest:
  `PhotoActions` (Original, Drive, album, map), `PhotoReview`, `PhotoFaces`, `PhotoDescription` (More/Less; it fills
  the free panel height, 2 lines at least), `PhotoTags`, then `PhotoInfo` and the suggested caption
  as native `<details>`. `PhotoTags` shows the season, species
  by common name (the scientific name and score are in the tooltip and `aria-label`), one Tags row (subjects and tags
  merged, 4 shown, "+N more") and the color swatches. Scene (`environment`) and Patterns live in
  `PhotoInfo`. An icon-only button needs an `aria-label` and a tooltip. Panel icons are 20 px.
  On wide screens the panel has `max-height` (`100vh - 170px`) and scrolls inside: the page does not scroll.
  The brighter panel text colors are scoped to `.pdx-detail-panel`.
  Controls in `.pdx-detail` are at least 24 px, and 44 px on touch screens (`pointer: coarse`).
- People on the photo page are chips: face number, `FaceTile`, name and a status icon (check, sparkle, question mark).
  Owner actions are in one `Menu` per face. "Confirm" there uses `reviewAutoFaces` for that face only.
- The Colors row shows real colors. `usePalette` reads the loaded thumbnail on a 32 x 32 canvas
  (`services/palette.ts`), once per photo. It hides the row when the read fails. The model's color words stay in search.
- A person tile shows "Photo actions" only for an automatic match ("Confirm X", "Not X").
- Confirm a destructive action with `InlineConfirm`. Focus starts on Cancel.
- Show loading with `PageLoading` and a label. The photo page and Daily pick keep skeletons. Dashboard counts show "-".
- Copy text with `copyText` (`services/copy.ts`). Write labels in sentence case.
- Each page calls `usePageTitle` and has exactly one `h1`. To change a heading level, set `order` and keep `size`.
- A text link that is a control has the class `pdx-target`. Controls are 24 by 24 px or more.
- The timeline month rail is the one exception to that size.
- Name each pagination control ("Previous page", "Page N"). Load list images lazily after the first four.
- The closed phone drawer is `inert`. `Layout` starts with a skip link.
- Hide unavailable controls. Use the pointer cursor for links and buttons.

### Dashboard insights

- `InsightsSection` makes one query for each topic and one for "On this day" (browser date), 1 hour stale time.
- A failed topic shows "Retry". The other topics still show.
- The topic is in the URL (`?topic=`). The open tile is in `useHistoryState`.
- All words and charts come from `describeFact` (`factText.ts`). Charts are CSS only.
- Fact types in `src/types/api.ts` mirror `worker/src/insights/types.ts`. Add a new topic to `TOPICS`.

## Behaviour

### Search box

- Suggestions start 150 ms after typing stops, from 3 characters for each span.
- Each word matches anywhere in a name or alias word. Case and accents do not matter. No fuzzy match.
- The longest span wins. One person is never used twice.
- A span shows 3 ambiguous options at most, then "+N more".
- "+N more" replaces the chips with a scrollable list "Matches for <words> (N)". It uses the loaded lists only.
- "Add both" shows for two person spans, if the limit of 5 allows it.
- Its count comes from one `GET /search?limit=1` for each set of top matches, after each pause. The result is cached.
- Enter is a plain search. One album at a time. Album suggestions hide while an album is selected.
- In AI mode, each chip change runs the whole pipeline again.

### Timeline people filter

- One Mantine `MultiSelect`. Values are `p:<id>` (own) and `k:<id>` (known). The limit is 5.
- It loads `['people']` and `['known-people']` once (stale time 5 minutes) and matches in the browser.
- It matches name and aliases with `matchesQuery`, from 3 characters. An empty box lists all.
- An id of a list that is not loaded yet stays. An id that is in neither list is dropped.
- A change of `people` or `known` resets the page, on Search and Timeline.

### Photo grids

- Tile shape comes from `width / height`. Null or zero is 4/3. Limits are 0.4 to 3.
- Columns: 1 or 2 on a phone (localStorage `pixdex.phoneColumns`), 3 from 576 px, 4 from 992 px. Never 5.
- The page size is exactly the selector value (12, 24 or 48). The default is 48 (`useListParams`).
- `balanceColumns` deals tiles greedily, then moves and swaps them to make column heights equal.
- `columnGrow` sets each column width from 1 / height, so all columns end on one line. Tiles keep their shape.
- This occurs only if `planWidths` allows it: all columns are filled and widths are 0.6 to 1.6 of normal.
- Else the bottom edge is uneven (`data-flush="false"`). Tiles are never stretched, cropped or upscaled.
- A short page uses fixed columns (`--pdx-col`, widths 0.8 to 1.25). Empty columns do not render.
- Old rows can store the raw sensor shape. `useThumbRatios` reads the thumbnail size and corrects the tile.
- It keeps the newest 3000 shapes in localStorage `pixdex.thumbRatios`. The agent now stores upright sizes.

### Tiles

- A mouse device shows an overlay on hover: title, date, one row of tags, or the AI note.
- A touch device shows one caption line (`@media (hover: none)`). Both are in the DOM.
- A touch screen next to a mouse (`any-pointer: coarse`) also gets the caption line and visible actions.
- On `pointer: coarse`, an action button has a 44 px hit area (28 px drawn). Buttons stay in one row.
- `PhotoGrid` props: `badges` (top left, always visible), `mark`, `actions` (top right), `note`, `showAlbum`.
- `mark` is a sparkle before the title for an automatic match. There is no "Auto" label.
- An icon control names its photo or album, for example "Set as cover: <caption>".
- The top tile of each column loads at once. Other tiles are lazy.
- The album list keeps `AlbumCard` (180 px cover; 1 to 4 columns). Sort is `SortIcons`, with no direction control.

### Originals

- `getOriginalUrl` returns `null` for an iPhone photo outside the app.
  Hide the "View original" link. Do not disable it.
- The app adds `PixdeXApp/` to its user agent. `isPixdexApp()` checks it.
  An iPhone photo then gives `pixdex-original://<id>`.
- The app serves those bytes from the Photos library. Local and Drive photos do not change.

### Person page tabs

- "Photos" and "Faces (N)" (`tab=faces`). Both use the same sort and page. A person with no photos has no tabs.
- `FaceGrid` measures its width and makes even rows of square tiles, 96 px or more, 3 across at least.
- One row limits tiles to 192 px, the crop size. Without a measured width (tests), a fixed 96 px grid applies.
- The owner has one "Face actions" menu for each tile. The first 8 faces load at once.

## Costs

These parts are frontend only. They add no Worker CPU or D1 cost, except the one "Add both" count request above.
