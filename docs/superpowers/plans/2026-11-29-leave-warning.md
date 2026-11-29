# Leave Warning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask before the viewer loses an unsaved show video.

**Architecture:** `useShowExport` computes `unsaved` and calls a new hook, `useLeaveGuard`. One shared `LeaveDialog` shows the question. Both players render it.

**Tech Stack:** React 19, react-router 7 data router (`useBlocker`), native `<dialog>`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-leave-warning-design.md`

## Global Constraints

- Dialog copy: title "Leave and lose the video?", buttons "Stay" and "Leave".
- Unsaved: the video is being made, or it is ready and not downloaded or shared. A desktop auto download counts as saved.
- Block a change of path only.
- The dialog is a native modal `<dialog>` inside `.pdx-mosaic-show`. No portal.
- No Worker, D1 or request change.
- ASD-STE100 text. No em dashes.

## Review Focus

- Escape pressed twice in Chrome: the show must stay open while a video is unsaved.
- Space, arrows and Escape while the dialog is open: the show behind must not react.
- The video finishes or fails while the dialog is open: a safe state closes it, a ready video keeps it.
- A share that resolves after a newer video started: it must not mark the newer video as saved.
- "Open photo" from the preview card while a video is unsaved: the dialog is above the card.

---

### Task 1: Guard, dialog and players

**Files:**
- Create: `src/components/mosaic/useLeaveGuard.ts`, `src/components/mosaic/LeaveDialog.tsx`
- Modify: `src/components/mosaic/useShowExport.ts`, `VideoProgress.tsx` (type only), `MosaicPage.tsx`, `src/components/galaxy/GalaxyShow.tsx`, `GalaxyPage.tsx`, `src/index.css`
- Test: `src/components/mosaic/__tests__/MosaicPage.test.tsx`, `src/components/galaxy/__tests__/GalaxyPlayer.test.tsx`

**Interfaces (produces):**
- `useLeaveGuard(unsaved: boolean, discard: () => void): LeaveGuard`
- `interface LeaveGuard { asking: boolean; stay(): void; leave(): void; confirm(action: () => void): void }`. `confirm` runs the action at once when nothing is unsaved.
- `LeaveDialog(props: { guard: LeaveGuard }): ReactElement | null`
- `VideoJob.file.kept?: boolean`, set by a "Download" tap or a completed share.
- `useShowExport` also returns `guard: LeaveGuard`. Its `closeVideo` and `downloadVideo` go through `guard.confirm`.

- [ ] **Step 1: Write the failing tests** in `MosaicPage.test.tsx`, a `describe('leave warning')`:
  - while `makeVideo` is pending: "Close mosaic" shows heading "Leave and lose the video?", the path stays; "Stay" closes the dialog; "Leave" goes to "person page" and aborts the job signal.
  - `router.navigate('/elsewhere')` and `router.navigate(-1)` are blocked while unsaved.
  - a change of search parameters is not blocked.
  - `beforeunload` is `defaultPrevented` while unsaved, and not after a desktop save.
  - desktop save: "Close mosaic" leaves with no dialog.
  - phone, ready: "Close message" asks; after "Download" no dialog; after a resolved share no dialog; after `AbortError` the dialog still shows.
  - phone, ready: "Download video" asks before it calls `makeVideo` again.
  - Cancel the video: no dialog.
  - the video fails while the dialog is open: the dialog closes and the path stays.
  - a key press on the dialog does not toggle the player.
  - In `GalaxyPlayer.test.tsx`: "Close galaxy" and Escape ask while `makeVideo` is pending; "Stay" keeps the galaxy.
- [ ] **Step 2: Run** `npx vitest run src/components/mosaic src/components/galaxy`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `useLeaveGuard`: `useBlocker` with `unsaved && currentLocation.pathname !== nextLocation.pathname`; an effect resets a blocked blocker when `unsaved` is false; `leave()` calls `blocker.proceed()` before `discard()`; a `beforeunload` listener only while `unsaved`. `LeaveDialog`: `showModal` on mount, focus "Stay", stop the propagation of `keydown` and `cancel`, `onClose` means stay. Both page dialogs open again on a native `close` while still connected and not open.
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: warn before leaving with an unsaved video`.

### Task 2: Browser check and documents

**Files:** `docs/agents/mosaic.md`, `docs/agents/galaxy.md`, `docs/browsing.md`

- [ ] **Step 1: Check in Chrome** with `PIXDEX_MOCK=1 npm run dev`: close, Escape twice, Back, reload, full screen and a phone size, on both players.
- [ ] **Step 2: Write the documents.** The browsing guide lists the iPhone limits from the spec.
- [ ] **Step 3: Run** `graphify update .`, commit `docs: describe the leave warning`, push, open the pull request.
