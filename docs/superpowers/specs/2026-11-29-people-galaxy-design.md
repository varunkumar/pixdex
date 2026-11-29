# People Galaxy: design

Date: 2026-11-29. Status: approved and built.

Mockup (throwaway, invented people): <https://claude.ai/artifact/5JfontHrKKL89rvDdD5hZq>

## Intent

A 3D view that shows how the people in the photos connect. It gives a "wow" moment, as the Living Mosaic does. It also
shows something true about relationships and memories: who is close, which groups exist, and who came or faded over
the years.

## Goals

- Show each person as a face in 3D space. People who share photos are near each other and have a link.
- A viewer can fly to one person and see the closest people.
- A viewer can select a link and see the photos of the two people.
- Play shows the galaxy grow over the years.
- All Mosaic player features: play, timeline, music, picture, video and full screen.
- Good touch control on an iPhone (Chrome) and good mouse control on a computer.

## Non-goals (later)

- Names for groups.
- Highlight stops in the tour, such as the strongest pair.
- New music for the galaxy.
- Filters for an album or a range of years.
- Links for three or more people.
- A browser without WebGPU.

## Anti-goals

- A pretty picture that gives a false idea of the relationships.
- A view that shows a person, name, count or photo that the viewer cannot see.
- A query that runs again at each visit.

## Decisions of the owner

| Topic | Decision |
|---|---|
| Centre | No fixed centre. The links set the positions. The selected person is the temporary centre. |
| People | Each visible person with 5 photos or more, 100 at most, most photos first |
| No shared photos | Lone stars float apart, a little dim. Small islands float apart too. |
| Groups | Coloured clouds from the links. No names. |
| Look | "Nebula" from the mockup. Photo tiles show only on the selected link. |
| Time | The galaxy grows year by year. Quiet links fade a little. |
| Names | Names show on screen only. A picture and a video have no names. |
| Data | One cached result for each viewer for each day |
| Player | All Mosaic player features and the 5 Mosaic tracks, or Off |
| Reduced motion | A still galaxy, without play |
| Controls | Icons, not text buttons |
| Colours | The existing colour patterns of PixdeX |
| Cards | The galaxy video starts and ends with a PixdeX card of 1.5 s. The Mosaic video gets the end card. No card on screen. |

## Approaches (data)

| | A. Saved in the browser | B. Daily server cache (picked) | C. Pair table |
|---|---|---|---|
| Rows read | Full cost on each new device and each regeneration | Full cost once a day for each viewer | Low |
| Rows written | 0 | 1 a day for each viewer | Many, at each face change |
| Migration | No | No | Yes, with triggers |
| After a share ends | Old counts stay | New calculation at the next open | Correct |

The owner picked B: all devices share one result, and a removed share gives a new calculation. C is too complex for a
view that a person opens sometimes.

## What the viewer sees

### Entry

- The People page has a "People Galaxy" button. It shows only with `navigator.gpu` and 2 or more people with 5 photos
  or more. Route: `/people/galaxy`.
- The person page has a button that opens the galaxy with that person selected (`?person=<id>`). It shows only for a
  person with 5 photos or more. If the person is not in the galaxy (the limit of 100), the page selects nobody.
- The page is a lazy route, so that only its visitors load the renderer.

### The galaxy

- Faces do not hide each other. They push apart on screen. A moved face keeps its place until the page closes.
- A face size shows the number of photos, up to a limit. A link width and its moving light show the number of shared photos.
- A link needs 2 shared photos or more.
- Each group has a soft colour cloud. A lone star is a little dim and has no cloud.
- Names show for large, near and selected faces. A person without a name for this viewer shows "Unnamed person".
- The camera turns slowly until the viewer touches it.

### Controls

| Action | Touch | Mouse and keys |
|---|---|---|
| Turn | Drag empty space with one finger | Drag empty space |
| Move a face | Drag the face | Drag the face |
| Zoom | Pinch | Wheel |
| Fly to a person | Tap the face | Click the face |
| Open a link | Tap the line | Click the line |
| Go back one level | Tap empty space | Click empty space, or Escape (Escape closes the page at the top level) |
| Play or pause | Player button | Space |
| Previous or next year | Timeline | Left and right |

The player bar also has a "People" list. It selects a person without a tap in 3D, for keyboard and screen reader users.

### A selected person

The camera flies to the face. The linked people stay bright, and the other people are dim. A card shows the name, the
photo count, the 3 closest people and "Open person". A tap on a line of this person opens that link.

### A selected link

1. The two faces move apart: top and bottom on a tall screen, left and right on a wide screen.
2. Up to 12 shared photos appear between them, oldest first, each with its year. They spread over the years.
3. A tap on a photo opens the Mosaic preview card (`TileCard`), with "Open photo".
4. A card shows the two names, the shared count and the first year. "See all" opens the Timeline with the two people
   as its people filter. The Timeline already shows only photos that have both.

If the request fails, the card shows the error and "Retry". If the viewer can no longer see a photo, it is not in the
answer.

### Timeline and player

- The show has an intro (2.5 s), one step for each year that has photos, and a final hold (6 s).
- A slider sets the time for each year: 1 to 5 s, default 2 s.
- Counts add up year by year. A face appears in its first year. A link appears in the year of its second shared photo,
  and then becomes thicker.
- A link with no shared photo for 3 years or more becomes dimmer. The same rule applies to the finished galaxy.
- Photos without a believable date count only in the final hold.
- Each face has one fixed place, from the final links. The galaxy does not move its faces between years.
- The page shows the year in large text.
- A tap on a face or a line pauses the show, and shows the data up to the current year. The link photos and "See all"
  include all years, and the card says "all years".
- The time stops at the end. Play starts again.

### Music, picture, video, full screen

These follow the Mosaic rules in [`docs/agents/mosaic.md`](../../agents/mosaic.md), with these differences:

- The music runs in parts of about 8 s over the show, not one part for each year. The last part has the final chord.
- A video holds the intro, each year once and the final hold. It uses an automatic camera orbit, not the camera of the
  viewer. It has no selection.
- A picture has the camera angle and the year of the playhead. It has no selection.
- A picture and a video show the year and no names.
- A video starts with a card of 1.5 s ("PixdeX", "People Galaxy") and ends with a card of 1.5 s ("PixdeX"). The music
  covers both. The screen and a picture have no card, because the finished galaxy must stay open to explore.
- Reduced motion: no play, no music button, no light movement and no automatic turn. Fly-to is a cross-fade. The
  picture stays. The video stays, silent and with full motion, as for the Mosaic.

### States

- Loading: stars, then faces when their pictures are ready.
- No WebGPU, a stage error and a failed request: the same message pattern as the Mosaic page, with "Retry" and
  "Close".
- Fewer than 2 people: "The galaxy needs 2 or more people with 5 photos each."
- 429: "Too many requests. Try again in one minute."

## Data

### `GET /people/galaxy`

Returns ids and numbers only. No names and no photo ids.

```json
{
  "people": [{ "id": "p1", "photos": 900, "years": [[2015, 40]] }],
  "links": [{ "a": "p1", "b": "p2", "photos": 86, "years": [[2015, 3]] }]
}
```

- Scope: faces with status `auto` or `confirmed`, not ignored, in albums that the viewer can see.
- A person counts once for each photo.
- People: 5 photos or more, the 100 with the most photos.
- Links: 2 shared photos or more. Keep a link if it is one of the 6 strongest of either person. Then keep the 600
  strongest.
- `years` uses the camera date (`CAMERA_OFFSET_MINUTES`). It omits dates before 1990, after tomorrow or not readable.
  `photos` includes them.
- The query starts from the visible albums, then photos, then faces by photo. It must not walk the faces of albums that
  the viewer cannot see.
- SQL does the grouping and the limits. The Worker does no pair grouping.
- Names, covers and face crops come from `GET /people`. The page drops a person and its links if `GET /people` does not
  list that id.

### Cache

- Table `insights_cache`, topic `galaxy`, one row for each viewer. No migration.
- The cache key holds the India date, a hash of the sorted visible album names and a galaxy version.
- A hit returns the stored text without a parse.
- `POST /insights/refresh` also removes this row. This is acceptable.
- New, moved and ignored faces show at the next day. A deleted or invisible person drops out at once.

### `GET /people/together?a=<id>&b=<id>`

- Returns `{ total, photos: [{ id, thumbnailUrl, year }] }`, with 12 photos at most, spread over the years. In one year
  the best combined score wins.
- Same scope as above. An unknown or invisible id gives `total: 0`.
- The query walks the faces of `a` and probes `b` by photo. The browser sends the person with fewer photos as `a`.
- The browser keeps each answer for the visit.

### Access and limits

- Both routes use the read token and are in the proxy allowlist. They are reads, so a viewer can call them.
- A new rate limiter allows 5 galaxy calculations in 60 s for each viewer. A cache hit does not count.
- A second limiter allows 30 link requests in 60 s for each viewer.

## Performance review

All figures are estimates from recorded measurements of similar queries. Measure them during the build, on local D1.

| Request | D1 rows read | Rows written |
|---|---|---|
| Galaxy, calculation (about 16,000 photos) | 64,474 measured locally (first estimate: 40,000 to 60,000) | 1 |
| Galaxy, cache hit | about 50 (visible albums and 1 cache row) | 0 |
| Selected link | about 9 for each face of the person with fewer photos (measured locally; the first estimate was 4) | 0 |
| `GET /people` (existing, usually cached in the browser) | no change to the route | 0 |

- Tell the owner before the merge if the calculation reads more than 60,000 rows on a library of this size.
- Worker CPU: at most 100 people and 600 links. No embeddings and no blobs. The hash covers album names only. Measure
  live CPU with `wrangler tail` after the deploy.
- Pictures: at most 100 face pictures for the galaxy, 12 at a time, and at most 12 thumbnails for each link.
- Browser: the layout runs once for at most 100 faces. Target 60 frames each second on the owner's iPhone.

## Reuse

| Existing part | Use |
|---|---|
| `src/mosaic/player.ts`, `PlayerBar` | Reuse the behaviour. They depend on the face timeline, so make the timeline an input. |
| `music/` | Reuse the tracks, composer and worker. The part lengths come from the galaxy timeline. |
| `capture.ts`, `video.ts`, `videoStore.ts`, `support.ts`, `VideoProgress` | Reuse through `FrameSource`. The file name and the duration become inputs. |
| `useFullView`, `TileCard`, `useHistoryState` | Reuse |
| `pictures.ts` | Reuse the load method and the limit of 12 |
| `renderer.ts`, `shader.ts` | Not reused. The galaxy has its own renderer. |
| `worker/src/insights/` | Reuse the grouping idea of `PEOPLE_SQL`, the date rule and `cached` |

A change to a shared part must not change the Mosaic. Its tests must pass.

## Calls of the builder

These choices were not discussed. The owner can change them in this review.

- A small WebGPU renderer without a 3D library: faces, lines, glow, clouds and stars. Names, the year on screen and the
  link photos are HTML. A 2D canvas draws the cards and the year of a picture or video.
- Layout and groups are computed in the browser, without random values from the clock: the same data gives the same
  galaxy.
- The page opens, plays the growth once and stops on the finished galaxy.
- Back state: time, pause, selected person or link, and camera, in `useHistoryState`.
- The track and the time for each year are saved in `localStorage` for each viewer.
- A shared viewer can save the picture and video, as for the Mosaic.
- New code is in `src/galaxy/` and `src/components/galaxy/`. Shared player parts can move to a common folder.

## Tests and documents

- Worker: scope for a shared viewer, no extra rows from a second user, ignored faces, limits, cache key after a share
  ends, query plans and row limits.
- Frontend: pure tests for layout, groups, timeline and year totals. Component tests for entry rules, controls, states
  and Back.
- Browser: check the shader and touch control on mock data. Add galaxy data to `dev/mockApi.ts`.
- Documents: new `docs/agents/galaxy.md`, its row in `AGENTS.md`, and `docs/browsing.md`.

## Limits of the truth

- Two people link if they are in the same photo. This does not show why.
- One large event can join two groups that are not close.
- A person who usually holds the camera looks less connected.
- A missing or wrong face name changes the galaxy.
