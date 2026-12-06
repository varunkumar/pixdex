# PixdeX iPhone app: design

Stage 3 of the iPhone work. Stage 1 (spike result) is in `2026-12-06-iphone-test-result.md`. Stage 2 (the `iphone`
source in `POST /ingest/photo`) is done.

## Intent

The owner shoots most photos on an iPhone. The app indexes selected photos on the phone and shows the PixdeX site.
Only thumbnails and metadata go to Cloudflare. Originals stay in the Photos library and open from the app.

## Goals

- Index the owner's favourites on the phone: description, rating, faces and (optional) species.
- Send the same fields as the Mac agent, through the same `/ingest/*` routes.
- Show the PixdeX site in the app, and show originals from the Photos library inside it.
- Open a photo from the web with a `pixdex://` link.

## Non-goals

- Originals on a desktop, a tunnel or a relay to the phone.
- Indexing in the background. iOS does not allow long jobs there.
- Android, the App Store, other users on the phone.
- Changing the Mac agent.

## Design

Parts:

| Part | What it does |
|---|---|
| Sync screen | Source and filters, species switch, start and stop, progress, log of errors |
| Pipeline | Per photo: hash, check-hashes, decode, thumbnail, faces, species, description, send |
| Site screen | `WKWebView` of the PixdeX site, with a scheme handler for originals |
| Settings | Site URL, ingest URL, owner email. `INGEST_TOKEN` is in the Keychain |
| Link handler | Opens `pixdex://photo/<contentHash>` and shows that photo from PhotoKit |

Rules:

- Models and steps come from the spike: Core ML face and species models, Apple Foundation Models for description.
- The hash and the thumbnail (400 px, JPEG 80) match the agent, so one photo has one `content_hash`.
- Run in batches in the foreground. Stop at thermal state "serious" until it cools. Default: charging only.
- A failed step never fails the photo (the same rule as the agent). The error goes to the log.
- The page knows it is in the app from a user-agent suffix. Only then it shows "Open original".
- The page asks for `pixdex-original://<contentHash>`. The app maps the hash to a `PHAsset`, and returns the bytes.
- `path` of an `iphone` photo is `ph://<localIdentifier>` and only the owner sees it.
- The app name is `PixdeX` (bundle id `app.pixdex.ios`). The spike stays `PixdeXTest` and is not renamed.

Sign-in (Google through Cloudflare Access):

- Google blocks sign-in inside an embedded web view (`disallowed_useragent`). So the web view must not show the Google page.
- The app signs in with `ASWebAuthenticationSession`, which uses the system browser. A Pages function returns the
  Access session token to the app with a redirect to `pixdex://auth`. The app sets it as the Access cookie of the web view.
- The user email stays the verified Access email, so album scoping does not change. A service token would give no email.
- Not tested yet. It is the first step of the plan. If it fails, the fallback is a one-time email code for the web view.

Ingest token:

- The phone uses the public Worker URL, as the agent does. The Worker answers 401 without a token (checked 2026-12-06).
- The phone gets its own secret, `INGEST_TOKEN_PHONE`. It is valid only on the routes the app needs. A lost phone can
  be cut off alone, and the agent keeps its token.
- Storage: iOS Keychain, `AfterFirstUnlockThisDeviceOnly`. It is not in iCloud, a backup or a URL. The user pastes it once.
- Rotation: the Worker accepts `INGEST_TOKEN_PHONE` and `INGEST_TOKEN_PHONE_NEXT` together. The user sets the new
  value on the Worker, pastes it in the app (Settings, Replace token), and then removes the old one.
- A 401 stops the sync and asks for a new token. The app never logs the token.

## Approaches

1. Native indexer and web view in one app (chosen). One install, originals open in place.
2. Indexer only, and Chrome or Safari for browsing. No originals from the web without a deep link, no shared cookies.
3. Cross-platform framework. No PhotoKit or Core ML without native code, so it adds work and no value.

## Cost review

- Worker and D1: each photo makes about 5 requests (check-hashes, photo, thumbnail, faces, optional species).
  375 favourites make about 1900 requests. Rows are as for an agent photo. Not measured under phone load.
- Phone: species off, peak memory 284 MB and about 6 s per photo. Species on, 2.6 GB and about 13 s per photo.
  The phone gets hot after a few minutes, so batches and a thermal pause are required.

## Open points

- Free signing lasts 7 days. A paid account removes that.
- Where the project lives: `ios/PixdeX/`, a new folder in this repository (my proposal).
