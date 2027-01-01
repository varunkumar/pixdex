# GPS Logger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record GPS tracks in the PixdeX iPhone app between a voice Start and Stop, show them on a map, and export GPX.

**Architecture:** All code is new in `ios/PixdeX/Sources/Tracks/`. A `TrackStore` owns one append-only file for each
session. A `TrackRecorder` reads a `LocationSource` and writes to the store. Views and App Intents use one shared recorder.

**Tech Stack:** Swift, SwiftUI, Core Location, MapKit, App Intents, XCTest. iOS 27.0. No new dependency.

**Spec:** `docs/superpowers/specs/2027-01-01-gps-logger-design.md`

## Global Constraints

- Phrases: "Start GPS tracking using PixdeX" and "Stop GPS tracking using PixdeX". They work with the phone locked
  and do not open the app.
- Location is read only between Start and Stop. Start needs "Always" and precise location.
- A point is saved after 5 m of movement, plus one at Start and one at Stop. No time rule.
- GPX 1.1: time in UTC, latitude, longitude, elevation. One session is one `<trkseg>`.
- Days use the local time of the phone. Only the owner deletes data, per day, with a confirmation.
- Tracks are excluded from iCloud backup. The app uploads nothing. No Worker or D1 change.
- Never log a coordinate.
- Simulator for tests: `iPhone 18 Pro Max`. Text in Simplified Technical English, no em dashes.
- Branch `feature/gps-logger`. One version bump (`npm run bump -- minor`) before the first commit. Never push to `main`.

Test command (all tasks), from `ios/PixdeX`:
`xcodegen generate && xcodebuild test -scheme PixdeX -destination 'platform=iOS Simulator,name=iPhone 18 Pro Max'`

## Review Focus

1. The first fix is an old cached position: it must not be saved (Task 3).
2. A fix with poor accuracy (indoors, negative or more than 50 m): it must not be saved (Task 3).
3. Stop before the first good fix: no point, no empty day, a clear answer (Task 3).
4. A session that crosses midnight: each day shows its own points, and delete of one day keeps the other (Task 2).
5. Permission removed or precise location turned off during a session: the session ends and says why (Task 3).

Also: a broken last line in a session file (the app was killed in a write) is skipped (Task 2).

---

### Task 1: Prove that a voice start works (throwaway, on the phone)

The design depends on this. Do it first. Do not continue if it fails.

**Files:** Create `ios/PixdeX/Sources/Tracks/Probe.swift` (deleted after the test). Modify `ios/PixdeX/project.yml`.

- [ ] **Step 1:** Create the branch, run `npm run bump -- minor`.
- [ ] **Step 2:** In `project.yml` `info.properties`, add:
  `UIBackgroundModes: [location]`;
  `NSLocationWhenInUseUsageDescription` and `NSLocationAlwaysAndWhenInUseUsageDescription`:
  "Records your GPS track between Start and Stop. The track stays on this iPhone.";
  `INAlternativeAppNames: [{INAlternativeAppName: Pix Dex}]`.
- [ ] **Step 3:** In `Probe.swift`, add a start intent and an `AppShortcutsProvider` with the start phrase. The intent
  starts a `CLLocationManager` (`allowsBackgroundLocationUpdates`, best accuracy) and appends the time of each fix to a
  file in Documents. Add a temporary button that asks for "Always" and shows the fix count.
- [ ] **Step 4:** Run `scripts/install-ios.sh`.
- [ ] **Step 5:** The owner does: allow "Always", swipe the app away, lock the phone, say the phrase, walk 5 minutes,
  open the app.
  Pass: fixes cover the 5 minutes. Fail: ask the owner about the fallback (Start opens the app,
  `openAppWhenRun = true`), then update the spec before Task 4.
- [ ] **Step 6:** Delete `Probe.swift`. Commit `project.yml` and the version files.

### Task 2: Track store, day summaries and GPX

**Files:**
- Create: `Sources/Tracks/TrackStore.swift`, `Sources/Tracks/TrackDays.swift`, `Sources/Tracks/GPX.swift`
- Test: `Tests/TrackStoreTests.swift`, `Tests/GPXTests.swift`

**Interfaces (produces):**
- `struct TrackPoint: Equatable { time: Date; latitude, longitude, elevation, accuracy: Double }`
- `struct TrackSession: Identifiable { id: String; points: [TrackPoint] }`
- `final class TrackStore { init(directory: URL = <Application Support/PixdeX/tracks>) }` with
  `begin(at: Date) throws -> String`, `append(_ point: TrackPoint, to id: String) throws`,
  `end(_ id: String) throws`, `takeInterrupted() -> Bool`, `sessions() -> [TrackSession]` (oldest first, no empty
  session), `delete(day: Date, calendar: Calendar) throws`.
- `struct TrackDay: Identifiable { date: Date; duration: TimeInterval; distance: Double; count: Int }`
- `func trackDays(_ sessions: [TrackSession], calendar: Calendar) -> [TrackDay]` (newest first; duration and distance
  are summed inside sessions, never across them)
- `func trackSegments(_ sessions: [TrackSession], in intervals: [DateInterval]) -> [[TrackPoint]]` (half open
  `[start, end)`, one segment per session, empty segments removed)
- `func gpx(_ segments: [[TrackPoint]]) -> String`

File format: one line per point, `epochSeconds,lat,lon,ele,accuracy`. A marker file `open` holds the id of the session
that is not ended. `takeInterrupted()` returns true one time if the marker exists, and removes it.

- [ ] **Step 1: Write the failing tests** (temporary directory; calendar with time zone `Asia/Kolkata`)
  - `testAppendAndReload`: a new store on the same directory returns the same points.
  - `testBrokenLastLineIsSkipped`: append `"17987,12."` to the file; `sessions()` returns only the good points.
  - `testDirectoryIsExcludedFromBackup`: `isExcludedFromBackup == true`.
  - `testSessionOverMidnight`: points at 23:59 and 00:01 local give two `TrackDay`; `delete` of the first keeps
    the second.
  - `testInterrupted`: `begin`, new store, `takeInterrupted()` is true then false; after `end` it is false.
  - `testSegmentsAcrossSessions`: two sessions and one range over both give two segments; a point at `end` is out.
  - `testGPX`: output parses with `XMLParser`; has `version="1.1"`, `creator="PixdeX"`, two `<trkseg>`, `<ele>`,
    and `<time>2027-01-01T03:30:00Z</time>` for 09:00 in Kolkata.
- [ ] **Step 2:** Run the tests. Expected: build fails, types missing.
- [ ] **Step 3:** Implement the three files.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ios): store GPS tracks and write GPX`.

### Task 3: Recorder

**Files:**
- Create: `Sources/Tracks/TrackRecorder.swift`, `Sources/Tracks/LocationSource.swift`
- Test: `Tests/TrackRecorderTests.swift`

**Interfaces:**
- Consumes: `TrackStore`, `TrackPoint`.
- Produces:
  - `enum LocationAccess { case ready, notAsked, notAlways, approximate, denied }`
  - `protocol LocationSource: AnyObject { var access: LocationAccess { get }; var onFix: ((TrackPoint) -> Void)? { get set }; var onAccessChange: (() -> Void)? { get set }; func requestAccess(); func start(); func stop() }`
  - `final class CoreLocationSource: NSObject, LocationSource`
  - `enum StartResult { case started, alreadyRunning, blocked(LocationAccess) }`,
    `enum StopResult { case stopped(points: Int), notRunning }`
  - `@MainActor final class TrackRecorder: ObservableObject`, `static let shared`,
    `init(source: LocationSource, store: TrackStore, now: @escaping () -> Date = Date.init)`,
    `@Published private(set) startedAt: Date?`, `points: [TrackPoint]`, `lastAccuracy: Double?`, `notice: String?`,
    `func start() -> StartResult`, `func stop() -> StopResult`

`CoreLocationSource`: best accuracy, no distance filter, `allowsBackgroundLocationUpdates`,
`showsBackgroundLocationIndicator`, `pausesLocationUpdatesAutomatically = false`. `requestAccess` asks "When In Use",
then "Always". The recorder applies the 5 m rule, so that Stop knows the latest position.

- [ ] **Step 1: Write the failing tests** (`FakeLocationSource`, fixed clock)
  - `testFiveMetreRule`: fixes at 0 m, 3 m, 6 m give 2 points.
  - `testStaleAndInaccurateFixesIgnored`: a fix 60 s before start, accuracy -1 and accuracy 51 give 0 points.
  - `testStopSavesLatestPosition`: after fixes at 0 m and 3 m, `stop()` 600 s later adds the 3 m position with the
    stop time.
  - `testStopBeforeFirstFix`: `.stopped(points: 0)`, `sessions()` is empty.
  - `testStartTwice` gives `.alreadyRunning` and one session. `testStopWhenIdle` gives `.notRunning`.
  - `testBlocked`: access `notAlways`, `approximate`, `denied`, `notAsked` give `.blocked`, source not started.
  - `testAccessLostEndsSession`: change access to `approximate`; `startedAt == nil`, source stopped, `notice` set.
  - `testInterruptedNotice`: a store with an open marker gives a `notice` at init.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. A write error sets `notice` and keeps recording.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ios): record a GPS session`.

### Task 4: Siri intents

**Files:** Create `Sources/Tracks/TrackIntents.swift`. Test: `Tests/TrackIntentTests.swift`.

**Interfaces:**
- Consumes: `TrackRecorder.shared`, `StartResult`, `StopResult`.
- Produces: `StartTrackingIntent`, `StopTrackingIntent`, `PixdeXShortcuts: AppShortcutsProvider`,
  `func spokenAnswer(_ r: StartResult) -> String`, `func spokenAnswer(_ r: StopResult) -> String`.

Both intents: `openAppWhenRun = false` (or the result of Task 1), `authenticationPolicy = .alwaysAllowed`.
Phrases use `\(.applicationName)`.

- [ ] **Step 1:** Write `testAnswers`: `.started` is "GPS tracking started."; `.alreadyRunning` is "GPS tracking is
  already on."; `.blocked(.notAlways)` is "Open PixdeX and allow location access Always.";
  `.blocked(.approximate)` is "Turn on Precise Location for PixdeX."; `.stopped(points: 12)` is "GPS tracking stopped.
  12 points saved."; `.notRunning` is "GPS tracking is not on." `.notAsked` and `.denied` use the `notAlways` text.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ios): start and stop tracking with Siri`.

### Task 5: Tracks tab, map, history and export

**Files:**
- Create: `Sources/Tracks/TracksView.swift`, `Sources/Tracks/TrackMap.swift`, `Sources/Tracks/TrackExportView.swift`,
  `Sources/Tracks/TrackExport.swift`
- Modify: `Sources/App/AppModel.swift` (`AppTab.tracks`), `Sources/App/RootView.swift` (tab "Tracks", icon `map`)
- Test: `Tests/TrackExportTests.swift`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces: `func dayIntervals(_ days: Set<Date>, calendar: Calendar) -> [DateInterval]`,
  `func exportFile(_ sessions: [TrackSession], intervals: [DateInterval], calendar: Calendar, directory: URL) throws -> URL?`
  (nil when the range has no point; name `PixdeX yyyy-MM-dd.gpx`, or `PixdeX yyyy-MM-dd to yyyy-MM-dd.gpx`).

Screen, top to bottom: notice; map (`MapPolyline` for each segment, `UserAnnotation` only during a session); status
(start time, point count, accuracy) and Start or Stop; history rows (date, duration, distance, points). A tap on a day
draws it on the map. "Export" opens `TrackExportView`: pick days (multi-select) or a custom From and To date and time,
see it on the map, then `ShareLink` the file. Swipe to delete a day, with a confirmation. A "Allow location" button
shows only while access is not `ready`.

- [ ] **Step 1:** Write `testExportNames` (one day, two separate days), `testExportEmptyRangeIsNil`,
  `testDayIntervalsUseLocalMidnight` (Kolkata: 2027-01-01 starts at `2026-12-31T18:30:00Z`).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Read sessions when the tab shows and after Stop or delete, not in `body`.
- [ ] **Step 4:** Run. Expected: PASS. Then in the simulator, set a moving location (Features > Location > City Run),
  record, and take a screenshot of the map and the history.
- [ ] **Step 5:** Commit `feat(ios): Tracks tab with map, history and GPX export`.

**Added by the owner during the build:** a fourth tab "Settings" holds `SettingsView` (the sheet on Sync goes
away; leaving the tab calls `rebuildEngineIfIdle()`). `Settings.trackDistance: Int` (5, 10 or 25, default 5; other
values give 5) has a "Point distance" picker. `TrackRecorder.init` takes `distance: @escaping () -> Double`, read at
Start. Tests: `testTrackDistanceDefaultsAndRejectsOtherValues`, `testDistanceIsReadAtStart`.

---

### Task 6: Docs, phone check and pull request

**Files:** Modify `ios/PixdeX/README.md` (use: permission, phrases, export, 7 day signing limit, do not swipe away
during a session), `docs/agents/iphone-app.md` (rules: recorder, file format, constraints), `AGENTS.md` (add "GPS
logger" to the `ios/PixdeX/` row).

- [ ] **Step 1:** Write the docs. Run `node scripts/check-docs.mjs`. Expected: no error.
- [ ] **Step 2:** Run the test command and `graphify update .`. Expected: PASS.
- [ ] **Step 3:** Commit `docs(ios): GPS logger`.
- [ ] **Step 4:** Run `scripts/install-ios.sh`. The owner checks: voice start and stop with a locked screen, a
  10 minute walk, AirDrop of the GPX, import into Lightroom Classic, and battery use of one 3 hour session.
- [ ] **Step 5:** Push and open the pull request. State: Worker CPU and D1 rows added, zero. Do not merge.
