# iPhone app

Design: [iPhone app design](../superpowers/specs/2026-12-06-iphone-app-design.md).

Also: [GPS logger](gps-logger.md).

Code: `ios/PixdeX/`. Build and test: [development guide](../development.md#iphone-app).

## Sign-in hand-off

`GET /app/auth` (`functions/app/auth.ts`) signs in the iPhone app (`ASWebAuthenticationSession`).

- The route is behind Access. The token comes from `Cf-Access-Jwt-Assertion` or the `CF_Authorization` cookie.
- The query must have `state` (`^[A-Za-z0-9_-]{16,64}$`). Without it the answer is 400 and has no token and no redirect.
- No verified email gives 401 `text/plain`. Else `302` to `pixdex://auth?token=<jwt>&state=<state>`, `no-store`. The
  token is never in the body or a log.
- `/api/app/auth` is not in the proxy allowlist (tested). `/ingest/*` stays out of it too.
- Accepted risk: `state` stops a web page from fetching the token and stops a replayed or foreign callback. It does
  not stop another app that claims `pixdex://` or opens its own `ASWebAuthenticationSession`. Accepted for v1 (one
  user, one phone). The fix is an https callback with an associated domain (needs a paid developer account).

## Ingest client

`ios/PixdeX/Sources/Ingest/IngestClient.swift` calls only the routes that the phone token may use. The route list
and the `iphone` limit are in [indexing](indexing.md#photos-from-the-iphone-app).

- The token comes from `Keychain.token()` on each call. No token gives `IngestError.unauthorized`, no request.
- 401 gives `unauthorized` (no retry), 413 `payloadTooLarge`, other errors `server(n)`.
- Limits (same as the Worker): 100 hashes per check, 100 photos per species or places request, 10 faces per photo
  (the first 10 given), thumbnail at most 2 MiB (refused before any request).
- `faces` takes `contentHash`, not a photo id (the Worker key).
- Fixtures: `ios/PixdeX/Tests/Fixtures/*.json`. Swift tests and `worker/test/ios-fixtures.test.ts` both use them.
  Change both sides together.

## Photo pipeline

`PhotoPipeline.process` (`ios/PixdeX/Sources/Pipeline/`) handles one asset and sends the result itself.

Order:

1. Write the original to a temporary file with `isNetworkAccessAllowed = false`. An iCloud-only asset gives
   `skippedCloudOnly` and starts no download.
2. Hash the file (SHA-256, 1 MB chunks, same as `agent/src/hashing.ts`). Call `check-hashes` with `facesModel`.
   A known hash gives `skippedKnown` with no decode and no model. If its faces are pending, only step 3 and the
   faces run and are sent (`sent`).
3. Decode. If Image I/O fails (large TIFF), use the `rendered` picture from Photos (1600 px JPEG). The hash stays
   the hash of the original.
4. Make the thumbnail (400 px, JPEG q80, upright, same as `agent/src/thumbnail.ts`). Run faces, then species (only
   when `Settings.speciesOn`), then the Apple description and rating. `Palette.swift` gets the dominant colors from
   the thumbnail JPEG ([colors](colors.md)).
5. Send: thumbnail, photo, faces. Species, score, short caption and palette go inside the photo request. The
   thumbnail goes first so that a photo row never exists without a thumbnail.

Rules:

- Faces, species (when on) and description must be available. `PhotoPipeline.availability()` lists the problems
  (empty when ready). The sync engine checks it once at the start.
- The first call loads the models (species only when on) and caches the answer in `LoadGate` (an actor). A load
  error gives a reason such as "faces model failed to load: ...".
- `process` checks it first: a missing model or description gives `failed` before any send, and a later sync tries
  again. Only faces have a repair: species and description are never fixed.
- A failed read, hash, decode, thumbnail, photo send, face scan or faces send gives `failed`. A 401 gives
  `unauthorized`, at any step. A photo is done only after its faces are stored, so a later run sends them.
- The photo id is a UUID from SHA-256 of `ph://<localIdentifier>` (version 5 bits), so it is the same on each run.
  The agent uses a random UUID.
- Without a description, the species guard uses no subjects: a whole-frame answer needs a score of 0.9 or more.
- The album is "iPhone YYYY" from the local photo date (`albumName(for:)`).
- Face crops: `makeFaceCrop` cuts each face from the original (up to 4096 px) like the agent (1.6 padding, 192 px).
  A failed crop is logged and does not fail the photo. Without a crop the site uses the 400 px thumbnail.
- Models: put these in `ios/PixdeX/models/` (git ignored, about 1.4 GB): the four `.mlpackage` files and
  `species/IN.json`, `IN.bin`, `IN-KA.json`, `IN-KA.bin`. The build copies the folder into the app when it exists.
  Without it each model step fails.

## Sync

`SyncEngine` (`ios/PixdeX/Sources/Sync/`) walks the photos of `Settings.filter` and calls `PhotoPipeline.process` for
each. It runs in the foreground only.

- At the start it calls `availability()` once. Problems stop the run and show in `blocked`.
- Photos run one at a time, in batches of 25, newest first. The engine checks the thermal policy before each photo.
- `ThermalPolicy`: serious or critical heat pauses. Not charging waits when `chargingOnly` is on. Otherwise it runs.
  A paused or waiting engine sleeps until a thermal or battery notification. It uses no timer.
- A 401 stops the run and sets `needsToken`. Other failures are counted, shown (last 20, no paths) and not retried
  in the same run. A cloud-only photo is counted and is not marked done.
- Stop ends the run after the photo in flight. A started photo is never cancelled.
- The idle timer is off while the engine runs. iOS suspends the app in the background, so the engine stops after the
  current photo and saves. Each photo runs inside `beginBackgroundTask`. If that time ends first, the photo counts as
  failed and is not marked done. The user taps Start again.
- The listing and the state file write run off the main thread. The file is written only when it changed.
- `SourceFilter`: `favourites`, `album(localIdentifier)`, `year(Int)`, `all`. Images only, no hidden assets.
- "Only new and changed photos" (`Settings.onlyChanged`) lists photos with `modificationDate` on or after
  `lastSyncDate` minus 1 day. A new photo, an edit and a new favourite all change that date. The first run is full.
- A run with no failure and no cloud-only photo sets `lastSyncDate` to its start time. Else the date stays.
- "Forget sync progress" clears `doneIdentifiers`, `lastIndex` and `lastSyncDate`. It keeps the id map.

`SyncState` is one JSON file, `Application Support/PixdeX/sync-state.json`. It is excluded from iCloud backup. It is
written atomically after each batch, and on stop. It holds:

- `idToLocalIdentifier`: photo id to Photos local identifier. The engine writes it for `sent` and for `skippedKnown`
  with an id.
- `doneIdentifiers`: local identifiers that ended `sent` or `skippedKnown`. A resume skips them with no request.
- `lastIndex`: index of the last handled photo.
- `lastSyncDate`: start of the last complete run.

The originals code reads `SyncState.idToLocalIdentifier`. The map is private: keep it out of UserDefaults and logs.

Cost: 4 requests plus 1 for each face (crop) for a new photo, 1 for a known photo. About 6 s per photo (species off).
The phone reached serious heat after 4 to 11 photos.

## Web view and originals

Code: `ios/PixdeX/Sources/Web/` and `Sources/App/`. Four tabs: Site (web view), Sync, Tracks and Settings.

- Sign-in: `AuthSession.signIn()` makes a state (32 random bytes, base64url). It opens `<siteURL>/app/auth?state=` in
  `ASWebAuthenticationSession` (not ephemeral). The callback must echo the state, else `badCallback`. The token becomes
  the cookie `CF_Authorization`: path `/`, secure, HTTP only, expiry from `exp`. A token that does not decode or is
  expired is refused. No `exp` gives 24 hours. The token has no other home and no log.
- A `pixdex://auth` link from outside is ignored (`AppModel.open`): any app or page can open one. Only `signIn()`
  sets the cookie. A user cancel gives `.cancelled` and no banner.
- Session end: a main-frame move to another host with no tap, while a cookie exists, means Access ended the session.
  The app cancels it, removes the session and shows Sign in. The site host and its `www.` twin are one site.
  A tap on an external link opens Safari.
- Sign out removes the cookies and web data of the site host and its parent domain. The Safari Access session stays.
- The Sign in button shows only with no cookie and a site URL.
- Deep links: `DeepLink.parse` accepts `pixdex://photo/<id>` (opens `/photos/<id>`) and the sign-in callback. An id
  has 1 to 64 lowercase hex characters or dashes. A token has at most 8 KB. `DeepLink` hides the token in `dump`.
- An original opens in a full-screen viewer (`OriginalViewer`) with a Close button, never in the page itself.
- User agent: the web view adds `PixdeXApp/1` (`applicationNameForUserAgent`). The page shows "Open original" for it.
- Navigation: the main frame loads only the site host (https) and `pixdex-original`. A subframe loads only the
  site host or `about:blank`. `data:`, `blob:`, `file:` and `javascript:` loads are cancelled. A `target=_blank`
  link loads in the same web view, because a web view drops a custom scheme there. `window.open` needs a tap.
- Scheme `pixdex-original://<id>` (`OriginalSchemeHandler`): the id must be a key of `SyncState.idToLocalIdentifier`.
  An unknown id, an invalid id or a removed asset gives 404 and an empty body. An id that is not in the map never
  reaches PhotoKit. A read error gives 500. Never log an id or a local identifier.
- A 200 has `Content-Type`, `Content-Length` and `Cache-Control: private, no-store`. It has no CORS header, so
  `<img src>` works and `fetch` does not.
- A stop cancels the PhotoKit request. A stopped task gets no more calls.
- JPEG, PNG, HEIC, HEIF, GIF and WebP go as they are. Others become a full-size JPEG (q 0.92).
- One original runs at a time. A second request waits. A read ends after 60 seconds with 504 and an empty body,
  even if PhotoKit never calls back. The next one then starts. One original (up to about 60 MB) is in memory at a time.
