# Photo detail redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the photo detail page so the top tasks (Original, people, album) are one tap and the rest is quiet.

**Architecture:** Frontend only. `PhotoDetail` keeps its data loading. Three new small components (`PhotoActions`,
`PhotoTags`, `PhotoInfo`) replace the 13-field grid and the five cards. `PhotoFaces` becomes a row of chips with a
Mantine `Menu`. A pure palette helper reads real colors from the loaded thumbnail.

**Tech Stack:** React 19, Mantine, `react-icons/tb`, Vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-06-photo-detail-redesign-design.md`

## Global Constraints

- Hide controls a user cannot use. Do not disable them.
- Face numbers on chips match the boxes on the photo (`splitFaces(...).shown` order).
- Person names only from existing face data (`face.personName`). Never a raw `p.name`.
- No Worker, D1, agent or API change. No new request on the page.
- Every icon-only button has an `aria-label` and a tooltip. Status is never color only.
- Text follows ASD-STE100. No em dashes.

## Review Focus

- A photo with no GPS, no Drive link, no album, no tags, no colors: no empty rows and no empty buttons.
- A viewer (not owner): no review row, no face menu, no select. Names stay visible.
- A face whose `personName` is null: shows the existing "unnamed person" text, not blank.
- Thumbnail fails to load or canvas read throws: Colors row is hidden, page still works.
- A fully grey or single-color photo: palette returns 1 to 2 swatches, no crash, no duplicates.

---

### Task 1: Palette helper

**Files:**
- Create: `src/services/palette.ts`, `src/services/__tests__/palette.test.ts`

**Interfaces:**
- Produces: `interface Swatch { hex: string; name: string; share: number }`,
  `dominantColors(rgba: Uint8ClampedArray, max?: number): Swatch[]`, `loadPalette(src: string): Promise<Swatch[]>`
  (draws the image to a 32 x 32 canvas, calls `dominantColors`, resolves `[]` on any failure).

- [ ] **Step 1: Write failing tests** in `palette.test.ts`: (a) all-red RGBA gives one swatch `{hex:'#FF0000', name:'Red', share:1}`;
  (b) half red, half blue gives two swatches sorted by share; (c) near-duplicate shades merge into one; (d) a grey image gives
  one swatch named `Grey`; (e) empty array gives `[]`; (f) `max` caps the count.
- [ ] **Step 2: Run** `npx vitest run src/services/__tests__/palette.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `dominantColors`: quantize each pixel to 4 bits per channel, count buckets, merge buckets closer
  than a fixed RGB distance, sort by share, take `max` (default 5), ignore fully transparent pixels. Name each by the nearest
  entry in a fixed list of about 16 color names (Red, Orange, Yellow, Green, Teal, Blue, Purple, Pink, Brown, Black, White,
  Grey and a few more). Implement `loadPalette` with `new Image()`, `crossOrigin = 'anonymous'`, `OffscreenCanvas` or a
  canvas element, wrapped in try/catch.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): read dominant colors from a thumbnail`.

### Task 2: Detail panel components

**Files:**
- Create: `src/components/PhotoActions.tsx`, `src/components/PhotoTags.tsx`, `src/components/PhotoInfo.tsx`, `src/hooks/usePalette.ts`
- Modify: `src/components/PhotoDetail.tsx`
- Test: `src/components/__tests__/PhotoDetail.test.tsx`, new `PhotoTags.test.tsx`

**Interfaces:**
- Consumes: `loadPalette` (Task 1), `getOriginalUrl`, `getDriveUrl`, `mapsUrl`, `exposureSummary`, `formatPhotoDate`.
- Produces: `PhotoActions({ photo })` (Original, Drive, album, map as icon links with visible label above 480 px),
  `PhotoTags({ photo, palette })` (Season and Environment chips, Species, Subjects, Tags, Colors swatches, Patterns),
  `PhotoInfo({ photo })` (native `<details>` "Details": camera, lens, exposure, dimensions, format and size, AI score,
  watermark when known), `usePalette(src: string | null): Swatch[]` (React Query, key `['palette', id]`, `staleTime: Infinity`).

- [ ] **Step 1: Update and add failing tests.** In `PhotoDetail.test.tsx`: link names become `Original`, the album link name
  is `Bandipur`, map link keeps `/view on map/i`; camera, lens, exposure, size values are found after opening "Details"
  (`fireEvent.click(screen.getByText('Details'))`); the "File name" label test becomes a test that the file name shows
  in the date line; watermark tests look inside Details. In `PhotoTags.test.tsx`: no row renders for empty arrays; a
  swatch has `aria-label` like `Pink, #E08BB0`; empty palette hides the Colors row; season renders an icon chip.
- [ ] **Step 2: Run** `npx vitest run src/components/__tests__/PhotoDetail.test.tsx src/components/__tests__/PhotoTags.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the three components and `usePalette`. Rewrite the `PhotoDetail` return: two-column layout (photo
  sticky above 860 px using a CSS class in `index.css`, one column below), panel with title and date line and heart,
  `PhotoActions`, `PhotoReview`, `PhotoFaces`, description, `PhotoTags`, `PhotoInfo`, caption disclosure with a Copy
  `ActionIcon`. Keep the lightbox, face-box toggle (with a person icon), back link and error states unchanged.
  Use Mantine `Tooltip`, `ActionIcon`, `Anchor` with `react-icons/tb`. Mock `usePalette` or `loadPalette` in the test.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `npm run lint`.
- [ ] **Step 5: Commit** `feat(web): redesign the photo detail panel`.

### Task 3: People chips and face menu

**Files:**
- Modify: `src/components/PhotoFaces.tsx`, `src/components/__tests__/PhotoFaces.test.tsx`

**Interfaces:**
- Consumes: `workerApiClient.reviewAutoFaces(personId, { confirm: [faceId], reject: [] })`, `refreshAfterReview`.
- Produces: same exports and props as today (`PhotoFaces({ photoId, canEdit, open, onOpenChange })`).

- [ ] **Step 1: Update and add failing tests.** Keep every existing behavior test (name, create, reject, unassign, cover,
  ignore, restore, viewer sees no controls), now reaching actions through the `Actions for <name>` menu button. Add:
  auto face menu has `Confirm` and it calls `reviewAutoFaces('pe1', { confirm: ['f1'], reject: [] })`; confirmed face
  menu has no `Confirm`; status icon has an accessible label (`Confirmed`, `Auto-matched`, `Unnamed`); viewer sees names
  and no menu.
- [ ] **Step 2: Run** `npx vitest run src/components/__tests__/PhotoFaces.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the chip row: numbered avatar (`FaceTile`), name, status icon, Mantine `Menu` for the owner.
  Unnamed owner face: inline `Select`, "New person" in the menu or select, and an ignore icon button. Ignored faces show
  a Restore icon button. Keep the existing mutations, error text and the "Other faces" and "Ignored faces" links.
  Remove the `Card` and its `People` heading wrapper only if the page supplies its own small "People" label.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): show people as chips with a face menu`.

### Task 4: Compact review row

**Files:**
- Modify: `src/components/PhotoReview.tsx`, `src/components/__tests__/PhotoReview.test.tsx`

- [ ] **Step 1: Update tests:** `Clear rating` and `Edit details` are found by `aria-label`; the "Overall" text reads `9.0 / 10`
  with the old long hint in a tooltip; editing form and save calls are unchanged.
- [ ] **Step 2: Run** `npx vitest run src/components/__tests__/PhotoReview.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** a card-less row (stars, score, `×` and pencil `ActionIcon`s). The edit form opens below it.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): compact the review row`.

### Task 5: Docs, screenshot, full checks

**Files:**
- Modify: `docs/agents/frontend.md`, `docs/browsing.md` (Photo details), `docs/screenshots/photo.png`

- [ ] **Step 1:** Update the docs for the new layout, palette and Confirm action. Follow `docs/style.md` limits.
- [ ] **Step 2:** Run `npm test`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 3:** Run `PIXDEX_MOCK=1 npm run dev`, check the page at 390 and 1280 px, light and dark, with Chrome DevTools.
  Retake `docs/screenshots/photo.png` (dummy data only). Close the pages that were opened.
- [ ] **Step 4:** Run `graphify update .`. Commit `docs: photo detail redesign`. Push the branch and open a PR. Do not merge.
