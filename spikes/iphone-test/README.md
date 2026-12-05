# iPhone on-device test (throwaway)

This code answers the questions in the
[design](../../docs/superpowers/specs/2026-12-05-iphone-test-design.md). It does not merge into `main`.
The app uploads nothing and holds no PixdeX token.

## Folders

| Path | Contents |
|---|---|
| `app/` | iPhone app. XcodeGen makes the Xcode project from `project.yml`. |
| `convert/` | Scripts that convert the species models to Core ML |
| `models/` | Converted models (not in git) |
| `data/` | Photos and reports (not in git) |

## Run the app

1. Run `cd spikes/iphone-test/app && xcodegen generate`.
2. Open `PixdeXTest.xcodeproj`.
3. Select the `PixdeXTest` target, then **Signing & Capabilities**, then your team.
4. Select your iPhone as the destination and click **Run**.

XcodeGen removes the team from the project. To keep it, write `DEVELOPMENT_TEAM = <your team ID>` in
`app/Local.xcconfig` (not in git).

With a free Apple ID, the app stops after 7 days. Install it again to continue.

## State

The app counts the photos that match a source (favourites, all photos or an album) and two optional filters.
It can create a `PixdeX` album. It does not run a model yet.

`app/make-assets.swift` draws the app icon from the PixdeX mark. The logo comes from `docs/`.
