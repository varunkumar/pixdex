# iPhone on-device test (throwaway)

This code answers the questions in the
[design](../../docs/superpowers/specs/2026-12-05-iphone-test-design.md). It is a record of the test.
Nobody maintains it. The real app is in `ios/PixdeX/`, with its own design and plan in `docs/superpowers/`.
The app uploads nothing and holds no PixdeX token.

## Folders

| Path | Contents |
|---|---|
| `app/` | iPhone app. XcodeGen makes the Xcode project from `project.yml`. |
| `convert/` | Scripts that convert the face and species models to Core ML |
| `compare/` | Mac checks of the app code against the Mac pipeline |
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
It can create a `PixdeX` album. Then it finds faces and species in up to 100 of those photos.

## Face and species test

1. Run `python3 convert/faces.py models` (needs coremltools, torch, onnx, onnx2torch, onnxruntime).
2. Run `convert/bioclip.py` and `convert/owlv2.py` (fp16). Each file shows its usage.
3. Run `python3 convert/regions.py <agent>/.index-state/species-regions data/regions IN IN-KA`.
4. Check on the Mac with `compare/faces.py` and `compare/species.py`. Each file shows its usage.
5. Install the app. Copy the four models to `Documents/models/` and `data/regions` to `Documents/species`:

   ```
   xcrun devicectl device copy to --device <id> --domain-type appDataContainer \
     --domain-identifier app.pixdex.iphonetest --source models/FaceDetector.mlpackage \
     --destination Documents/models/FaceDetector.mlpackage
   ```

6. In the app, tap **Count photos**, then **Index**.
7. Copy `report.json`, `compare/` and `compare-species/` from `Documents` to `data/phone/`.
8. Run `compare/phone.py data/phone` and `compare/species.py --report`.

`app/make-assets.swift` draws the app icon from the PixdeX mark. The logo comes from `docs/`.
