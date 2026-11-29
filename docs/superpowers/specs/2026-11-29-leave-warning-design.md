# Leave warning for videos: design

Date: 2026-11-29. Size: small. Pull request 1 of 2. It goes before the [album slideshow](2026-11-29-album-slideshow-design.md).

## Intent

A show video takes minutes to make, and the page can lose it with one tap. Ask before the owner loses it.
It applies to the Mosaic and the People Galaxy now, and to the album slideshow later.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| One hook that `useShowExport` uses | One place. All players get it. | **Picked** |
| A check in each page | Three copies, easy to miss a path | Rejected |
| Make the video in a background worker that survives navigation | Large change. A reload still loses it. | Rejected |

## Unsaved states (agreed)

| State | Warn |
|---|---|
| Preparing, music, frames, saving | Yes |
| Ready, no tap on "Download" and no completed share | Yes |
| Share sheet open, or closed without a share | Yes |
| Download started (automatic on desktop, or a tap), or share completed | No |
| Failed or cancelled | No |
| Picture save | No |

## Behaviour

- Close, Escape, Back and in-app links: a dialog "Leave and lose the video?" with "Stay" and "Leave".
- "Close message" on an unsaved video shows the same dialog.
- "Leave" continues the action. "Stay" keeps the page, and the video work goes on.
- Reload and tab close: `beforeunload`. The browser supplies the text.
- If the video becomes safe while the dialog is open, the page stays and the dialog closes.
- A tap on "Download" or a completed share marks the video as saved.

## How

- A new hook, `useLeaveGuard(unsaved)`, uses `useBlocker` (react-router data router) and `beforeunload`.
  It adds the listener only while `unsaved` is true.
- It blocks a change of path only. A change of the search parameters on the same path does not count.
- `useShowExport` computes `unsaved`, calls the hook and returns the dialog state. One shared component draws the dialog.
- The dialog renders inside `.pdx-mosaic-show`, not in a portal. A portal is hidden behind a modal `<dialog>` and in full screen.
- Chrome can close a modal `<dialog>` on a second Escape, also after `preventDefault`. Check this in a browser. The show
  must not close while a video is unsaved.

## iPhone limits (agreed, put them in `docs/browsing.md`)

- No warning on tab close, reload, pull to refresh or app close.
- No warning on app switch or screen lock. iOS can pause or end the page.
- No warning on Back to a page outside PixdeX.
- Swipe Back inside PixdeX is expected to show the dialog. The owner checks it on the phone.

## Calls of the builder (change them in review)

- "Download video" while an unsaved video is ready replaces that video. It shows the same dialog first.
- A change of people, photos, track or time still cancels a video with no dialog, as today. "Regenerate" also.

## Non-goals

No change to how a video is made. No Worker, D1 or request change (CPU and rows: zero).

## Checks

Unit tests for each state and each leave path, on both players. Browser: Chrome desktop for Escape, Back, reload, tab
close and full screen. Documents: `docs/agents/mosaic.md`, `docs/agents/galaxy.md`, `docs/browsing.md`.
