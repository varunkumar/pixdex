# Living Mosaic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A full-screen show on the person page, where photos form a person's face and move from face to face.

**Architecture:** One read-only Worker route returns up to 400 photos of 1 to 4 people. Pure TypeScript modules decide
tiles, timing and pointer hits. A thumbnail loader and a small WebGPU renderer draw them under HTML controls.

**Tech Stack:** Hono and D1 (Worker), React 19, Mantine, TanStack Query, react-router 7, WebGPU, View Transitions API.

**Spec:** `docs/superpowers/specs/2026-11-28-living-mosaic-design.md`. Read it with this plan.

## Global Constraints

- Work on branch `feat/living-mosaic`. Do not push and do not merge to `main`. A push to `main` deploys.
- Cutting-edge browsers only. No fallback renderer. No new runtime dependency (`@webgpu/types` for development only).
- No migration, no D1 writes, no downloads of original files, no agent change.
- Faces: status `auto` or `confirmed`, never ignored. Photos: only visible albums. The route returns no names.
- Saved mosaic: see the spec. "Regenerate" after 10 minutes. Server limit: 5 requests in 60 s for each viewer.
- Limits: 4 people, 400 photos, 12 parallel picture requests, 12 photos minimum for the button, pixel ratio 2.
- Grid: 56 by 56. Below 700 px viewport width: 40 by 40. Tile pictures: 128 px. Tint: 0.5.
- Times: advance 8000 ms, resume 3000 ms, flight at 60% or 3000 ms, intro 3500 ms, face change 1800 ms.
- Controls are icons with a tooltip and an accessible name. Hide controls that a user cannot use.
- Names come from the `['people']` query. A person without a name shows the same text as the people pages.
- One user pick makes one URL update. Filters are in the URL. Other Back state is in `useHistoryState`.
- Write all text in ASD-STE100. No em dashes. Do not run two commits without the pre-commit hook.
- Run `graphify query` before you search source files. Run `graphify update .` after code changes.
- Each commit message ends with these two lines:
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and
  `Claude-Session: https://claude.ai/code/session_01Vgfpc9awhHmDG2yeQt84D3`

## Review Focus

1. Very few photos (1 usable photo for 3,136 tiles): the layout ends and fills each cell. (Task 3)
2. Some or all thumbnails fail: failed photos are not used; if all fail, an error with "Retry" shows. (Task 7)
3. Selection change or close while pictures or the GPU still load: no write to a destroyed renderer, no leak. (Task 7)
4. A hand-written `with=` (current id, repeats, unknown ids, 9 ids): cleaned to at most 3 visible others. (Task 9)
5. Phone rotation or window resize during the show: a click still selects the tile under the pointer. (Task 7)

## File structure

| File | Responsibility |
|---|---|
| `worker/src/routes/mosaic.ts` | Query and route for `GET /people/mosaic` |
| `src/mosaic/layout.ts` | Grid, colours, tile set, position of each tile, portrait cut (pure) |
| `src/mosaic/show.ts` | Phases and timing as a reducer (pure) |
| `src/mosaic/board.ts` | Board rectangle and pointer to cell (pure) |
| `src/mosaic/saved.ts` | Saved photo lists in `localStorage` |
| `src/mosaic/pictures.ts` | Limited parallel loading, tile and portrait decoding |
| `src/mosaic/renderer.ts`, `src/mosaic/shader.ts` | WebGPU drawing |
| `src/components/mosaic/MosaicStage.tsx` | Canvas, loader, renderer, pointer |
| `src/components/mosaic/TileCard.tsx` | Preview card dialog |
| `src/components/mosaic/MosaicControls.tsx` | Icon controls, face circles, person picker, caption |
| `src/components/mosaic/MosaicPage.tsx` | Route: address, data, dialog, errors |

---

### Task 1: Worker route and proxy path

**Files:**
- Create: `worker/src/routes/mosaic.ts`, `worker/test/mosaic.test.ts`
- Modify: `worker/src/index.ts` (near line 114), `worker/test/query-plans.test.ts`, `functions/api/[[path]].ts`
  (`ALLOWED_PATHS`), `functions/api/proxy.test.ts` (near line 262)

**Interfaces:**
- Produces: `GET /people/mosaic?ids=a,b` returns `{ photos: { id: string; thumbnailUrl: string }[] }`;
  `MAX_MOSAIC_PEOPLE = 6`, `MAX_MOSAIC_PHOTOS = 400`, `mosaicPhotosSql(scopeSql: string): string`,
  `mosaicRoute(c)`.

- [ ] **Step 1: Create the branch.** `git switch -c feat/living-mosaic`. Commit the spec and this plan
  (`docs: add the living mosaic design and plan`).

- [ ] **Step 2: Write the failing route tests.** Copy the helpers and `beforeEach` data of
  `worker/test/person-faces.test.ts` (albums `Kanha` shared with the viewer, `Sundarbans` owner only). `addPhoto`
  takes a third argument `date`. Use this data and these tests:

```ts
// ph1 Kanha 2026-03-01: p1 + p2. ph2 Sundarbans 2026-03-02: p1. ph3 Kanha 2026-03-03: p1.
// ph4 Kanha 2026-03-04: p2. ph5 Kanha: an ignored face and an unassigned face only. ph6 Kanha: p3.
const got = async (q: string, as = OWNER) => {
  const res = await get(`/people/mosaic?ids=${q}`, as);
  expect(res.status).toBe(200);
  return (await res.json<{ photos: { id: string; thumbnailUrl: string }[] }>()).photos;
};
it('puts shared photos first, then takes turns by person, newest first', async () => {
  expect((await got('p1,p2')).map((p) => p.id)).toEqual(['ph1', 'ph3', 'ph4', 'ph2']);
});
it('returns only the id and the thumbnail address', async () => {
  expect((await got('p3'))).toEqual([{ id: 'ph6', thumbnailUrl: '/thumbnails/hash-mo-ph6' }]);
});
it('leaves out photos the caller cannot see', async () => {
  expect((await got('p1', VIEWER)).map((p) => p.id)).toEqual(['ph3', 'ph1']);
  expect(await got('p1', OTHER)).toEqual([]);
});
it('matches nothing for an unknown person and never uses unassigned faces', async () => {
  expect(await got('nobody')).toEqual([]);
  expect((await got('p1,p2,p3')).map((p) => p.id)).not.toContain('ph5');
});
it('checks the id list', async () => {
  for (const path of ['/people/mosaic', '/people/mosaic?ids=,%20', '/people/mosaic?ids=a,b,c,d,e,f,g'])
    expect((await get(path)).status, path).toBe(400);
  expect((await get('/people/mosaic?ids=a,b,c,d,e,f,a')).status).toBe(200);
});
it('returns at most 400 photos', async () => { /* insert 405 photos with a p4 face; expect length 400 */ });
it('needs a viewer', async () => { /* same assertion as person-faces.test.ts "needs a viewer" */ });
```

- [ ] **Step 3: Add the plan test** to `query-plans.test.ts`:

```ts
it('mosaic photos start at the person index and look photos up by id', async () => {
  const s = scopeFor(U, 'ph.album');
  const p = await plan(mosaicPhotosSql(s.sql), '["p1"]', ...s.params);
  expect(p).toMatch(/SEARCH f USING INDEX idx_faces_person_(id|status_created) \(person_id=\?/);
  expect(p).toMatch(/SEARCH ph USING INDEX sqlite_autoindex_photos_1 \(id=\?\)/);
  expect(p).not.toMatch(/SCAN f\b|SCAN ph\b/);
});
```

- [ ] **Step 4: Run** `cd worker && npx vitest run test/mosaic.test.ts test/query-plans.test.ts`. Expected: FAIL.

- [ ] **Step 5: Implement.** Binds: JSON ids, then the scope parameters. Validate the ids as `personFacesRoute` does.
  Register `app.get('/people/mosaic', mosaicRoute)` before the `/people/:id/...` GET routes.

```sql
WITH hit AS (
  SELECT f.photo_id AS id, COUNT(DISTINCT f.person_id) AS n, MIN(f.person_id) AS who
  FROM json_each(?) j CROSS JOIN faces f ON f.person_id = j.value
  WHERE +f.assign_status IN ('auto','confirmed') AND +f.ignored_at IS NULL
  GROUP BY f.photo_id),
shown AS (
  SELECT hit.id, ph.content_hash, hit.n, hit.who,
    ROW_NUMBER() OVER (PARTITION BY hit.n, hit.who ORDER BY ph.date_time DESC, hit.id) AS turn
  FROM hit CROSS JOIN photos ph ON ph.id = hit.id
  WHERE 1=1 ${scopeSql})
SELECT id, content_hash FROM shown ORDER BY n DESC, turn, who LIMIT 400
```

- [ ] **Step 6: Run** `cd worker && npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 7: Proxy.** Add the failing test "forwards GET people/mosaic with the verified email" (upstream URL
  `https://worker.example.dev/people/mosaic?ids=p1%2Cp2`). Add `/^people\/mosaic$/` to `ALLOWED_PATHS`. Run
  `npx vitest run functions`. Expected: PASS.
- [ ] **Step 8: Measure D1.** Seed a local D1 with 6 people of 3,000 faces each. Record `rows_read` and
  `rows_written` of the statement for 1 and 6 people. If 6 people read more than 120,000 rows, stop and tell the
  owner. Keep the numbers for Task 10.
- [ ] **Step 9: Commit** `feat(worker): add the mosaic photos route`.
- [ ] **Step 10 (added after the measurement):** `MAX_MOSAIC_PEOPLE = 4`. Add `MOSAIC_LIMITER?: RateLimit` to
  `Env` and `wrangler.toml` (`namespace_id = "7410062"`, 5 in 60 s). The route calls it with the viewer email before
  the query and answers 429. Without the binding there is no limit. Test both. Commit
  `feat(worker): limit the mosaic to 4 people and rate limit it`.

### Task 2: API client and mock data

**Files:**
- Modify: `src/types/api.ts`, `src/services/api/WorkerApiClient.ts` (near line 272), its existing test file,
  `dev/mockApi.ts`, `test/` file that covers the mock (find it with `graphify query "mockApi test"`)

**Interfaces:**
- Produces: `interface MosaicPhoto { id: string; thumbnailUrl: string }`;
  `workerApiClient.getMosaicPhotos(personIds: string[]): Promise<MosaicPhoto[]>`.

- [ ] **Step 1: Failing tests.** The client requests `/api/people/mosaic?ids=a,b%20c` for `['a', 'b c']` and returns
  `photos`. The mock answers `/api/people/mosaic?ids=own-asha` with 1 to 400 items that have only `id` and
  `thumbnailUrl`, and answers `ids=` with 400.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** In the mock, also give each own person a cover with a `cropUrl`, served as a drawn face
  SVG (different skin, hair and background for each person), so the portrait is recognisable in a manual check.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic photos client and mock`.
- [ ] **Step 6: Saved lists.** Test first, then create `src/mosaic/saved.ts`:
  `readSaved(viewer: string, ids: string[]): SavedMosaic | null`, `writeSaved(viewer, ids, photos, now): SavedMosaic`,
  `interface SavedMosaic { photos: MosaicPhoto[]; savedAt: number }`, `MAX_SAVED = 20`,
  `REGENERATE_AFTER_MS = 600_000`. Key `pixdex.mosaic`, entry key from the viewer and the sorted ids. Tests: round
  trip in any id order; another viewer gets null; the oldest entry drops after 20; an empty list is not stored; bad
  JSON, a bad entry and a throwing storage give null and no error. Commit `feat: save the mosaic photo lists`.

### Task 3: Layout logic

**Files:** Create `src/mosaic/layout.ts`, `src/mosaic/__tests__/layout.test.ts`

**Interfaces:**
- Produces:

```ts
export type Rgb = readonly [number, number, number]; // 0 to 255
export interface TileInstance { cell: number; photo: number; tint: Rgb }
export function gridFor(viewportWidth: number): number;                    // 40 below 700, else 56
export function colorsFromPixels(rgba: Uint8ClampedArray): Rgb[];          // one colour for each pixel
export function averageColor(rgba: Uint8ClampedArray): Rgb;
/** tiles[i] is instance i. Instances keep their order across faces. `colors[p]` is null while p loads (use grey). */
export function arrange(usable: number[], colors: (Rgb | null)[], target: Rgb[], side: number): TileInstance[];
/** Square cut in pixels around a face box. Same rule as `cropFace` in the agent: padding 1.6, kept inside. */
export function portraitCut(bbox: { x: number; y: number; w: number; h: number }, width: number, height: number):
  { x: number; y: number; side: number };
```

- [ ] **Step 1: Failing tests.**

```ts
const target = (side: number) => Array.from({ length: side * side }, (_, i): Rgb => {
  const v = Math.round((i / (side * side - 1)) * 255); return [v, v, v]; });
const greys = (n: number) => Array.from({ length: n }, (_, i): Rgb => { const v = (i * 97) % 256; return [v, v, v]; });
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

it('picks the grid from the width', () => { expect(gridFor(699)).toBe(40); expect(gridFor(700)).toBe(56); });
it('fills each cell once, with the cell colour as tint', () => {
  const t = arrange(range(400), greys(400), target(56), 56);
  expect(new Set(t.map((x) => x.cell)).size).toBe(3136);
  for (const x of t) expect(x.tint).toEqual(target(56)[x.cell]);
});
it('repeats each photo about equally and keeps instance photos across faces', () => {
  const a = arrange(range(100), greys(100), target(56), 56);
  const b = arrange(range(100), greys(100), [...target(56)].reverse(), 56);
  const counts = range(100).map((p) => a.filter((x) => x.photo === p).length);
  expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  expect(b.map((x) => x.photo)).toEqual(a.map((x) => x.photo));
});
it('puts dark photos in dark cells', () => { /* mean photo grey in the darkest quarter of cells is below 100, brightest above 155 */ });
it('rarely puts a photo next to itself', () => {
  // for n = 400 and n = 12: share of right and lower neighbour pairs with the same photo is below 0.02
});
it('works with one photo', () => { expect(arrange([7], greys(8), target(40), 40).every((x) => x.photo === 7)).toBe(true); });
it('returns nothing without photos', () => { expect(arrange([], [], target(40), 40)).toEqual([]); });
it('cuts a square around the face and keeps it inside', () => {
  expect(portraitCut({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, 400, 300)).toEqual({ x: 136, y: 86, side: 128 });
  expect(portraitCut({ x: 0, y: 0, w: 1, h: 1 }, 400, 300)).toEqual({ x: 50, y: 0, side: 300 });
});
```

- [ ] **Step 2: Run** `npx vitest run src/mosaic`. Expected: FAIL.
- [ ] **Step 3: Implement.** Instance `i` gets photo `usable[i % usable.length]`, then a seeded shuffle. To place:
  sort instances by luma plus seeded noise of plus or minus 24, sort cells by target luma, and pair them by rank.
  Then pass over the ranks once: if a cell has the same photo as its left or upper cell, swap with the first of the
  next 64 ranks that has no conflict. Swaps change `cell` only, so instance photos stay fixed. No `Math.random`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic layout logic`.

### Task 4: Show timing and board geometry

**Files:** Create `src/mosaic/show.ts`, `src/mosaic/board.ts` and one test file for each in `src/mosaic/__tests__/`

**Interfaces:**
- Produces:

```ts
export interface Show { phase: 'loading' | 'intro' | 'rest' | 'morph'; face: number; faces: number;
  paused: boolean; busy: boolean; reduced: boolean; skipIntro: boolean; since: number; nextAt: number }
export type ShowEvent =
  | { type: 'progress'; share: number; now: number } | { type: 'tick'; now: number }
  | { type: 'go'; face: number; now: number } | { type: 'step'; by: 1 | -1; now: number }
  | { type: 'pause'; now: number } | { type: 'busy'; busy: boolean; now: number }
  | { type: 'skip'; now: number } | { type: 'faces'; faces: number; face: number; now: number }
  | { type: 'replay'; now: number };
export function startShow(o: { faces: number; face: number; paused: boolean; reduced: boolean;
  skipIntro: boolean; now: number }): Show;
export function showReducer(s: Show, e: ShowEvent): Show; // returns the same object if nothing changes
export interface Board { x: number; y: number; size: number }
export function boardFor(width: number, height: number, side: number): Board; // centred square, 160 px kept free for controls, size a multiple of side
export function cellAt(board: Board, side: number, px: number, py: number): number | null;
export const LENS_CELLS = 5;
export const TOUCH_LIFT = 90;
```

- [ ] **Step 1: Failing tests**, one `it` for each rule, with these values from `startShow({faces: 3, face: 0, paused:
  false, reduced: false, skipIntro: false, now: 0})`:
  - `progress` 0.59 at 100 stays `loading`; 0.6 gives `intro`; share 0 at 3000 (`tick`) gives `intro`.
  - `intro` becomes `rest` 3500 ms later; `skip` gives `rest` at once. `skipIntro` or `reduced` goes from `loading` to `rest`.
  - At rest, `tick` 7999 ms later changes nothing; at 8000 it gives `morph`, face 1; 1800 ms later `rest`.
  - Face 2 advances to face 0. One face, `paused` or `reduced` never advances.
  - `busy: true` stops the advance. `busy: false` at time T advances at T + 3000, not before.
  - `pause` toggles; after unpause the next advance is 8000 ms later.
  - `go` and `step` change the face with `morph` (also when paused), `step` wraps both ways, `go` to the same face is ignored.
  - With `reduced`, `go` gives `morph` too (the renderer cross-fades).
  - `faces` sets the count and face, clamped to the range. `replay` gives `intro` (`rest` if `reduced`), same face.
  - `boardFor(1000, 800, 56)` is `{ x: 192, y: 92, size: 616 }`; `boardFor(390, 844, 40)` is `{ x: 15, y: 242, size: 360 }`.
    So: `size = floor(min(width, height - 160) / side) * side`, centred with `Math.floor`.
  - `cellAt` returns 0 at the board origin, `side * side - 1` just inside the far corner, and `null` outside.
- [ ] **Step 2: Run** `npx vitest run src/mosaic`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic timing and board logic`.

### Task 5: Picture loader

**Files:** Create `src/mosaic/pictures.ts`, `src/mosaic/__tests__/pictures.test.ts`

**Interfaces:**
- Consumes: `Rgb`, `colorsFromPixels`, `averageColor`, `portraitCut`.
- Produces:

```ts
export const TILE_PX = 128; export const PARALLEL = 12;
export async function inParallel<T>(items: T[], limit: number, signal: AbortSignal,
  work: (item: T, index: number) => Promise<void>): Promise<void>; // never rejects because one item failed
export interface TilePicture { bitmap: ImageBitmap; color: Rgb }
export function loadTile(url: string, signal: AbortSignal): Promise<TilePicture>; // square centre cut, 128 px
export function loadPortrait(cover: SerializedFace, side: number, signal: AbortSignal): Promise<Rgb[]>;
```

- [ ] **Step 1: Failing tests** for `inParallel`: at most 3 run at once with limit 3; all 10 items run; a rejected item
  does not stop the others; after `abort()` no new item starts. For `loadPortrait`, stub `Image` and canvas: with
  `cropUrl` it reads the whole crop; without it, it uses `portraitCut` on the thumbnail.
- [ ] **Step 2: Run** `npx vitest run src/mosaic/__tests__/pictures.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Load through an `Image` element and `decode()`, then `createImageBitmap` with resize
  options (SVG mock pictures need the element). Read colours from an `OffscreenCanvas`. Prefix URLs with
  `workerApiClient.thumbnailUrl`.
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic picture loader`.

### Task 6: WebGPU renderer

**Files:** Create `src/mosaic/renderer.ts`, `src/mosaic/shader.ts`. Modify `package.json` (dev dependency
`@webgpu/types`). The renderer has no "pick" method: `cellAt` and the current layout select the tile.

**Interfaces:**
- Consumes: `TileInstance`, `Board`, `LENS_CELLS`, `TILE_PX`.
- Produces:

```ts
export type Transition = { kind: 'intro' | 'morph' | 'fade' | 'none'; ms: number };
export interface MosaicRenderer {
  resize(width: number, height: number, pixelRatio: number, board: Board): void;
  setPicture(photo: number, bitmap: ImageBitmap): void;
  setLayout(tiles: TileInstance[], transition: Transition): void;
  setLens(point: { x: number; y: number } | null, focusCell: number | null): void;
  clearPictures(): void;
  destroy(): void;
}
export const hasWebGpu = (): boolean => 'gpu' in navigator;
export async function createRenderer(canvas: HTMLCanvasElement, side: number, onLost: () => void): Promise<MosaicRenderer>;
```

- [ ] **Step 1: Install** `npm install -D @webgpu/types` and reference it from `renderer.ts`.
- [ ] **Step 2: Implement.** There are no unit tests for GPU output (spec). Rules:
  - One instanced quad draw. One atlas texture of 20 by 20 pictures (2560 px). An empty atlas cell draws the tint colour.
  - Per instance: from and to position, from and to tint, delay, curve amount, photo, picture-ready flag.
  - The vertex shader does the motion with a uniform time: a curved path with ease in and out. `intro` starts outside
    the view. `morph` starts at the previous layout. `fade` does not move and cross-fades the tint. `none` jumps.
  - Colour: `mix(picture, tint, 0.5)`. In the lens the mix goes to 0.
  - Lens: scale `1 + 3 * falloff^2` within `LENS_CELLS`. The focus cell has scale 7, true colour and a thin ring.
    A depth buffer puts larger tiles on top.
  - Draw only while a transition runs or a state changes. Stop when `document.hidden`.
  - `onLost` runs on `device.lost`, not after `destroy()`. `destroy()` frees buffers, textures and the device.
- [ ] **Step 3: Check** `npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 4: Commit** `feat: add the WebGPU mosaic renderer`.

### Task 7: Stage

**Files:** Create `src/components/mosaic/MosaicStage.tsx`, `src/components/mosaic/__tests__/MosaicStage.test.tsx`

**Interfaces:**
- Consumes: everything from Tasks 3 to 6, `MosaicPhoto`, `PersonSummary`.
- Produces:

```tsx
export interface Picked { photo: MosaicPhoto; x: number; y: number; size: number } // viewport rect centre and tile size
export default function MosaicStage(props: {
  people: PersonSummary[];            // selected, each with a cover; show.face indexes this list
  photos: MosaicPhoto[];
  show: Show; dispatch: (e: ShowEvent) => void;
  locked: boolean;                    // true while the card is open: no lens, no picks
  label: string;                      // canvas text alternative
  onPick: (picked: Picked) => void;
  onError: (kind: 'pictures' | 'device') => void;
}): ReactElement;
```

- [ ] **Step 1: Failing tests** with `vi.mock` for `renderer` (a fake with `vi.fn` methods) and `pictures`. Use
  `vi.useFakeTimers()`, stub `ResizeObserver` and the canvas rectangle:
  - Dispatches `progress` with the share of loaded pictures.
  - Calls `setPicture` for each success. A failed photo is in no later `setLayout` tile.
  - All pictures fail: `onError('pictures')`. `createRenderer` rejects or `onLost` runs: `onError('device')`.
  - `show.face` change calls `setLayout` with `morph` and 1800 (`fade` if `show.reduced`).
  - Pointer move at rest calls `setLens` with the cell under the pointer, and dispatches `busy: true` once. Leave
    gives `setLens(null, null)` and `busy: false`. In `morph`, `intro` or when `locked`, no lens.
  - Click at rest calls `onPick` with the photo of that cell. Click in `intro` dispatches `skip` and picks nothing.
  - Touch: a drag moves the lens 90 px above the finger and picks nothing; a tap (moved less than 10 px) picks.
  - Resize: after a new canvas size, a click at the new board origin picks the photo of cell 0.
  - New `photos` aborts the old signal; a late old picture never reaches `setPicture`; the old layout stays until
    60% of the new pictures load, then `setLayout` runs with `morph`.
  - Unmount before `createRenderer` resolves destroys the renderer and aborts loading.
- [ ] **Step 2: Run** `npx vitest run src/components/mosaic`. Expected: FAIL.
- [ ] **Step 3: Implement.** Grid side is `gridFor(window.innerWidth)` once at mount. The tick timer runs every 250 ms
  and only while the page is visible. Arrange again when a face changes, when the flight starts, and when loading
  ends. The portrait colours load first and give the first layout. Set `touch-action: none` on the canvas.
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic stage`.

### Task 8: Preview card and photo transition

**Files:** Create `src/components/mosaic/TileCard.tsx` and its test. Modify `src/components/PhotoDetail.tsx`
(line 172), `src/components/__tests__/PhotoDetail.test.tsx`, `src/test/` setup (stub
`HTMLDialogElement.prototype.showModal` and `close` for jsdom), `src/index.css`.

**Interfaces:**
- Consumes: `Picked`.
- Produces: `TileCard({ picked, onClose, onOpen }: { picked: Picked | null; onClose: () => void; onOpen: (id: string) => void })`;
  `export const MOSAIC_PHOTO_TRANSITION = 'pdx-mosaic-photo'` in `src/mosaic/board.ts`.

- [ ] **Step 1: Failing tests:** renders nothing for `null`; a modal dialog with the thumbnail and buttons "Open
  photo" and "Close"; the button and a click on the picture call `onOpen(id)`; "Close", Escape (`cancel` event) and a
  click on the backdrop call `onClose`. `PhotoDetail` sets `view-transition-name` on its picture only when
  `location.state.mosaic` is true.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** with a native `<dialog>` and `showModal()` (it gives focus, return of focus and Escape
  order). Lift and flip with CSS `@starting-style` from the tile position in custom properties. Under
  `prefers-reduced-motion`, only fade. Tooltips inside a dialog need `withinPortal={false}`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic preview card`.

### Task 9: Page, controls, route and magic wand

**Files:** Create `src/components/mosaic/MosaicPage.tsx`, `src/components/mosaic/MosaicControls.tsx`,
`src/components/mosaic/__tests__/MosaicPage.test.tsx`. Modify `src/App.tsx`, `src/components/PersonPage.tsx`
(header, line 160 on), `PersonPage.test.tsx`.

**Interfaces:**
- Consumes: `MosaicStage`, `TileCard`, `startShow`, `showReducer`, `hasWebGpu`, `getMosaicPhotos`.
- Produces: route `/people/:id/mosaic` with `?with=<id>,<id>`.

- [ ] **Step 1: Failing tests** (mock the client, `MosaicStage`, and `hasWebGpu`):
  - Requests photos for `[id]`. With `?with=b,id,b,ghost,c,d,e`, requests `[id, b, c, d]`.
  - A saved list for the viewer sends no request. A new answer is saved. Without a viewer email nothing is saved.
  - "Regenerate" is hidden before 10 minutes. After that it requests again and replaces the saved list. A failure
    keeps the old mosaic and shows a message. A 429 answer shows "Too many requests. Try again in one minute."
  - "Add person" lists only visible people with a cover, without the current person. A pick adds it to `with` with
    one `replace` navigation. At 3 added, the control is hidden. A cross removes a person; the current person has none.
  - Circle click shows that person's name. Left, right, space and Escape work; with the card open, left, right and
    space do nothing and Escape closes only the card.
  - One person: no pause button. `reduced`: no pause button.
  - "Open photo" prefetches `['photo', id]`, then navigates to `/photos/<id>` with state `{ mosaic: true }` and
    `viewTransition`. Back shows the same face, with `skipIntro`, and no card.
  - Close goes back to `/people/<id>`.
  - No WebGPU: message "This browser cannot show the mosaic." Stage error: message, "Retry" and "Close"; Retry
    mounts a new stage. Unknown person or no cover: "This person was not found." Photos query error: message and Retry.
  - One `h1`, page title "Mosaic of <name>"; the caption shows the name and "<n> photos".
  - `PersonPage`: the "Mosaic" link shows only with a cover, `photoCount >= 12` and `navigator.gpu`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Route: `{ path: '/people/:id/mosaic', lazy: async () => ({ Component: (await import('./components/mosaic/MosaicPage')).default }) }`
    inside the existing layout children, so `MatchStatus` stays mounted.
  - The page is a full-screen `<dialog>` opened with `showModal()`, dark in both colour schemes.
  - Query `['mosaic', viewer, sortedIds]`, `staleTime` Infinity, previous data kept while the next loads. The query
    function reads the saved list first. It waits until `useMe` answers. Regenerate icon: `MdAutorenew`.
  - `useHistoryState` keys: `mosaic-face` (person id), `mosaic-paused`, `mosaic-seen`.
  - Icons: `MdAutoFixHigh` (wand), `MdPersonAdd`, `MdPause`, `MdPlayArrow`, `MdReplay`, `MdClose`.
  - Cover transition: the person page cover and a first-frame cover image on the page share
    `view-transition-name: pdx-mosaic-cover`. The image fades out when the show leaves `loading`.
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS. Check that the build has a separate
  mosaic chunk.
- [ ] **Step 5: Commit** `feat: add the living mosaic page`.

### Task 10: Manual check and documents

**Files:** Create `docs/agents/mosaic.md`. Modify `AGENTS.md` (table row only), `docs/browsing.md`,
`docs/architecture.md`, `README.md` (one feature line).

- [ ] **Step 1: Check in Chrome** with `PIXDEX_MOCK=1 npm run dev`: intro, morph with 3 people, lens, card, photo open,
  Back, add and remove a person, reduced motion, touch and phone width, light and dark, close. Record a performance
  trace: target 60 frames each second at 56 by 56. Check that the console has no WebGPU errors. Check the browser
  cache: a second open requests no thumbnail again. Adjust tint and easing by eye. Take screenshots for the owner.
- [ ] **Step 2: Write the documents.** `docs/agents/mosaic.md` holds the behaviour, binding rules and the measured
  costs from Task 1. State what was not measured.
- [ ] **Step 3: Final run:** `npm test && npm run lint && npm run build && (cd worker && npm test && npm run typecheck)`
  and `graphify update .`. Expected: PASS.
- [ ] **Step 4: Commit** `docs: describe the living mosaic`.
