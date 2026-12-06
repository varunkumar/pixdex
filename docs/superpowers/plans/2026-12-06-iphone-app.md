# PixdeX iPhone App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the PixdeX iOS app: it indexes favourites on the phone, shows the site in a web view, and opens originals from Photos.

**Architecture:** A native SwiftUI app reuses the spike pipeline and sends photos to the existing `/ingest/*` routes with its own token. A `WKWebView` loads the site. A scheme handler serves originals from PhotoKit. Sign-in uses the system browser, then a Pages function hands the Access token to the app.

**Tech Stack:** Swift, SwiftUI, PhotoKit, Core ML, Foundation Models, WKWebView, ASWebAuthenticationSession, XcodeGen, XCTest; Hono Worker (vitest), Pages Functions, React (vitest).

**Spec:** `docs/superpowers/specs/2026-12-06-iphone-app-design.md`. Spike code to copy from: `spikes/iphone-test/app/Sources/`.

## Global Constraints

- App name `PixdeX`, bundle id `app.pixdex.ios`, folder `ios/PixdeX/`, iOS 27 target. The spike `PixdeXTest` stays unchanged.
- Hash is SHA-256 hex of the original file bytes (as `agent/src/hashing.ts`). Thumbnail: 400 px max side, JPEG quality 80, upright.
- Photo `source` is `iphone`. `path` is `ph://<localIdentifier>`. The photo `id` is a UUID that the app makes and keeps.
- `INGEST_TOKEN_PHONE` and `INGEST_TOKEN_PHONE_NEXT` are Worker secrets. They work only on the routes in Task 1. The app keeps the token in the Keychain with `AfterFirstUnlockThisDeviceOnly`. The app never logs it.
- The site user agent has the suffix `PixdeXApp/1`. Only then the page shows "Open original". Hide the control, never disable it.
- Write the code for the phone only. No Mac or desktop path for originals.
- No secret in a committed file. No device UDID, team ID or Apple ID in a committed file. Signing is in a gitignored `Signing.xcconfig`.
- Use STE for docs and comments. No em dashes. Worker imports zod only as `zod/mini`.
- Branch: `feature/iphone-app` from `main` (the spike branch is throwaway and stays local).

## Review Focus

- Sign-in returns a stale or expired Access token: the web view shows the Access login again and the app can start a new sign-in.
- The ingest token is wrong or rotated: a 401 stops the sync and asks for a new token. No retry loop.
- A photo is in iCloud only (not on the phone): the pipeline skips it with a logged reason and does not download in the background.
- The phone gets hot or the user leaves the app: the sync pauses and resumes from the last saved photo with no duplicate.
- A second sync run: `check-hashes` skips known photos and no thumbnail is sent twice.

---

### Task 1: Worker phone token

**Files:**
- Modify: `worker/src/auth.ts`, `worker/src/types.ts`, `worker/src/index.ts:65`
- Test: `worker/test/ingest-phone-token.test.ts`
- Modify: `docs/agents/indexing.md`, `docs/deployment.md`

**Interfaces:**
- Produces: `requireIngestToken` accepts `INGEST_TOKEN` on every `/ingest/*` route. It accepts `INGEST_TOKEN_PHONE` and `INGEST_TOKEN_PHONE_NEXT` only on `POST /ingest/check-hashes`, `POST /ingest/photo`, `PUT /ingest/thumbnail/:contentHash`, `POST /ingest/faces`, `POST /ingest/species`, `POST /ingest/places`, `POST /ingest/rating`. Both are optional `string | undefined` in `Env`.

- [ ] **Step 1: Write failing tests** in `worker/test/ingest-phone-token.test.ts` with `env.INGEST_TOKEN_PHONE = 'phone-a'` and `env.INGEST_TOKEN_PHONE_NEXT = 'phone-b'`:
  - `phone token works on check-hashes` (200)
  - `next phone token works on photo` (not 401)
  - `phone token gives 401 on /ingest/known-people and /ingest/faces/embeddings`
  - `empty phone secret never matches an empty bearer` (unset secret and header `Bearer ` give 401)
  - `agent token still works everywhere`
- [ ] **Step 2: Run** `cd worker && npx vitest run test/ingest-phone-token.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** in `worker/src/auth.ts`: an allow-list `PHONE_ROUTES` of `[method, pattern]` pairs and a constant-time string compare. Keep `INGEST_TOKEN` behaviour as it is.
- [ ] **Step 4: Run** `cd worker && npm test && npm run typecheck`. Expect PASS.
- [ ] **Step 5: Docs.** `docs/agents/indexing.md`: the phone token, its routes and the rotation steps (set `_NEXT`, paste in app, swap, remove). `docs/deployment.md`: the two secrets. Run `node scripts/check-docs.mjs`.
- [ ] **Step 6: Commit** `feat(worker): phone ingest token with a route allow-list`.

Cost: one string compare per ingest request. No query, no row read or write.

### Task 2: Pages sign-in hand-off (test it first)

**Files:**
- Create: `functions/app/auth.ts`, `functions/app/auth.test.ts`
- Modify: `docs/agents/access.md`

**Interfaces:**
- Produces: `GET /app/auth` (behind Access). It reads the `CF_Authorization` cookie and answers `302` to `pixdex://auth?token=<jwt>`. Without a verified Access email it answers 401 and no redirect.

- [ ] **Step 1: Write failing tests**: `redirects to pixdex://auth with the token`, `401 with no Access email`, `does not echo the token in the body or a log`, `the path /app/auth is not in the /api proxy allowlist`.
- [ ] **Step 2: Run** `npx vitest run functions/app/auth.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** `onRequestGet(context)` in `functions/app/auth.ts`. Reuse the Access check from `functions/_lib`. Set `Cache-Control: no-store`.
- [ ] **Step 4: Run** the root tests and `npm run lint`. Expect PASS.
- [ ] **Step 5: Live check** on a preview deploy with the real Google login in Safari: the redirect must reach `pixdex://auth`. If the cookie is not readable here, stop and write the one-time email code fallback as a new task. Record the result in `docs/agents/access.md`.
- [ ] **Step 6: Commit** `feat(pages): app sign-in hand-off`.

Security note: the token goes only to the app through `ASWebAuthenticationSession`, which delivers the callback to that session alone.

### Task 3: Frontend "Open original" in the app

**Files:**
- Modify: `src/services/originals.ts`
- Test: `src/services/originals.test.ts`
- Modify: `docs/agents/frontend.md`

**Interfaces:**
- Produces: `isPixdexApp(userAgent?: string): boolean` (true for `PixdeXApp/` in the user agent). `getOriginalUrl(photo)` returns `pixdex-original://<photo.id>` for `source === 'iphone'` only when `isPixdexApp()`. Otherwise it returns `null` for `iphone`.

- [ ] **Step 1: Write failing tests**: `iphone photo has no original in Chrome`, `iphone photo gives pixdex-original://<id> in the app`, `local and google_drive photos are unchanged in the app`, `isPixdexApp is false for an empty user agent`.
- [ ] **Step 2: Run** `npx vitest run src/services/originals.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** the two changes in `src/services/originals.ts`. Check the lightbox and the "Open original" button hide on `null` (no disabled control).
- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`. Expect PASS.
- [ ] **Step 5: Docs** in `docs/agents/frontend.md`. **Step 6: Commit** `feat(web): open iPhone originals inside the app`.

Cost: none on the Worker. No change to API calls.

### Task 4: iOS project, settings and Keychain

**Files:**
- Create: `ios/PixdeX/project.yml`, `ios/PixdeX/Sources/App/PixdeXApp.swift`, `Sources/Settings/Settings.swift`, `Sources/Settings/Keychain.swift`, `Tests/KeychainTests.swift`, `ios/PixdeX/.gitignore` (`Signing.xcconfig`, `build/`, `models/`)
- Modify: `docs/development.md`

**Interfaces:**
- Produces: `struct Settings { workerURL: URL; siteURL: URL; ownerEmail: String; filter: SourceFilter; speciesOn: Bool; chargingOnly: Bool }` in `UserDefaults`. `enum Keychain { static func set(_ token: String) throws; static func token() -> String?; static func clear() }`.

- [ ] **Step 1: Write failing XCTest**: `testTokenRoundTrip`, `testClearRemovesToken`, `testSettingsDefaults` (favourites filter, species off, charging only on).
- [ ] **Step 2: Run** `cd ios/PixdeX && xcodegen generate && xcodebuild test -scheme PixdeX -destination 'platform=iOS Simulator,name=iPhone 16 Pro Max'`. Expect FAIL.
- [ ] **Step 3: Implement** the project (copy the spike `project.yml`, change names and bundle id, add the unit test target and a URL type for scheme `pixdex`), `Settings` and `Keychain` (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, no iCloud sync).
- [ ] **Step 4: Run** the tests. Expect PASS. **Step 5: Commit** `feat(ios): PixdeX project, settings and Keychain`.

### Task 5: Ingest client

**Files:**
- Create: `ios/PixdeX/Sources/Ingest/IngestClient.swift`, `Tests/IngestClientTests.swift`

**Interfaces:**
- Consumes: `Keychain.token()`, `Settings.workerURL`.
- Produces: `actor IngestClient { init(base: URL, session: URLSession); func known(_ hashes: [String]) async throws -> Set<String>; func photo(_ p: PhotoPayload) async throws; func thumbnail(hash: String, jpeg: Data) async throws; func faces(photoId: String, _ f: [FacePayload]) async throws; func species(...); }` and `enum IngestError: Error { case unauthorized, server(Int), payloadTooLarge }`.

- [ ] **Step 1: Write failing tests** with a `URLProtocol` stub: `chunks check-hashes in 100s`, `sends Bearer token and never logs it`, `401 throws unauthorized and stops`, `thumbnail over 2 MB is refused before sending`, `faces are limited to 10 per photo`, `body matches the zod fields (golden JSON)`.
- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** Payload field names come from `ingestPhotoSchema` in `worker/src/db/photos.ts`. A golden JSON in `Tests/Fixtures/` checks them.
- [ ] **Step 4: Run** and expect PASS. **Step 5: Commit** `feat(ios): ingest client`.

### Task 6: Pipeline

**Files:**
- Create: `ios/PixdeX/Sources/Pipeline/` (copy `Faces.swift`, `Images.swift`, `Resample.swift`, `Species.swift` from the spike), `Hashing.swift`, `Thumbnail.swift`, `PhotoSource.swift`, `PhotoPipeline.swift`, `Sources/Describe/AppleDescribe.swift` (copy), `Sources/Describe/SpeciesGuard.swift`
- Test: `Tests/HashingTests.swift`, `Tests/SpeciesGuardTests.swift`, `Tests/PhotoPipelineTests.swift`

**Interfaces:**
- Produces: `func sha256Hex(of url: URL) throws -> String` (streams in 1 MB chunks); `func makeThumbnail(_ cg: CGImage) -> Data` (400 px, q80); `func guardSpecies(_ s: SpeciesResult, subjects: [String]) -> SpeciesResult?` (port of `agent/src/species/decide.ts`, `hasAnimalCue`); `struct PhotoPipeline { func process(_ asset: PHAsset) async -> PhotoOutcome }` with `enum PhotoOutcome { case sent, skippedKnown, skippedCloudOnly, failed(String) }`.

- [ ] **Step 1: Write failing tests**: `sha256 matches a fixed vector for a fixture file`, `the same bytes give the agent's hash (fixture made with agent/src/hashing.ts)`, `thumbnail is 400 px, JPEG, upright`, `guard drops a weak species when subjects name no animal` (cases from `compare/guard.ts`), `a step failure does not fail the photo`, `cloud-only asset gives skippedCloudOnly with no download`, `rendered fallback is used when decode fails`.
- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** `PhotoSource` wraps PhotoKit with `isNetworkAccessAllowed = false`. The pipeline keeps the spike order and the `rendered` fallback. Species runs only when `Settings.speciesOn`.
- [ ] **Step 4: Run** and expect PASS. **Step 5: Run the 100-photo check on the phone** (ask the user to start it): faces within the spike result and no new failure. **Step 6: Commit** `feat(ios): photo pipeline`.

### Task 7: Sync engine

**Files:**
- Create: `ios/PixdeX/Sources/Sync/SyncEngine.swift`, `ThermalPolicy.swift`, `SyncState.swift`, `Sources/Sync/SyncView.swift`, `Sources/Photos/PhotoFilter.swift`
- Test: `Tests/ThermalPolicyTests.swift`, `Tests/SyncEngineTests.swift`, `Tests/PhotoFilterTests.swift`

**Interfaces:**
- Produces: `enum SourceFilter { favourites, album(String), year(Int), all }` with `func fetch() -> PHFetchResult<PHAsset>`; `struct ThermalPolicy { func action(state: ProcessInfo.ThermalState, charging: Bool, chargingOnly: Bool) -> Action }` with `Action { run, pause, wait }`; `final class SyncEngine: ObservableObject { func start(); func stop(); @Published var progress: SyncProgress }`. `SyncState` saves `idToLocalIdentifier` and the last index in Application Support (JSON, atomic write).

- [ ] **Step 1: Write failing tests**: `serious thermal state pauses`, `nominal and fair run`, `not charging waits when chargingOnly`, `a 401 stops the engine and sets needsToken`, `resume skips photos already in SyncState`, `second run sends nothing when check-hashes knows all`, `state survives a kill (reload from disk)`.
- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** Batch of 25 photos, `UIApplication.isIdleTimerDisabled = true` while running, resume on `thermalStateDidChange`.
- [ ] **Step 4: Run** and expect PASS. **Step 5: Commit** `feat(ios): sync engine with thermal pause`.

### Task 8: Web view, sign-in and originals

**Files:**
- Create: `ios/PixdeX/Sources/Web/SiteView.swift`, `OriginalSchemeHandler.swift`, `AuthSession.swift`, `DeepLink.swift`
- Test: `Tests/DeepLinkTests.swift`, `Tests/OriginalSchemeHandlerTests.swift`

**Interfaces:**
- Consumes: `SyncState.idToLocalIdentifier`.
- Produces: `enum DeepLink { case photo(id: String), auth(token: String); static func parse(_ url: URL) -> DeepLink? }`; `final class OriginalSchemeHandler: NSObject, WKURLSchemeHandler` for `pixdex-original://<id>`; `func signIn() async throws` (opens `<siteURL>/app/auth` in `ASWebAuthenticationSession`, then sets the `CF_Authorization` cookie in `WKWebsiteDataStore.default()`).

- [ ] **Step 1: Write failing tests**: `parses pixdex://photo/<id>`, `parses pixdex://auth?token=`, `rejects an unknown host or empty id`, `scheme handler gives 404 for an unknown id`, `scheme handler gives 404 when the asset was removed`, `the handler answers only for ids in SyncState`, `the web view user agent ends with PixdeXApp/1`.
- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** `customUserAgent` suffix; the handler reads the full-size image with `PHImageManager` (`isNetworkAccessAllowed = true`, user opened it) and returns the bytes with the right MIME type. `pixdex://photo/<id>` opens the site on that photo.
- [ ] **Step 4: Run** and expect PASS. **Step 5: Run on the phone** (ask the user): sign in with Google, open an album, open an original, open a `pixdex://photo/<id>` link from Chrome. **Step 6: Commit** `feat(ios): site view, sign-in and originals`.

### Task 9: Icon, docs and pull request

**Files:**
- Create: `ios/PixdeX/Sources/Assets.xcassets` (from `public/pixdex-icon.svg`), `ios/PixdeX/README.md`
- Modify: `docs/architecture.md`, `docs/indexing.md`, `docs/sharing.md`, `docs/agents/indexing.md`, `AGENTS.md` (Layout table, one row), `README.md` only if the overview changes

- [ ] **Step 1:** Render the icon (1024 px) and the launch mark. **Step 2:** Update the guides. `docs/indexing.md`: how a person runs the app. `docs/sharing.md`: originals in the app only. Run `node scripts/check-docs.mjs`.
- [ ] **Step 3:** Run all suites: `npm test`, `cd worker && npm test && npm run typecheck`, `cd agent && npm test`, the iOS tests. Run `graphify update .`.
- [ ] **Step 4:** Push `feature/iphone-app` and open the pull request (the owner merges). Put the performance review in the description.

## Performance review (Worker CPU and D1)

- Per photo, 5 requests at most: check-hashes (batched, 100 per call), photo, thumbnail, faces, species (optional). 375 photos make about 1900 requests.
- Rows are as for an agent photo. No new query, table, index or migration.
- Worker CPU: one added string compare per request. Thumbnails stream to R2. No embedding loop.
- Not measured under phone load. Measure with `wrangler tail` and `wrangler d1 insights` during the first real sync.
