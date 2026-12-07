# Go to album Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkboxes.

**Goal:** Open an album by name from any page, and open Search with `⌘K` or `Ctrl+K`.

**Architecture:** Frontend only. One list component serves the header popover and the phone drawer.

**Tech Stack:** React 19, Mantine `Combobox` and `Popover`, TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-album-jump-design.md`

## Global Constraints

- No Worker or database change. Names come from `getAlbums()` with query key `['album-names']`, stale 5 minutes.
- The request starts only when the panel or the drawer opens.
- Recent albums: 5 at most, one list for each email, in this browser.

## Review Focus

- A name with `/` or `#` opens the correct album.
- A recent album that is no longer visible does not show.
- Broken or blocked `localStorage` does not break the page.
- A failed name request shows a message, not an empty list.
- `Ctrl+K` on a Mac keeps its text editing action.

### Task 1: Recent albums

- [ ] Create `src/services/recentAlbums.ts`: `recentAlbums(email: string): string[]`, `recordAlbum(email: string, name: string): void`.
- [ ] Test in `src/services/__tests__/recentAlbums.test.ts`: newest first, no duplicates, 5 at most, per email, broken storage.
- [ ] `AlbumPhotos` records an album after its photos load. Do not record Favourites.

### Task 2: The list and its two places

- [ ] Create `src/components/AlbumJump.tsx`: `AlbumJump({ autoFocus?, onPick })` and `AlbumJumpButton()`.
- [ ] Order: "Recent", then "All albums". Typed text: names that start with it first.
- [ ] `Layout` puts the button after the "Albums" link, and the list below it in the open drawer.
- [ ] Test in `src/components/__tests__/AlbumJump.test.tsx`.

### Task 3: Search shortcut

- [ ] `Layout` handles `⌘K` (Mac) or `Ctrl+K`: open `/search` and focus `[data-search-box]`.
- [ ] On `/search`, only focus the box. Keep the address.
- [ ] Test in `Layout.test.tsx`.

### Task 4: Docs, checks, pull request

- [ ] Update `docs/browsing.md` and `docs/agents/frontend.md`.
- [ ] Run `npm test`, `npm run lint`, `npm run build`. Check in a browser with `PIXDEX_MOCK=1`.
