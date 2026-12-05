# Album slideshow picker and carousel: design

Date: 2026-12-06. Size: project. Replaces the photo selection of the
[album slideshow](2026-11-29-album-slideshow-design.md). Read first: [slideshow](../../agents/slideshow.md),
[shows](../../agents/shows.md), [albums](../../agents/albums.md).

## Intent

The automatic slideshow does not scale: it is slow, fails or stutters (owner report, not reproduced). A user picks up
to 20 photos for the animated slideshow. A second, simple carousel plays all photos of an album.

## Goals

- A user picks 4 to 20 photos of one album and plays them in the three looks, with music, picture and video.
- A carousel of all album photos with originals: auto-advance, pause, previous, next, full screen.
- Load, memory and D1 cost of both do not grow with the album size, except one small page for each 500 photos.

## Non-goals and anti-goals

- No automatic pick, shuffle or length choice.
- No picks on the server, no sharing of picks, no drag to reorder.
- The carousel has no export, music, looks, filters or video animation.
- The animated slideshow still uses thumbnails only.

## Approaches

| Subject | Options | Picked |
|---|---|---|
| Selection | Hand pick only; hand pick beside the automatic pick; fix the automatic pick | **Hand pick only** |
| Picks | Browser; D1 for each user; D1 for each album | **Browser** (owner): no migration, no D1 write |
| Carousel list | Pages of `/search`; one answer with all photos; keyset pages | **Keyset pages**: no offset, no count, small answers |

## Entry

- The slideshow icon on the album page opens a menu: "Play all photos" and "Create slideshow".
- "Play all photos" shows for an album with 1 photo or more. It needs no WebGPU.
- "Create slideshow" shows with WebGPU and 4 photos or more.
- Owners and viewers see both.

## Picker

- "Create slideshow" sets `pick=1` in the URL. The album page then is in pick mode, on the Photos tab.
- A tap on a tile adds or removes the photo. It does not open the photo page. A picked tile shows its number.
- Pages, page size, sort and the people, known and species filters work as before. Picks stay across them.
- A bar at the bottom shows "7 of 20", the picked thumbnails (each one removes its photo), "Clear", "Done" and "Play".
- At 20, other tiles cannot be added. The bar says "20 photos is the limit".
- "Play" is hidden below 4 photos. The bar then says how many more photos it needs.
- Picks are saved at once in `localStorage` (`pixdex.slideshow.picks`), for each viewer and album: `{ id, hash }`.
- The show plays the photos in pick order.
- Owner controls on tiles ("Set as cover") are hidden in pick mode.

## Animated slideshow

- Route `/albums/:name/slideshow` stays. It reads the picks and the album summary (visibility).
- An album that the viewer cannot see shows "This album was not found."
- Fewer than 4 picks shows a message and a "Pick photos" button.
- A scene has 4 photos and lasts 12 s. 20 photos give 5 scenes, about 1 minute. The last scene can have fewer.
- Each photo comes to the front or the middle once, for about 3 s.
- `drift`, `table` and `river` get places for 4 photos. Cards are not larger than today (700 units).
- The "Story river" description no longer says "in date order".
- Controls stay, without length and shuffle. A new "Edit photos" button opens the picker.
- A video is about 1 minute, so a phone gets 4K.
- A thumbnail that does not load stays a dark card, as today. The user removes it in the picker.
- Delete `GET /albums/slideshow`, its query, limiter, proxy path, `pick.ts` and the length code.

## Carousel

- Route `/albums/:name/carousel`, lazy, in a modal dialog like the shows.
- Order: date, oldest first. Undated photos come last. The whole album, with no filter.
- Each photo is shown whole (contain) on a dark page, with a short cross-fade. No text over it.
- The next photo comes 5 s after the current one is on screen.
- Controls: previous, play or pause, next, "37 of 3000", full screen, close.
- Keys: left, right, space, Escape. Swipe left or right on touch.
- Previous and next keep the play or pause state. The show stops at the last photo. Play then starts again.
- No wrap before the first photo.
- The thumbnail shows first. The original replaces it when it is decoded.
- The browser loads only the originals of the current and the next photo. Quick steps load none until one rests.
- An original that fails or cannot be decoded (for example HEIC) leaves the thumbnail. The 5 s start then.
- Full screen uses `useFullView`. A wake lock holds while it plays. A hidden tab pauses the timer.
- Reduced motion: no cross-fade, and it starts paused.
- The photo number and pause are Back state.

## Route `GET /albums/carousel?name=&after=`

- Answer: `{ total, photos: [{ id, hash }], next }`. 500 photos at most. `next` is null at the end.
- Scope: `scopeFor`. 404 for an album that the viewer cannot see, 400 for an empty name or a bad cursor.
- Keyset on `(date_time, id)`. Null and empty dates form the last part.
- SQL builds the list. The Worker passes the text on.
- New migration: index `idx_photos_album_order (album, date_time, id, content_hash)`, partial, so a page needs no sort.
- Add the path to the Pages proxy allowlist. No rate limiter: one request is bounded.
- The browser asks for the next page when 20 photos remain.

## Cost

| Item | Now | After |
|---|---|---|
| Animated slideshow: D1 rows read | about 6 for each album photo | 0 beyond the album summary |
| Animated slideshow: thumbnails | 100 to 300 | 4 to 20 |
| Carousel page | none | about 1,500 rows and 1 album row, 0 written |
| Carousel originals | none | 1 access check and 1 proxy request for each photo, 1 each 5 s |
| Photo insert | | 1 more index row written |

- Worker CPU: no loop over photos. Original bytes pass through the Pages proxy, not the Worker.
- Pin the plan in `query-plans.test.ts`. Measure rows read with a local D1 of 16,000 photos.

## Checks

- Unit tests: picks store, pick mode, layouts for 4 photos, carousel timer and loading, route, plan and proxy.
- Browser, mock data: pick, play, video, carousel, full screen, phone size.
- Not possible here: a real iPhone and real originals. The owner checks them.

## Docs

Update `docs/shows.md`, `docs/agents/slideshow.md`, `albums.md`, `shows.md`, `access.md` and `dev/mockApi.ts`.

## Left to the builder

- Component and file names, exact places of the cards, styles.
