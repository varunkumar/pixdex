# Living Mosaic: design

Date: 2026-11-28. Status: approved.

## Intent

Add a "wow" moment to PixdeX. Many photos fly in and form the face of a person. With more people, the same tiles move
and form the next face. Example: a parent adds the children and watches one face change into the next.

"People Galaxy" is a second, separate feature. It gets its own design after this one.

## Goals

- The show looks impressive and moves smoothly.
- Each tile is a real photo that includes a selected person. A user can open it.
- The viewer sees only the people, names and photos that the viewer can already see.

## Non-goals

- People Galaxy.
- Support for browsers without WebGPU.
- HTML-in-Canvas. The controls are normal HTML on top of the picture.
- Export, share or download of the mosaic.
- A mosaic button on the photo page.
- Face alignment, eye or mouth positions, or new data from the agent.
- Downloads of original files.

## Anti-goals

The feature fails if one of these is true:

- A person cannot recognise the face in the finished mosaic.
- The tint is so strong that the photos in the tiles have no value.
- A private name, an invisible photo or an ignored face appears (limit: see "Saved mosaic").

## The experience

### Start

The person page shows a magic wand icon button, with the tooltip and accessible name "Mosaic". The button is hidden if:

- the person has no cover, or
- the person has fewer than 12 photos, or
- the browser has no `navigator.gpu`.

A click opens a full-screen page. The cover grows into the show (View Transitions API).

### The show

1. The cover breaks into tiles.
2. The photos fly in and form the portrait.
3. With two or more people, the tiles move to the next face after 8 seconds. The sequence repeats.
4. A pointer opens a lens, and a click on a tile opens a preview card.

### Tile interaction

| Step | Behavior |
|---|---|
| Lens | Tiles near the pointer grow and lose the tint. The focus tile is the largest and has a thin ring. |
| Click | The focus tile lifts, flips and grows into a card at the center. The mosaic becomes dim. |
| Card | Shows the whole thumbnail, not the square cut, with the icons "Open photo" and "Close". |
| Close | A click outside the card, "Close" or Escape. The tile moves back to its position. |
| Open photo | The icon or a click on the picture. The card picture grows into the photo page. |
| Back | The finished mosaic, on the same face, with the card closed and without the intro. |

- The grid cell under the pointer selects the focus tile. A large neighbor tile does not take the focus.
- The card uses the loaded thumbnail. It sends no request.
- The automatic face change stops while the lens or the card is active. It starts again 3 seconds later.
- A click during the intro shows the finished portrait.
- During a face change, the lens and clicks do nothing.
- Touch: a drag moves the lens, which shows above the finger. One tap on a tile opens its card.
- While the card is open, the left, right and space keys do nothing. Escape closes the card first, then the show.
- The card is a modal dialog. It takes the focus and gives it back on close.

### Controls

All controls are icons with a tooltip and an accessible name: add person, pause or play, replay, close.

- A row of face circles shows the selected people. A click on a circle moves the tiles to that face.
- The caption shows the name of the current face and the number of photos in the show.
- A person without a name shows the same "unnamed" text as the people pages.
- "Add person" lists the visible people that have a cover. The current person is first and always selected.
- The user selects up to 3 more people (4 in total). A cross on a circle removes an added person.
- "Regenerate" makes the saved mosaic again. See "Saved mosaic".
- Keys: left and right change the face, space pauses, Escape closes.

### Motion and access

- With `prefers-reduced-motion`, the show starts with the finished portrait, does not advance, and cross-fades. The
  card fades in without the lift or flip.
- The pause button stops the automatic change.
- The canvas has a text alternative. Tiles have no keyboard focus. The person page stays the accessible photo list.
- The page has one `h1` (visually hidden) and a page title.

### Loading and errors

- The portrait colours show first, from the cover. The photos then replace the flat tiles as they arrive.
- The flight starts when 60% of the pictures are ready, or after 3 seconds.
- A failed picture is not used. If no picture loads, the page shows an error with "Retry".
- If the WebGPU adapter or device fails or is lost, the page shows a message with "Retry" and "Close".
- A selected person that is unknown or invisible does not appear.
- After a selection change, the old picture stays until the new photos are ready. The tiles then change in place.
  The current face stays. If the user removed it, the show goes to the first person.
- The card picture and the main picture of the photo page share one view transition name.

## Approaches

### Drawing

| Approach | Trade-off | Result |
|---|---|---|
| Own WebGPU renderer | Custom shader code. Tests cannot check pixels well. Best motion, no runtime dependency. | **Selected** |
| PixiJS (WebGL) | Faster to build. New dependency, less control of the morph. | Rejected |
| Canvas 2D | Least code. Limits the tile count and effects. | Rejected |

### Data

| Approach | Trade-off | Result |
|---|---|---|
| New read-only Worker route | One bounded answer, one request, no count query. | **Selected** |
| Search once for each person | No Worker change. Up to 6 requests, full records and counts. | Rejected |

## Design

### Address and state

- Route: `/people/:id/mosaic?with=<id>,<id>`. The route is a lazy chunk that covers the application layout.
- The selection is in the address. One pick makes one URL update, with `replace`.
- The current face, pause state and "intro seen" are in `useHistoryState`.

### Worker route

`GET /people/mosaic?ids=<id>,<id>` returns `{ photos: [{ id, thumbnailUrl }] }`.

- 1 to 4 ids, trimmed and without duplicates. Zero or more than 4 gives 400.
- One set-based statement. Ids are bound through `json_each`, never put into the SQL text.
- Faces: status `auto` or `confirmed`, and not ignored. Photos: only the caller's visible albums.
- An unknown or invisible person matches nothing. The answer holds no names.
- At most 400 photos. Photos with more selected people come first. Then each person gets turns, newest photo first.
- The query starts from the person index of `faces`. Pin the plan in `worker/test/query-plans.test.ts`.
- A rate limit binding allows 5 requests in 60 seconds for each viewer. More gives 429.
- Add the path to the GET allowlist of the Pages proxy. No migration.

### Saved mosaic

The query is the costly part. The browser saves its answer and uses it again until the viewer regenerates it.

- Saved data: the photo ids, the thumbnail addresses and the time. Storage: `localStorage`.
- One entry for each viewer and set of people. The order of the people does not matter. At most 20 entries.
- A saved entry has no end date. An empty answer is not saved. Without a known viewer, nothing is read or saved.
- The layout has no random values, so the same photos give the same mosaic.
- "Regenerate" shows 10 minutes after the save time. It replaces the entry. A failure keeps the old entry.
- Portraits come from the current covers, which the app reads anyway.
- Limit of this choice: until a regeneration, a saved entry does not get new photos. It can keep a photo after an
  ignore, a new assignment or the end of a share. The browser already keeps thumbnails for one year. A person who the
  viewer cannot see does not show, and a photo that the viewer cannot see does not open.

### Frontend parts

| Part | Task | Test |
|---|---|---|
| Mosaic page | Address, data, controls, errors | Component tests with a fake renderer |
| Layout logic (pure) | Grid, colour match, tile order for each face, timing | Unit tests |
| Picture loader | Loads thumbnails and covers, limits parallel requests, makes the atlas | Unit tests |
| Renderer (WebGPU) | Draws instances, motion, lens and tint | Manual check in Chrome |

The renderer has a small interface: set atlas, set layout, move to a layout, set lens, pick a tile, destroy. People
Galaxy can reuse parts later. Do not add features for it now.

### Portraits and tiles

- Portrait source: the cover face crop (192 px maximum). Without a crop, cut the face from the 400 px thumbnail.
  The crop has some space around the head. The grid needs only colours, so this size is sufficient. This replaces the
  earlier idea of a larger picture, and no original file is necessary.
- Grid: 56 by 56 tiles. On a narrow screen: 40 by 40.
- Tiles: square centre cuts of the thumbnails, 128 px, in one texture atlas.
- Each photo repeats about the same number of times. The same photo is not next to itself where the set allows it.
- The set of tiles stays the same for all faces. For each face, a colour match gives each tile a position.
- Each position adds a tint toward the portrait colour. Start at 50% and adjust by eye. The lens removes the tint.
- The vertex shader computes the motion, with a different delay and curve for each tile.
- The pixel ratio is 2 at most. Drawing stops when the page is hidden or nothing moves.
- Free the GPU objects and image bitmaps on close.
- Decode pictures through an `img` element, then `createImageBitmap`, so that the SVG mock pictures also work.

### Dependencies and mock data

- No new runtime dependency. Add `@webgpu/types` for development if TypeScript needs it.
- `dev/mockApi.ts` serves the new route with invented data.

## Performance

These numbers are estimates. Measure them on a local D1 and put the results in the notes.

- **D1, new route:** 1 statement, 0 writes. The 400 limit bounds the answer, not the rows read. Reads grow with the
  faces of the selected people (measured: about 7 rows for each face). For 6 people with 3,000 faces each, the
  measurement was 126,058 rows, so the owner set the limit to 4 people (about 84,000 rows, calculated).
- **Caching:** the browser saves the answer until a regeneration. No other page requests it.
- **Worker CPU:** at most 400 rows mapped, about 40 KB of JSON. No embeddings, blobs or loops over table size.
- **Pictures:** the first show requests up to 400 thumbnails and up to 4 covers. Each thumbnail is one proxy
  request, one D1 query and one R2 read. The browser keeps thumbnails for one year. Limit: 12 parallel requests.
- **Browser:** target 60 frames each second on a current laptop and phone with 3,136 tiles.

## Documentation and checks

- New notes file `docs/agents/mosaic.md`, with a row in the table in `AGENTS.md`.
- Update `docs/browsing.md` and `docs/architecture.md`. Add one feature line to `README.md`.
- Run the frontend and Worker tests, lint, type check and build.
- Check by hand in Chrome with `PIXDEX_MOCK=1`: intro, morph, lens, card, photo open, Back, reduced motion, touch
  and phone width.

## Left to the builder

Easing curves, flight shapes, glow, timing inside the intro, lens size, icon selection and the picker layout.
