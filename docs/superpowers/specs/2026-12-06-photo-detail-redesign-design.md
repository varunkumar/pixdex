# Photo detail page redesign

Date: 2026-12-06. Size: small change (frontend only). Status: updated after the owner chose browser-side colors. Waiting for approval.

## Intent

The photo detail page (`/photos/:id`) shows too much text and too many buttons. The owner uses it mostly to open the
original, work with people, and go to the album. The page must put those three first and move the rest out of the way.

## Goals

- Put Original, Drive, album and map in one row of icon buttons, in view without scrolling.
- Show people as compact chips. Move the per-face actions into one menu.
- Show Tags, Colors, Patterns, Season and Environment as small icon-led groups with no headings.
- Fold rare facts (camera, lens, exposure, size, format, AI score) into a "Details" disclosure.
- Fold "Suggested caption" into a disclosure.
- Use `react-icons/tb` (already in the app) for every icon. Each icon-only button has an `aria-label` and a tooltip.
- Work from 360 px to desktop, in light and dark themes.

## Non-goals

- No Worker, D1, migration or API change.
- No change to what data the page loads: same requests as today.
- No change to access rules, who sees which control, or the review and face write flows.

## Anti-goals

- Hiding a task that the owner uses often behind a menu or a tab.
- Colour as the only signal. Face status uses an icon plus a text label for screen readers.

## Constraints (from AGENTS.md)

- Hide controls a user cannot use. Do not disable them.
- Face numbers on the chips match the boxes on the photo (same order from `splitFaces`).
- Resolve person names only through the existing data. Never select a raw name.
- Face queries skip ignored faces as today. Owner-only actions stay owner-only.
- Performance: no Worker CPU or D1 change. The page keeps its 2 or 3 requests. Frontend render cost is small:
  fewer DOM nodes, no new loops over large data.

## Approaches

- **A. Photo first, one action bar (chosen).** The photo is on the left and sticks on wide screens. One panel is on
  the right. Top tasks are one tap.
- B. Photo plus tabs. Tidy, but every task needs a tab switch.
- C. Photo plus slide-over info panel. Largest photo, but it hides people and the album link.

## Design (as decided)

Layout. Two columns above 860 px (photo sticky, panel scrolls). One column below. Back link stays at the top.

Panel, top to bottom:

1. Title, date and file name line, and the favourite heart.
2. Action row: Original, Drive (when the link exists), album (named), map (when GPS exists). Below 480 px show icons only.
3. Review row (owner only): stars, overall score, icon button to clear the rating, pencil icon to edit. The edit form
   opens inline as today.
4. People: one chip per face with a numbered avatar, a name, a status icon, and a `⋯` menu. Unnamed face: inline
   select and an ignore icon. "Other faces" and "Ignored faces" stay as links.
5. Description, then icon chips for Season and Environment.
6. Tags, Colors (swatches) and Patterns as three icon-led rows. Species and Subjects keep their rows when present.
7. "Details" disclosure: camera, lens, exposure, dimensions, format and size, AI score, watermark (when known).
8. "Suggested caption" disclosure with a Copy icon button.

Status icons: check = confirmed, sparkle = auto-matched, question mark = unnamed.

Face menu items (owner only): Confirm (auto faces only), Set as cover, Remove name (confirmed faces), "Not X".

## Colors

- A helper in `src/services/` shrinks the loaded thumbnail to about 32 x 32 on a canvas and reads the pixels.
- It groups pixels into 4 or 5 dominant colors, drops near-duplicates, and sorts by share of the photo.
- Each swatch has a tooltip and accessible name with a color word and the hex value (for example "Pink, #E08BB0").
  The word comes from the nearest entry in a small fixed list of color names.
- The thumbnail is same-origin (`/api`), so the canvas can read it. No external service is called.
- If the thumbnail is not loaded or the canvas fails, the Colors row is hidden.
- Cost: no Worker, D1, agent or API change. One canvas read of about 1,000 pixels per photo in the viewer's browser
  (about 1 to 3 ms, to be measured). Run it once per photo, after the image loads, and cache the result per photo id.
- Rejected: store the palette in D1 from the agent. It needs a migration, an ingest change and a full re-index. It can
  be a later project if color search is wanted.

## Calls made by the designer (not yet confirmed by the owner)

- **Confirm** in the face menu uses the existing auto-match review call. It changes only faces that are still `auto`.
  Call `refreshReferences` and `markReviewQueueStale` as the review page does. Drop it if the owner prefers.
- Colors are real: the page reads the photo's dominant colors in the browser (decided with the owner, option 1).
  See "Colors" above. The model's color words no longer show on this page. They stay in search.
- Use native `<details>` for disclosures and the Mantine `Menu` for the face menu (focus handling and keyboard come
  with it).
- The "Show people on photo" switch stays, with a person icon.

## Left to the builder

- Exact icon choices, spacing and breakpoints (use the mockup as a guide).
- Test updates, and the new palette helper with a unit test (pure function on RGBA data).
- Update `docs/agents/frontend.md`, `docs/browsing.md` (Photo details) and `docs/screenshots/photo.png`.
- Check with Chrome DevTools at phone and desktop widths, light and dark, and run `npm test`, `npm run lint`,
  `npm run build`.

Mockup: a static page with dummy data, made in the design session (not kept in the repo).
