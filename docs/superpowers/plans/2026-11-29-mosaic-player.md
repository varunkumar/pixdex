# Mosaic Player Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Control the mosaic like a video, show a finer face and a sharp card photo, save a picture or a video, and
open saved mosaics.

**Architecture:** The show becomes a pure function of one time value (`timeline.ts`). A small store (`player.ts`)
moves that time. The stage turns the time into one tile movement and a progress value (`frames.ts`), so the screen,
the picture and the video use the same code. The renderer draws to the screen or to an `OffscreenCanvas`.

**Tech Stack:** React 19, Mantine, WebGPU and WGSL, WebCodecs, `mediabunny` 1.66.5, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-mosaic-player-design.md`

## Global Constraints

- Branch `feat/mosaic-player` from `main`. Commit after each task. Do not push without a request from the owner.
- No change in `worker/`, `functions/`, the database or the mosaic route. The limit stays at 4 people and 400 photos.
- Times: intro 2500 ms, hold 5000 ms, movement 1200 ms, resume 1000 ms after lens or card.
- Flight start: 60% of the pictures, or 3000 ms with at least 1 picture.
- Grid: 100 by 100. Below 700 px width: 64 by 64. Card: `min(90vmin, 900px)`.
- Picture: PNG, 4000 by 4000. Video: MP4, H.264, 60 fps, 2160 px, else 1080 px, no sound.
- File names: `pixdex-mosaic-YYYY-MM-DD-HHMMSS.png` and `.mp4`, local time.
- `mediabunny` loads only through `import()` when the viewer selects download.
- No names, controls or lens in a picture or video. No original file before a card opens.
- Hide controls that a user cannot use. Do not disable them.
- Update `docs/agents/mosaic.md` in the commit of each task that changes behaviour or a file in its table.
- ASD-STE100 in all text. No em dashes. Do not bypass the pre-commit hook. Run `graphify update .` after code changes.
- Performance review: Worker CPU and D1 do not change, except one originals request and 1 D1 query for each opened card.

## Review Focus

1. The tab is hidden during playback, then shown: the time must not leap (Task 2 test).
2. A person is removed while the playhead is past the new end: the time stays valid (Task 2 test).
3. A card closes and another opens before the first original arrives: the wrong photo never shows (Task 6 test).
4. People or photos change while a video is made: the video stops, and no file is saved (Task 9 test).
5. Saved data from version 1 (no `ids`) or damaged data: the saved list still works (Task 7 test).

---

### Task 1: Timeline (pure)

**Files:**
- Create: `src/mosaic/timeline.ts`
- Test: `src/mosaic/__tests__/timeline.test.ts`

**Interfaces (produces):**

```ts
export const INTRO_MS = 2500, HOLD_MS = 5000, MOVE_MS = 1200;
export type Moment =
  | { kind: 'intro'; progress: number }
  | { kind: 'hold'; face: number }
  | { kind: 'move'; from: number; to: number; progress: number };
export function duration(faces: number): number;
export function videoDuration(faces: number): number;
export function holdStart(face: number): number;
export function momentAt(t: number, faces: number): Moment;
export function faceOf(m: Moment): number;              // intro: 0; move: `from` below 0.5, then `to`
export function advance(t: number, ms: number, faces: number): number;
export function blocks(faces: number): { face: number | null; start: number; ms: number }[]; // null: intro
export function clock(ms: number): string;              // 4200 -> '0:04'
```

- [ ] **Step 1: Write the failing tests**

```ts
it('has the lengths of the design', () => {
  expect([duration(1), duration(3), videoDuration(1), videoDuration(3)]).toEqual([7500, 21100, 7500, 19900]);
});
it('gives the intro, each hold and each movement', () => {
  expect(momentAt(0, 3)).toEqual({ kind: 'intro', progress: 0 });
  expect(momentAt(1250, 3)).toEqual({ kind: 'intro', progress: 0.5 });
  expect(momentAt(2500, 3)).toEqual({ kind: 'hold', face: 0 });
  expect(momentAt(8100, 3)).toEqual({ kind: 'move', from: 0, to: 1, progress: 0.5 });
  expect(momentAt(holdStart(2) + 5600, 3)).toEqual({ kind: 'move', from: 2, to: 0, progress: 0.5 });
});
it('holds the only face until the end and after it', () => {
  expect(momentAt(7500, 1)).toEqual({ kind: 'hold', face: 0 });
  expect(momentAt(99999, 1)).toEqual({ kind: 'hold', face: 0 });
});
it('loops to the end of the intro with more faces, and stops with one', () => {
  expect(advance(21000, 200, 3)).toBe(2600);
  expect(advance(7400, 500, 1)).toBe(7500);
});
it('names the face of a movement by its half', () => {
  expect(faceOf({ kind: 'move', from: 0, to: 1, progress: 0.49 })).toBe(0);
  expect(faceOf({ kind: 'move', from: 0, to: 1, progress: 0.5 })).toBe(1);
});
it('has one block for the intro and one for each person', () => {
  expect(blocks(2)).toEqual([
    { face: null, start: 0, ms: 2500 }, { face: 0, start: 2500, ms: 6200 }, { face: 1, start: 8700, ms: 6200 },
  ]);
  expect(blocks(1)[1]).toEqual({ face: 0, start: 2500, ms: 5000 });
});
it('writes a time', () => expect([clock(0), clock(4999), clock(61000)]).toEqual(['0:00', '0:04', '1:01']));
```

- [ ] **Step 2: Run** `npx vitest run src/mosaic/__tests__/timeline.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the interface.** `duration` is `INTRO_MS + HOLD_MS` for 1 face, else
  `INTRO_MS + faces * (HOLD_MS + MOVE_MS)`. Clamp `t` below 0 to 0.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic timeline`

---

### Task 2: Player store

**Files:**
- Create: `src/mosaic/player.ts`
- Test: `src/mosaic/__tests__/player.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:

```ts
export const RESUME_MS = 1000, MAX_STEP_MS = 100;
export interface PlayerState {
  t: number; faces: number; paused: boolean; reduced: boolean;
  started: boolean; busy: boolean; scrubbing: boolean;
}
export interface Player {
  get(): PlayerState;                       // same object until something changes
  subscribe(listener: () => void): () => void;
  start(now: number): void;
  tick(now: number): void;
  running(now: number): boolean;            // true if a tick can move the time now or later
  toggle(now: number): void;
  seek(t: number, now: number): void;       // clamps to 0 .. duration(faces) - 1
  goTo(face: number, now: number): void;    // seek(holdStart(face))
  step(by: 1 | -1, now: number): void;
  setBusy(busy: boolean, now: number): void;
  setScrubbing(on: boolean, now: number): void;
  hold(ms: number, now: number): void;      // the time waits for `ms`
  setFaces(faces: number, face: number, now: number): void;
}
export function createPlayer(o: { faces: number; t: number; paused: boolean; reduced: boolean }): Player;
```

Rules:
- The time moves only if started, not paused, not reduced, not busy, not scrubbing, and after any wait.
- One tick adds at most `MAX_STEP_MS`.
- With 1 face, the end sets `paused`. `toggle` at the end starts at 0.
- `setBusy(false)` waits `RESUME_MS`. `toggle` and `seek` remove a wait.
- Reduced motion: a start time inside the intro becomes `holdStart(0)`, `paused` is true, and `toggle` does nothing.
- `setFaces`: no change if the count and the face at `t` stay. In the intro, keep `t`. Else go to `holdStart(face)`.

- [ ] **Step 1: Write the failing tests**

```ts
const make = (o = {}) => createPlayer({ faces: 3, t: 0, paused: false, reduced: false, ...o });
const run = (p: Player, from: number, ms: number) => { for (let n = from; n <= from + ms; n += 50) p.tick(n); };

it('waits for the start', () => { const p = make(); run(p, 0, 1000); expect(p.get().t).toBe(0); });
it('moves with the ticks', () => { const p = make(); p.start(0); run(p, 0, 1000); expect(p.get().t).toBe(1000); });
it('does not leap after a long gap', () => { const p = make(); p.start(0); p.tick(60000); expect(p.get().t).toBe(100); });
it('stops while busy and waits 1 s after', () => { /* setBusy(true,0), run: t 0; setBusy(false,1000);
  run to 1950: t 0; run to 2500: t > 0 */ });
it('stops at the end with one face, and play starts again', () => { /* faces 1, t 7450: run; t 7500, paused;
  toggle: t 0, not paused */ });
it('jumps to a person and steps around', () => { /* goTo(2): holdStart(2); step(1): holdStart(0);
  step(-1): holdStart(2) */ });
it('stays still with reduced motion', () => { /* reduced: t 2500, paused true, toggle keeps paused, run keeps t */ });
it('keeps a valid time when a person goes', () => { /* t holdStart(2); setFaces(2, 0): t 2500;
  expect(t).toBeLessThan(duration(2)) */ });
it('does not advance while scrubbing, and seek clamps', () => { /* seek(-5): 0; seek(1e9): duration(3) - 1 */ });
it('tells listeners only about changes', () => { /* a paused tick calls no listener; get() returns the same object */ });
```

Write each commented test as real code with those values.

- [ ] **Step 2: Run** `npx vitest run src/mosaic/__tests__/player.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `createPlayer`.** Keep `lastTick` and `waitUntil` in the closure, not in the state.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the mosaic player store`

---

### Task 3: Tile movements (pure)

**Files:**
- Create: `src/mosaic/frames.ts`
- Modify: `src/mosaic/shader.ts` (`SPREAD` becomes 0.35)
- Test: `src/mosaic/__tests__/frames.test.ts`

**Interfaces:**
- Consumes: `Moment` (Task 1), `TileInstance` (`layout.ts`), `TILE_FLOATS` (`shader.ts`).
- Produces:

```ts
export type MoveKind = 'intro' | 'morph' | 'fade';
export interface Shot { from: number | null; to: number; kind: 'intro' | 'morph'; progress: number }
export function shotOf(m: Moment): Shot;   // hold f: { from: f, to: f, kind: 'morph', progress: 1 }
/** `from` is null for the intro. Float order is the same as in `Renderer.setLayout` today. */
export function buildMove(from: TileInstance[] | null, to: TileInstance[], kind: MoveKind, side: number): Float32Array;
```

Rules for `buildMove`:
- `morph`: instance `i` goes from `from[i].cell` to `to[i].cell`. Delay `noise(i, 3) * 0.7`, curve
  `(noise(i, 4) - 0.5) * 0.35`.
- `intro`: each tile starts at a radius of `side * (1.2 + noise(i, 2) * 0.5)` from the centre. The window size has no
  effect. Delay and curve as today, curve times 0.5.
- `fade`: the start photo and tint come from the `from` tile in the same cell. Delay and curve are 0.
- Move `noise` from `renderer.ts` to this file.

- [ ] **Step 1: Write the failing tests:** `shotOf` for the three moment kinds. `buildMove` with `side` 4:
  - `morph` puts `from[i]` cell in floats 0 and 1, `to[i]` cell in floats 2 and 3, and tints in 4 to 9 (0 to 1).
  - `intro` start points are all at distance `>= 1.2 * 4` and `<= 1.7 * 4` from `(2, 2)`.
  - `fade` has float 10 equal to the photo of the `from` tile in that cell, and delay 0.
  - Two calls with the same input give equal arrays.
- [ ] **Step 2: Run** `npx vitest run src/mosaic/__tests__/frames.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: describe tile movements as data`

---

### Task 4: Renderer, stage and page run on the player

**Files:**
- Modify: `src/mosaic/renderer.ts`, `src/mosaic/shader.ts`, `src/components/mosaic/MosaicStage.tsx`,
  `src/components/mosaic/MosaicPage.tsx`, `src/components/mosaic/MosaicControls.tsx`, `docs/agents/mosaic.md`
- Delete: `src/mosaic/show.ts`, `src/mosaic/__tests__/show.test.ts`
- Test: `src/components/mosaic/__tests__/MosaicStage.test.tsx`, `MosaicPage.test.tsx`

**Interfaces:**
- Consumes: Tasks 1 to 3.
- Produces:

```ts
// renderer.ts
export interface MosaicFrames { setMove(data: Float32Array, kind: MoveKind): void; draw(progress: number): void }
export interface MosaicSnapshot extends MosaicFrames { canvas: OffscreenCanvas; destroy(): void }
export interface MosaicRenderer extends MosaicFrames {
  resize(width: number, height: number, pixelRatio: number, board: Board): void;
  setPicture(photo: number, bitmap: ImageBitmap): void;
  setLens(point: { x: number; y: number } | null, focusCell: number | null): void;
  /** Same pictures, its own tiles. `draw` submits at once, on an opaque dark background. */
  snapshot(size: number): MosaicSnapshot;
  destroy(): void;
}
// MosaicStage.tsx props
{ people: PersonSummary[]; photos: MosaicPhoto[]; player: Player; locked: boolean; label: string;
  onPick; onError }
```

Renderer rules:
- Tile buffer, uniform buffer, depth texture and move state belong to a "view". The screen and each snapshot are views.
  They share the pipeline and the atlas.
- Remove `Transition`, `setLayout`, `clearPictures` and the JavaScript `ease`.
- The gap between tiles is a share of the tile (6%), not 0.6 px, so all output sizes look the same.
- Replace the shader curve with `p*p*p*(p*(p*6-15)+10)`. Movement scale becomes `1 + 0.35 * sin(PI * moved)`.

Stage rules:
- Layouts: `arrange(usable, colors, portrait, side)` for each face, cached by person id. `usable` is each photo that
  did not fail. Clear the cache when the list completes, a photo fails or the list changes.
- An animation frame loop calls `player.tick(now)` and draws `shotOf(momentAt(t, faces))`. It stops when
  `player.running(now)` is false and no bridge runs. A player change requests one frame. Never draw inside the
  listener: React can still hold the old people. Clamp the face to the people of the stage.
- Call `setMove` only if from, to, kind or the layout cache changed. Else call only `draw`.
- Before the start, draw the finished face of the current moment (flat colours first).
- `player.start` after the first layout, at 60% of the pictures, or 3 s later with 1 picture or more. With reduced
  motion, start with the first layout.
- Bridge: a short movement on the wall clock (`MOVE_MS`) from the layout on screen. Use it for a new photo list or
  people (`morph`), for a completed list outside the intro (`fade`) and for each reduced-motion face change (`fade`).
  Reduced motion always uses `fade`. Call `player.hold(MOVE_MS, now)` for a bridge.
- Lens and pick work only if started, the moment is a hold and no bridge runs. Lens and card use `player.setBusy`.
- A click during the intro calls `player.goTo(0)`.

Page rules:
- `createPlayer` once, with history values `mosaic-time` (default 0) and `mosaic-paused`. Remove `mosaic-face` and
  `mosaic-seen`. Save the time before the photo page opens, and when pause changes.
- Read the state with `useSyncExternalStore`. The old toolbar and face row stay in this task. "Replay" calls `seek(0)`.
- Keys: space calls `toggle`. Left and right call `step`.
- People change: `setCast`, then `player.setFaces`.
- Show the cover face only if the start time is 0. It fades when `started` is true.

- [ ] **Step 1: Rewrite the stage tests** for the new interface (the harness gets a real player). Keep each behaviour of
  today's tests that still applies, and add:
  - `sends one movement for each segment and only a progress between` (advance 8 s: `setMove` count 3, kinds
    `intro`, `morph`, `morph`; `draw` last progress between 0 and 1 in a movement).
  - `shows the exact moment after a seek` (`player.seek(8100)`: `draw` last called with 0.5).
  - `holds the time while the lens is open and 1 s after`.
  - `bridges a new photo list and holds the time`.
  - `cross-fades a jump with reduced motion`.
  - `has no lens and no pick in the intro, a movement or a bridge`.
- [ ] **Step 2: Update the page tests:** replace `rest`, `finishIntro` and show assertions with `props().player`. Add
  `restores the time and the pause after Back` and `starts the intro again with Replay`.
- [ ] **Step 3: Run** `npx vitest run src/components/mosaic`. Expected: FAIL.
- [ ] **Step 4: Implement renderer, shader, stage and page.** Delete `show.ts` and its test.
- [ ] **Step 5: Run** `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 6: Check in Chrome** (`PIXDEX_MOCK=1 npm run dev`, open a mosaic with 3 people): no console errors (the
  shader compiles), intro, loop, lens and card work.
- [ ] **Step 7: Update `docs/agents/mosaic.md`** (parts table, times, Back state) and commit
  `feat: drive the mosaic from a timeline`

---

### Task 5: Player bar and finer face

**Files:**
- Create: `src/components/mosaic/PlayerBar.tsx`
- Modify: `MosaicControls.tsx` (remove `MosaicFaces`, pause and replay), `MosaicPage.tsx`, `src/index.css`,
  `src/mosaic/layout.ts` (`gridFor`), `src/mosaic/board.ts`, `src/mosaic/renderer.ts`, `src/mosaic/shader.ts`,
  `docs/agents/mosaic.md`, `docs/browsing.md`
- Test: `src/components/mosaic/__tests__/PlayerBar.test.tsx`, `board.test.ts`, `layout.test.ts`, stage and page tests

**Interfaces:**
- Consumes: `Player`, `blocks`, `clock`, `momentAt`, `faceOf`, `Control`.
- Produces:

```ts
export default function PlayerBar(props: {
  player: Player; people: PersonSummary[]; nameOf: (id: string) => string; fixed: string;
  onRemove: (id: string) => void; actions?: ReactNode;   // camera and download, Tasks 8 and 9
}): ReactElement | null;                                  // null until `started`
// board.ts
export function lensCells(side: number): number;          // side * 5 / 56
export function focusScale(side: number): number;         // side * 6 / 56
```

Bar rules:
- Face button, accessible name `People: <name>`. It opens a popover (`.pdx-mosaic-list`, `withinPortal={false}`) with
  one row for each person: face, name, `<photoCount> photos`. A row calls `goTo`. Each added person has
  `Remove <name>`.
- Play or Pause (not with reduced motion), timeline, `clock(t) / clock(duration)`, `actions`.
- Timeline: `role="slider"`, name `Timeline`, `aria-valuemin` 0, `aria-valuemax` and `aria-valuenow` in whole seconds,
  `aria-valuetext` `<name>, <time> of <total>`. One element for each block, with width by its time. Pointer down sets
  scrubbing, captures the pointer and seeks. Move seeks. Up or cancel ends scrubbing. Home and End seek.
- The window key handler ignores events inside `.pdx-mosaic-list`.
- Below 700 px, the timeline has its own row.

Face rules: `gridFor` gives 64 or 100. `boardFor` uses `size = max(1, min(width, height - 176))` with no rounding to
the grid. The shader takes `lensCells` and `focusScale` as uniforms (in place of `pad0` and `pad1`).

- [ ] **Step 1: Write the failing tests** for the bar: hidden before start; names the person at the time; list jumps and
  removes (no remove for `fixed`); no Play with reduced motion; slider values and text at `t = 4000` with 3 people
  (`aria-valuenow` 4, max 21, text `Asha, 0:04 of 0:21`); pointer down at half of a 200 px track seeks to half of the
  duration and sets `scrubbing`; pointer up clears it; End seeks to the last millisecond.
- [ ] **Step 2: Change the board, grid and stage tests:** `gridFor(699)` 64, `gridFor(700)` 100;
  `boardFor(1000, 800, 100)` is `{ x: 188, y: 88, size: 624 }`; `lensCells(56)` 5, `focusScale(56)` 6. Update tile
  coordinates in the stage tests. Page tests: no `Replay` button, no photo caption.
- [ ] **Step 3: Run** `npx vitest run src/mosaic src/components/mosaic`. Expected: FAIL.
- [ ] **Step 4: Implement.** Retrieve guidance first with `modern-web-guidance` for the slider and popover.
- [ ] **Step 5: Run** `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 6: Measure one layout** at side 100 with 400 and with 12 photos (a temporary Vitest file in the
  scratchpad folder, not committed). Target 50 ms. If 12 photos is slower, lower `MAX_SWAP_REACH` until it meets the
  target and the neighbour test still passes.
- [ ] **Step 7: Check in Chrome** at 1280 by 850 and 390 by 844: bar, seek, lens size, motion, 60 fps.
- [ ] **Step 8: Update docs** and commit `feat: add the mosaic player bar and a finer face`

---

### Task 6: Sharp preview card

**Files:**
- Modify: `src/services/originals.ts`, `src/components/mosaic/TileCard.tsx`, `src/index.css`, `docs/agents/mosaic.md`
- Test: `src/components/mosaic/__tests__/TileCard.test.tsx`

**Interfaces (produces):** `export function originalPath(id: string): string` (`/api/originals/<encoded id>`), also used
by `getOriginalUrl`.

- [ ] **Step 1: Write the failing tests** (stub `Image` so that the test settles `decode()`):
  - `shows the thumbnail first, then the decoded original`.
  - `loads no original without a picked tile`.
  - `keeps the thumbnail when the original fails`, and no alert shows.
  - `stops the load on close` (the stub `src` becomes `''`).
  - `never shows the original of an earlier card` (open p1, close, open p2, resolve p1: the picture is not p1).
- [ ] **Step 2: Run** `npx vitest run src/components/mosaic/__tests__/TileCard.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** with one effect keyed on `picked?.photo.id`. Keep the result with its id. Set `CARD_PX` 900,
  share 0.9, CSS width `min(90vmin, 900px)` and picture `max-height: calc(min(90vmin, 900px) - 90px)`.
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 5: Update docs** (costs: one originals request for each opened card) and commit
  `feat: show a sharp photo in the mosaic card`

---

### Task 7: Saved mosaics list

**Files:**
- Create: `src/components/mosaic/SavedList.tsx`
- Modify: `src/mosaic/saved.ts`, `MosaicControls.tsx`, `MosaicPage.tsx`, `docs/agents/mosaic.md`, `docs/browsing.md`
- Test: `saved.test.ts`, `MosaicPage.test.tsx`

**Interfaces (produces):**

```ts
export interface SavedGroup { ids: string[]; savedAt: number }
export function listSaved(viewer: string): SavedGroup[];            // newest first
export function deleteSaved(viewer: string, ids: string[]): void;   // never throws
```

Rules:
- `writeSaved` also stores `ids` in the given order. Without valid `ids`, use the ids of the key.
- The toolbar button `Saved mosaics` opens a popover list. A row has the face circles, the date, the accessible name
  `Open mosaic of <names>` and a button `Delete mosaic of <names>`.
- Show only groups whose people are all usable, without the open group. Hide the button if the list is empty.
- Open: go to `/people/<ids[0]>/mosaic?with=<rest>` with `replace`. Keep the location state only if the page person
  stays.
- `MosaicShow` key: attempt and page person. A cached list uses the order of the current address.

- [ ] **Step 1: Write the failing tests:** order is stored; a version 1 entry lists its ids; damaged data gives `[]`;
  delete removes one entry of one viewer; page: button hidden with only the open group or with an unknown person; open
  changes the address with no request; a new page person starts at time 0; delete removes the row; the same set under
  another page person puts that person first.
- [ ] **Step 2: Run** `npx vitest run src/mosaic/__tests__/saved.test.ts src/components/mosaic`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 5: Update docs** and commit `feat: list saved mosaics`

---

### Task 8: Save a picture

**Files:**
- Create: `src/mosaic/capture.ts`
- Modify: `MosaicStage.tsx`, `MosaicPage.tsx`, `docs/agents/mosaic.md`, `docs/browsing.md`
- Test: `src/mosaic/__tests__/capture.test.ts`, stage and page tests

**Interfaces:**
- Consumes: `renderer.snapshot`, `momentAt`, `shotOf`, `buildMove`.
- Produces:

```ts
// capture.ts
export const PICTURE_PX = 4000;
export interface FrameSource { canvas: OffscreenCanvas; draw(t: number): void; destroy(): void }
export function fileName(extension: 'png' | 'mp4', date: Date): string;
export function saveBlob(blob: Blob, name: string): void;
export async function takePicture(source: FrameSource, t: number): Promise<Blob>; // draws, converts, destroys
// MosaicStage.tsx
export interface StageHandle { frames(size: number): FrameSource | null }
// new props: ref?: Ref<StageHandle>; onComplete?: (complete: boolean) => void
```

Rules:
- `frames` returns null until all photos finished and all portraits are ready.
- `draw(t)` uses the timeline only: no bridge, no lens, full motion also with reduced motion.
- Call `convertToBlob` in the same task as the draw.
- The camera button `Save picture` shows only after `onComplete(true)`. It saves the moment at `player.get().t`.
- A failure shows `Could not save the picture.` in the warning area.

- [ ] **Step 1: Write the failing tests:** `fileName('png', new Date(2026, 10, 29, 4, 5, 6))` is
  `pixdex-mosaic-2026-11-29-040506.png`; `saveBlob` clicks a link with that `download` name and revokes the URL;
  `takePicture` draws `t` before `convertToBlob({ type: 'image/png' })` and destroys the source also on failure; stage:
  `frames` null before completion, then a snapshot of the size whose `draw(8100)` uses progress 0.5, also with reduced
  motion; page: the button appears only after completion and saves one file.
- [ ] **Step 2: Run** `npx vitest run src/mosaic src/components/mosaic`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 5: Check in Chrome:** the PNG is 4000 by 4000, equals the screen moment and has a dark background.
- [ ] **Step 6: Update docs** and commit `feat: save a mosaic picture`

---

### Task 9: Download a video

**Files:**
- Create: `src/mosaic/video.ts`
- Modify: `src/mosaic/support.ts`, `MosaicPage.tsx`, `package.json`, `package-lock.json`, `docs/agents/mosaic.md`,
  `docs/browsing.md`, `docs/architecture.md`
- Test: `src/mosaic/__tests__/video.test.ts`, `support.test.ts`, page tests

**Interfaces:**
- Consumes: `FrameSource`, `videoDuration`, `fileName`, `saveBlob`.
- Produces:

```ts
// support.ts
export interface VideoChoice { size: number; bitrate: number; codec: string }
export const VIDEO_CHOICES: VideoChoice[]; // 2160, 24_000_000, 'avc1.640034'; 1080, 10_000_000, 'avc1.64002a'
export async function videoChoice(): Promise<VideoChoice | null>; // VideoEncoder.isConfigSupported at 60 fps
// video.ts
export const VIDEO_FPS = 60;
export async function makeVideo(o: {
  source: FrameSource; faces: number; choice: VideoChoice; signal: AbortSignal; onProgress(share: number): void;
}): Promise<Blob>; // always destroys the source
```

`video.ts` uses `Output`, `Mp4OutputFormat({ fastStart: 'in-memory' })`, `BufferTarget`,
`CanvasSource(canvas, { codec: 'avc', quality: new Quality(bitrate) })`, `addVideoTrack(track, { frameRate: 60 })`,
`start`, `track.add(i / 60, 1 / 60)`, `finalize` and `cancel`. Frame `i` draws `i * 1000 / 60`. The frame count is
`Math.round(videoDuration(faces) * 60 / 1000)`. Await each `add`. Do not use timers or animation frames.

Page rules:
- The button `Download video` shows only after completion and with a `VideoChoice`.
- While a video is made, the button shows a ring with the percent, and its name is `Cancel video (<n>%)`.
- Abort on a second click, on unmount, and when people or photos change.
- Failure: `Could not make the video.`. An abort shows nothing.
- Load `video.ts` with `import()`.

- [ ] **Step 1: Install** `npm install mediabunny@^1.66.5`. Expected: 1 new dependency.
- [ ] **Step 2: Write the failing tests** with `vi.mock('mediabunny')`: 1194 frames for 3 faces; frame 600 draws 10000
  and has timestamp 10; progress ends at 1; an abort after 10 frames calls `cancel`, not `finalize`, and destroys the
  source; an `add` error does the same and rejects; `videoChoice` picks 2160, then 1080, then null (also without
  `VideoEncoder`); page: no button without a choice; click saves one `.mp4`; second click aborts and saves nothing;
  removing a person aborts and saves nothing; failure message.
- [ ] **Step 3: Run** `npx vitest run src/mosaic src/components/mosaic`. Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** `npm test && npm run lint && npm run build`. Expected: PASS. `mediabunny` is in its own chunk.
  Record its size and the gzip size.
- [ ] **Step 6: Check in Chrome:** make a video with 3 people. Play it. Verify 2160 by 2160, 19.9 s, 60 fps, smooth
  motion and no controls. Make one more in a hidden tab. Cancel one. Record the file size and the encoding time.
- [ ] **Step 7: Update docs** and commit `feat: download a mosaic video`

---

### Task 10: Final checks and documents

**Files:**
- Modify: `docs/agents/mosaic.md`, `docs/browsing.md`, `docs/architecture.md`

- [ ] **Step 1: Run** `npm test && npm run lint && npm run build`, then `cd worker && npm test && npm run typecheck`.
  Expected: PASS.
- [ ] **Step 2: Check by hand in Chrome:** play, seek, lens, card with and without an original, picture, video, cancel,
  saved list, phone width and reduced motion. Confirm that no originals request starts before a card opens.
- [ ] **Step 3: Measure and record** in `docs/agents/mosaic.md`: frame time with 10,000 tiles, layout time, video size
  and encoding time, bundle size. Say what was not measured (a real phone, live originals).
- [ ] **Step 4: Link** the new design in `docs/agents/mosaic.md`. Check each document against the code.
- [ ] **Step 5: Run** `graphify update .` and commit `docs: describe the mosaic player`
