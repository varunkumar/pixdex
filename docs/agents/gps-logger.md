# GPS logger

Code: `ios/PixdeX/Sources/Tracks/`. Design: [GPS logger](../superpowers/specs/2027-01-01-gps-logger-design.md).
Nothing goes to the Worker.

- Location is read only between Start and Stop. Never log a coordinate.
- `TrackRecorder.shared` serves the Tracks tab and the intents. Start needs "Always" and precise location. Losing
  either one ends the session. Start fails if the track file cannot be made. The notice stays in UserDefaults until
  Dismiss.
- The intents have `openAppWhenRun = false` and work with the phone locked. A voice start with the phone locked was
  proven on the phone with a test build. A voice start after a swipe away is not yet confirmed.
- Point rule: a fix worse than 50 m, or more than 5 s older than Start, is ignored. A point is saved after
  `Settings.trackDistance` metres, read at Start. Stop saves the latest position with the stop time. There are no
  time-based points: Lightroom places a photo on a straight line between two points.
- Keep `distanceFilter` off in Core Location. With a filter, Stop does not know the latest position.
- Files: `Application Support/PixdeX/tracks`, one CSV for each session (`epoch,lat,lon,ele,accuracy`), written point
  by point, excluded from iCloud backup. The marker file `open` names a running session. A marker at the next start
  means that the app was killed: the session ends at its last point and the app shows a notice.
- Export writes one GPX 1.1 file to the temporary folder, one `trkseg` for each session, times in UTC.
- A day is a local calendar day. A session over midnight is in two days.
