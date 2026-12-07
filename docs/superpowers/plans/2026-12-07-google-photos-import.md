# Google Photos Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `index-google-photos` indexes the photos that the owner selects in the Google Photos Picker, and the photo page links to Google Photos.

**Architecture:** A new agent command gets a Picker session, then downloads, indexes and deletes one photo at a time with the existing `processFile`. The Worker accepts one more source value. The web builds the link from the stored Picker id.

**Tech Stack:** Node and TypeScript agent (global `fetch`, `googleapis` OAuth), Hono Worker with `zod/mini`, React with Mantine, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-google-photos-import-design.md`

## Global Constraints

- `source` is `google_photos`. `path` is `gphotos://<picker id>`. The link is `https://photos.google.com/lr/photo/<picker id>`.
- `album` is `Google Photos <year>` of the capture date. Without a date, use the current year. `date_time` stays empty then.
- Scope: `https://www.googleapis.com/auth/photospicker.mediaitems.readonly`. Token file: `agent/.google-photos-token.json`.
- At most 500 photos for each session. Skip videos.
- Do not change the Drive login or the Drive indexer behavior. No database migration. No new dependency.
- Duplicates: SHA-256 only (the run, then `check-hashes`).
- No downloaded photo stays on the Mac.
- Use ASD-STE100 and no em dashes in docs, comments and commit messages.
- Cost (state it in the PR): Worker CPU: one enum value. D1: 1 `check-hashes` request for each pick (1 row read at most), then the usual ingest writes.

## Review Focus

- A run longer than 60 minutes: list the session again, and use the new `baseUrl` (Task 4).
- Ctrl-C during a photo: the staged file is removed (Task 5).
- A download that gives an HTTP error: count it as failed, index nothing, leave no file, continue (Task 4).
- A photo without an EXIF date: current year album, no `dateTime` (Task 4).
- The owner closes the Picker without a selection: a clear message at timeout, and the session is deleted (Tasks 3 and 4).

## Setup

- Work in `.claude/worktrees/google-photos-import` (branch `feature/google-photos-import`).
- Run `npm ci` in the root, `worker/` and `agent/`.
- Do not touch the main checkout: an indexer and the originals server can run from it.

---

### Task 1: Worker accepts the source

**Files:**
- Modify: `worker/src/db/photos.ts:38`
- Test: `worker/test/ingest-photo.test.ts`

**Interfaces:** Produces `POST /ingest/photo` with `source: 'google_photos'`.

- [ ] **Step 1: Write the failing test**

```ts
it('stores a google_photos photo with its gphotos path', async () => {
  const response = await SELF.fetch('https://example.com/ingest/photo', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, source: 'google_photos', path: 'gphotos://abc', album: 'Google Photos 2026' }),
  });
  expect(response.status).toBe(200);
  const row = await env.DB.prepare('SELECT source, path FROM photos').first();
  expect(row).toEqual({ source: 'google_photos', path: 'gphotos://abc' });
});
```

Use the success status of the other insert tests in this file if it is not 200.

- [ ] **Step 2:** Run `cd worker && npx vitest run test/ingest-photo.test.ts`. Expected: FAIL with status 400.
- [ ] **Step 3:** Add `'google_photos'` to the `source` enum.
- [ ] **Step 4:** Run `cd worker && npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(worker): accept the google_photos source`.

### Task 2: Link on the photo page

**Files:**
- Modify: `src/services/originals.ts`, `src/components/PhotoActions.tsx`, `docs/browsing.md`
- Test: `src/services/__tests__/originals.test.ts` (find it with `find src -name originals.test.ts`), `src/components/__tests__/PhotoDetail.test.tsx`

**Interfaces:** Produces `getGooglePhotosUrl(photo: SerializedPhoto): string | null`.

- [ ] **Step 1: Write the failing tests**

```ts
const picked = { ...basePhoto, source: 'google_photos', path: 'gphotos://abc' };
expect(getGooglePhotosUrl(picked)).toBe('https://photos.google.com/lr/photo/abc');
expect(getOriginalUrl(picked)).toBeNull();
expect(getGooglePhotosUrl({ ...picked, path: null })).toBeNull(); // a viewer gets no path
expect(getGooglePhotosUrl({ ...picked, source: 'local' })).toBeNull();
```

In `PhotoDetail.test.tsx`: add `getGooglePhotosUrl: vi.fn()` to the `originals` mock. Copy the test "shows an extra Open in Google Drive link". Assert a link with the name `Open in Google Photos` and the mocked `href`.

- [ ] **Step 2:** Run `npx vitest run originals PhotoDetail`. Expected: FAIL.
- [ ] **Step 3:** Write `getGooglePhotosUrl`. Add a button to `PhotoActions` after the Drive button: icon `TbPhoto`, label `Photos`, tooltip and `aria-label` `Open in Google Photos`. Include it in the "nothing to show" check.
- [ ] **Step 4:** Add one sentence to the links text in `docs/browsing.md`: editors can open an imported photo in Google Photos.
- [ ] **Step 5:** Run `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(web): link an imported photo to Google Photos`.

### Task 3: Photos login and Picker client

**Files:**
- Modify: `agent/src/google/auth.ts`
- Create: `agent/src/google/picker.ts`
- Test: `agent/test/google-auth.test.ts`, `agent/test/google-picker.test.ts`

**Interfaces:**

```ts
// auth.ts
export interface AuthProfile { tokenPath: string; scopes: string[] }
export const DRIVE_PROFILE: AuthProfile; // today's values
export const PHOTOS_PROFILE: AuthProfile; // agent/.google-photos-token.json, picker scope
export function getAuthorizedClient(config, deps?, profile: AuthProfile = DRIVE_PROFILE);
export function clearStoredToken(tokenPath: string = TOKEN_PATH): Promise<void>;

// picker.ts
export interface PickedItem { id: string; type: string; filename: string; baseUrl: string }
export interface PickerClient {
  createSession(): Promise<{ id: string; pickerUri: string; pollMs: number; timeoutMs: number }>;
  isSelectionDone(sessionId: string): Promise<boolean>;
  listItems(sessionId: string): Promise<PickedItem[]>; // all pages
  download(baseUrl: string, destination: string, maxBytes: number): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
}
export function createPickerClient(accessToken: () => Promise<string>, fetchImpl?: typeof fetch): PickerClient;
export function waitForSelection(client: PickerClient, session, sleep?, now?): Promise<boolean>; // false on timeout
```

API base: `https://photospicker.googleapis.com/v1`. `spikes/photos-picker/pick.mjs` shows the calls and the response shapes.

- `createSession`: `POST /sessions` with `{ pickingConfig: { maxItemCount: '500' } }`. `pollMs` and `timeoutMs` come from `pollingConfig` (`"5s"` strings).
- `isSelectionDone`: `GET /sessions/{id}`, field `mediaItemsSet`.
- `listItems`: `GET /mediaItems?sessionId=&pageSize=100&pageToken=`. Map `mediaFile.filename` and `mediaFile.baseUrl`.
- `download`: `GET {baseUrl}=d` with the bearer token. Stream to `destination`.
- Each non-2xx response throws an `Error` with the call name and the status.

- [ ] **Step 1: Write the failing tests** with a fake `fetchImpl`:
  - `getAuthorizedClient(config, deps, PHOTOS_PROFILE)` calls `generateAuthUrl` with `scope: PHOTOS_PROFILE.scopes`.
  - `PHOTOS_PROFILE.tokenPath` ends with `.google-photos-token.json` and differs from `TOKEN_PATH`.
  - `listItems` returns the items of two pages, and the second request has the `pageToken`.
  - `download` throws for status 403 and creates no file.
  - `download` throws for a body over `maxBytes`.
  - `waitForSelection` gives `false` when `now` passes `timeoutMs`.
- [ ] **Step 2:** Run `cd agent && npx vitest run google-auth google-picker`. Expected: FAIL.
- [ ] **Step 3:** Implement. The default token readers and writers take the path from the profile.
- [ ] **Step 4:** Run `cd agent && npm test && npm run typecheck`. Expected: PASS, with the old auth tests unchanged.
- [ ] **Step 5:** Run `git check-ignore agent/.google-photos-token.json`. Expected: the path is printed.
- [ ] **Step 6:** Commit: `feat(agent): Google Photos login and Picker client`.

### Task 4: Import loop

**Files:**
- Create: `agent/src/google/importGooglePhotos.ts`
- Modify: `agent/src/processFile.ts:21` (add `'google_photos'` to the `source` union)
- Test: `agent/test/importGooglePhotos.test.ts`

**Interfaces:**
- Consumes: `PickerClient`, `PickedItem`, `waitForSelection` (Task 3); `processFile`, `sha256ContentHash`, `extractExifData`, `STAGING_PREFIX`.
- Produces:

```ts
export function googlePhotosAlbum(dateTime: string | undefined, now: Date): string;
export interface ImportResult { total: number; indexed: number; skipped: number; failed: number }
export function importGooglePhotos(sessionId: string, deps: ImportDeps): Promise<ImportResult>;
// ImportDeps: ProcessFileDeps & { picker, stagingDir, maxBytes, onProgress, onStaged?(path: string | undefined),
//   now?: () => number, process?: typeof processFile, readExif?: typeof extractExifData }
```

Rules for each item, one at a time:

1. `type !== 'PHOTO'`: count as skipped, no download.
2. If the last `listItems` is 45 minutes old or more, list again and take the `baseUrl` by item `id`.
3. Stage as `<stagingDir>/<STAGING_PREFIX>gphotos-<uuid>.jpg`. Never put `filename` in the path. Call `onStaged`.
4. Hash. Skip a hash that this run has seen, or that `checkHashes` knows.
5. Call `process` with `source: 'google_photos'`, `sourcePath: 'gphotos://' + id`, `filename`, `album`.
6. Remove the file in `finally`, then call `onStaged(undefined)`.

An error counts as failed, logs the file name and the cause, and the loop continues.

- [ ] **Step 1: Write the failing tests** with a fake picker and `process`:

```ts
expect(googlePhotosAlbum('2019-03-02T10:00:00', new Date('2026-12-07'))).toBe('Google Photos 2019');
expect(googlePhotosAlbum(undefined, new Date('2026-12-07'))).toBe('Google Photos 2026');
```

  - `indexes a photo and removes the staged file`: assert the `process` input (all fields in rule 5, a `.jpg` `localPath` for the name `IMG_1.HEIC`) and an empty staging folder.
  - `skips a video without a download`.
  - `skips a known hash`, and `skips the same bytes twice in one run`: `process` runs 0 and 1 times.
  - `counts a failed download and continues`: 2 items, the first throws. Result `{ total: 2, indexed: 1, skipped: 0, failed: 1 }`, empty staging folder.
  - `removes the file when process throws`.
  - `lists the session again after 45 minutes`: `now` moves 46 minutes after item 1. Item 2 downloads from the new `baseUrl`.

- [ ] **Step 2:** Run `cd agent && npx vitest run importGooglePhotos`. Expected: FAIL.
- [ ] **Step 3:** Implement. Use `ProcessFileDeps` field names so the deps pass straight to `processFile`.
- [ ] **Step 4:** Run `cd agent && npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(agent): import picked Google Photos`.

### Task 5: Command and docs

**Files:**
- Create: `agent/src/googlePhotosCli.ts`
- Modify: `agent/src/cli.ts` (branch next to `index-drive`, and the usage text), `docs/indexing.md`, `docs/agents/indexing.md`
- Test: `agent/test/googlePhotosCli.test.ts`

**Interfaces:**
- Consumes: Task 3 and Task 4.
- Produces: `runIndexGooglePhotos(config: AgentConfig, deps?): Promise<number>` (exit code).

Order: `sweepStaleStaging(defaultStagingDir())`, sign in with `PHOTOS_PROFILE`, create the session, print and open `pickerUri + '/autoclose'`, `waitForSelection`, `importGooglePhotos`, print the totals. Delete the session in `finally`. Build the sidecar, species, gallery and gazetteer deps as `driveCli.ts` does.

- Timeout: print `No photos were selected in time.` and give exit code 1.
- `failed > 0`: exit code 1.
- `isInvalidGrant`: clear only the photos token, say so, exit code 1.
- `SIGINT`: remove the staged file with `rmSync` (the path from `onStaged`), then exit with 130. Remove the handler at the end.

- [ ] **Step 1: Write the failing tests:**
  - `exits 1 and deletes the session when nothing is selected`.
  - `exits 0 after a clean import and deletes the session`.
  - `clears only the photos token on invalid_grant`: `clearStoredToken` gets `PHOTOS_PROFILE.tokenPath`.
  - `removes the staged file on SIGINT`: inject `exit`, create a file, report it with `onStaged`, emit `SIGINT`.
- [ ] **Step 2:** Run `cd agent && npx vitest run googlePhotosCli`. Expected: FAIL.
- [ ] **Step 3:** Implement the command and add it to `cli.ts`.
- [ ] **Step 4:** Update the docs.
  - `docs/indexing.md`: the command line in "Commands", and a short "Google Photos" section: enable the Picker API, add the scope, select, albums, no places, link only, videos skipped, a photo from another source appears twice.
  - `docs/agents/indexing.md`: the new files in "Parts", and the rules of Task 4 with their reasons, the stored values, and the cost line.
- [ ] **Step 5:** Run `cd agent && npm test && npm run typecheck && node ../scripts/check-docs.mjs`. Expected: PASS.
- [ ] **Step 6:** Run `graphify update .`
- [ ] **Step 7:** Commit: `feat(agent): index-google-photos command`.

### Finish

- [ ] Push the branch and open a pull request (AGENTS.md). Do not merge.
- [ ] After the owner merges and the Worker is deployed, the owner runs `npm run dev -- index-google-photos` in `agent/` with 3 photos first.
- [ ] Check: the album, the date, the camera fields, the Google Photos link, and an empty staging folder.
- [ ] Not tested before the first long run: new `baseUrl` values after 60 minutes.
