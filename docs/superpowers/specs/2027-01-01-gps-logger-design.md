# GPS logger in the PixdeX iPhone app: design

Date: 2027-01-01. Status: approved.

## Intent

Record GPS tracks only during a shoot. Start and stop by voice. Keep the tracks on the phone until the owner exports
them as GPX (usually every 3 to 4 days). The owner uses the files in Lightroom.

## Approaches

| Approach | Trade-off |
|---|---|
| Voice Control gestures that change DailyGPX permission | Fragile, and accepts any voice |
| A separate logger app | Keeps PixdeX for photos only, but adds a second app to sign and install |
| A logger in PixdeX (picked by the owner) | One app and one Siri name |

## Behavior

- Siri: "Start GPS tracking using PixdeX" and "Stop GPS tracking using PixdeX" (App Intents). They work with the
  phone locked and do not open the app.
- A new **Tracks** tab has Start and Stop, the status (start time, point count, last accuracy), a map and the history.
- One Start to Stop is one session. A second Start keeps the current session. Stop with no session says so.
- Permission: "Always" and precise location, so that a voice start works from the background. The app reads location
  only between Start and Stop. iOS shows the location indicator during that time.
- If permission or precise location is missing, Start records nothing and says why.
- Each point goes to disk when it arrives. If iOS ends the app (force quit, restart), the session ends at its last
  point. The app shows this on the next open. It does not resume.
- The owner can swipe the app away between sessions. A voice start must still work. Do not swipe it away during a session.
- A session is usually 3 to 4 hours at most.

## Settings

- Settings moves from a sheet on the Sync tab to its own tab.
- "Point distance": 5 m (default), 10 m or 25 m. A change applies to the next Start.

## Map and history

- The Tracks tab shows a MapKit map. During a session it shows the current track and position.
- History lists the days, newest first, with duration, distance and point count for each.
- A tap on a day draws its sessions on the map. A date range draws all its days.
- Export and delete are in the history view.
- Without a network, the track lines show but the map background can be empty.

## Export

- Choose one day, several days or a custom date and time range. Days use the local time of the phone.
- The result is one GPX 1.1 file: time in UTC, latitude, longitude, elevation. Each session is one track segment.
- The share sheet sends the file (AirDrop or Files). The app uploads nothing.
- Data stays after an export. Only the owner deletes it, per day, with a confirmation.

## Constraints

- The app has free signing, so the installed build expires after 7 days. An expired app cannot record. Reinstall
  over the top before a shoot. Do not delete the app: that deletes the tracks.
- No Worker or D1 change. Added CPU and rows: zero. The phone cost is battery, during a session only.

## Builder's calls (please check)

- Best accuracy with precise location. Save a point after 5 m of movement (the owner can select 10 or 25 m). Save also one point at Start and one at
  Stop. There is no time rule: Lightroom Classic places a photo on a straight line between two points (measured on
  83 photos of one trip), so a stay needs no repeated points.
- A fix with an accuracy worse than 50 m is not saved.
- Tracks are excluded from iCloud backup. A lost phone loses the tracks that you did not export.
- No automatic stop. A forgotten session records until Stop.

## Not in scope

Photo geotagging, photos on the track map, upload to PixdeX, Apple Watch, changes to DailyGPX.

## Verification

First, a test build on the phone: voice start after a swipe away, with the screen locked. The design depends on it.
Measure the battery use of one session of 3 hours.

Unit tests for the session store, the date range filter and the GPX writer. On the phone: voice stop with
the screen locked, a walk of 10 minutes, and one import into Lightroom Classic.
