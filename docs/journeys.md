# Journeys

A journey is a short tall video of a trip for Instagram. A vehicle or a walker moves on a map from stop to stop.
Each stop shows one or two photos. A red pill shows the distance.

Only you see your journeys. The details for developers are in [journey](agents/journey.md).

## Make a journey

![Journey editor](screenshots/journey-editor.png)

1. Open an album, select the slideshow icon, then **Journey video**. Or open **Journeys** and select an album.
2. Under **Albums**, type a name to add an album. Each album shows as a chip. You can use 10 albums at most.
3. Check the stops. An album with GPS photos gives a stop for each place. An album with no GPS gives one stop.
4. For a stop that shows "needs a place", open it and select **Set place**. Type a name, `lat, lon`, or drop a pin.
5. Open a stop and select one or two photos for it. Select a photo to see it large, then select
   **Pick for this stop**. At two picks, the button replaces the 2nd pick.
   The strip shows the 10 best photos. To pick any other photo, select **All photos of the album**, then select a
   photo in the grid. The grid shows the album oldest first. Select **Show more** for the next 500 photos.
6. Select **Play** to watch it, with the music.

- The journey saves itself. "Saved" shows at the top.
- **Also save on the album** keeps the place on the album for the next journey. Only the album owner sees it.
- The stops are in time order. A number on the map and in the list shows each stop.
- A stop row is closed until you select it. A closed row shows the leg to the next stop and the picked photos.
- To move a stop, drag its grip. Or focus the grip and use the arrow keys. A video has 10 stops at most.
- **Add stop** lists the GPS places that are not in the journey, in time order. **Empty stop** makes a manual stop.
- If you add an album at 10 stops, the journey gets more stops. Remove stops to make the video.

## Opening and closing cards

The first row and the last row of the list are the cards of the video. They have dashed borders.

- Use the switch to show or hide a card.
- The opening card shows a title, a line under it (the dates by default), a photo and the stats.
- The closing card shows a text ("Until next time" by default) and the stats.
- Each card stays 1.5, 2 or 3 seconds.
- The map credit is on the closing card. If you hide that card, the credit goes in a corner.

## Change the look and the time

- In a stop row, select **Walk**, **Car**, **Train** or **Flight** for the next leg.
- Short legs start as walks, long legs as flights. A leg never starts as a train: select it.
- A train leg is a soft curve between the stops, not the rail line. No public service gives rail routes.
- Use the buttons under the player:
  - The music note selects the track.
  - The palette selects **Light** or **Dark**, the car type and a colour for each vehicle.
  - The timer selects **Fast**, **Normal** or **Slow**. Each stop and each leg also has its own time.
  - The last button shows the video full screen.
- The timer panel also shows the video length. Above 90 seconds, the video is too long for a Reel.

## Download the video

1. Select a music track, or **Off**.
2. Select **Download video**. Keep the tab visible until it is done.

- The video is 1080 x 1920 (9:16). It starts and ends with a PixdeX card of 1.5 seconds, as the other videos do.
  The video time in the timer panel includes these cards.
- The page makes the music before you select the button, so the download starts at once.
- If the map does not load, the video uses a plain map, and the page says so.
- The button does not show if your browser cannot make a video.

## Public map services

The map, the routes and the place search use free public services: OpenFreeMap, VersaTiles, OSRM and Photon.

- They get the places of your stops and the text that you search. They do not get your photos.
- If a service is down, the page still works. The map becomes plain, a route becomes a soft curve with "~", or the
  search asks for `lat, lon`. The status line under the map shows this.
- The page tries a soft curve again after 30 seconds, 2 minutes and 10 minutes. You do not have to do anything.
