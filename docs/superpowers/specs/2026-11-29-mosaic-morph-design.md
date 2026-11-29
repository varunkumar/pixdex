# Mosaic morph and larger lens: design

Date: 2026-11-29. Status: approved.
This document replaces the "Motion" part of [`2026-11-29-mosaic-player-design.md`](2026-11-29-mosaic-player-design.md),
and its movement time and lens size.

## Intent

One face changes into the next face. Only the face must change smoothly. The background can change abruptly.

## Cause of the old effect

Each tile kept one photo and travelled to a cell with a matching brightness. With two almost equal faces on the 100 by
100 grid, the median tile travelled 23 to 32 cells. This looked like tiles that fly out and in.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| Change each cell in place, slow in a face oval and fast outside it | Small change. Eyes and mouths line up only approximately. | **Selected by the owner** |
| Also find face landmarks and bend one face into the other | A true morph. Much more work and probably a library of some MB. | Later, only if needed |

## Design

- No tile moves between two faces. Each cell blends its colour and photo.
- A tile in the face oval changes during the whole movement. The oval has radii of 0.27 and 0.34 of the board.
- A background tile changes from 44% to 56% of the movement. A soft edge joins the two.
- The movement takes 2 s. A bridge takes the same time.
- The intro flight does not change. The screen, a picture and a video use the same path.
- Lens: radius `side * 9 / 56` tiles and focus tile `side * 10 / 56` times. The owner wanted a larger tile on hover.

## Performance

No change to the Worker, D1 or requests.
