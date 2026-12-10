# Journey polish: design

Short design. The approved mockup is `editor-v7.html` (brainstorm session, not committed).

## Intent

The owner made the first journey videos and found 11 problems in the editor and the player. This work fixes them in
one pull request.

## Decisions

1. Albums: one chip box with a typeahead ("Add an album…"), 10 albums at most. Each choice shows the album date and,
   for a loaded album, its GPS count.
2. Red lines: route points behind the tilted camera flip when they are projected. The overlay clips each line at a
   near plane before it projects the points, and drops markers behind the camera.
3. The player bar is the slideshow bar: a timeline with one block per stop, play, time, Music, Look (🎨: map and route
   colour) and Time (⏱: pace and the Reel note), and full screen. The "Look and time" section goes.
4. Photos: a Dock strip (thumbs grow near the pointer). A click opens a lightbox with Pick and arrows.
5. Music plays in the preview: the stage uses the mosaic player and `createSoundtrack`.
6. An approximate route tries again by itself after 30 s, 2 min and 10 min. There is no button.
7. Stops are in time order. "Add stop" lists the GPS spots that are not in the journey, in time order, then "Empty stop".
8. Full screen, as in the other shows (`useFullView`).
9. The music for the video is composed in the background while the owner edits. The download uses it.
10. Stop rows are closed by default. An open row holds the name, place, time, photos and the leg to the next stop.
11. Map markers are numbered teardrop pins. Future stops are grey. The current stop is larger and hops.

Opening and closing cards are rows in the stop list, with an on/off switch. The preview shows them too. Update
(2026-12-10): the video keeps the PixdeX cards at each end, outside these cards, as the other videos do. The closing card carries the map credit; with it off, the credit is in a
corner.

## Approaches

- Keep separate cards (`withCards`) and add journey cards in the editor only. Rejected: the preview and the video
  differ.
- Draw the cards on the journey overlay, as timeline segments. Chosen: one renderer for the screen and the video.

## Cost

No Worker or D1 change other than an optional `cards` field in the saved journey JSON (the zod schema accepts it).
No new table, index or query. Rows read and written are the same as before. Route retries and music composition run
in the browser only.
