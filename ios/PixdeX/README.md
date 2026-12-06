# PixdeX iPhone app

The app indexes photos on the phone (faces, species, description, rating) and sends the result to the Worker. It also
shows the PixdeX site and opens the original of a photo from Photos.

Design and rules: [agent note](../../docs/agents/iphone-app.md). How to run it: [indexing guide](../../docs/indexing.md#iphone-app).

## Build and test

You need Xcode and `xcodegen`.

```
cd ios/PixdeX
xcodegen generate
xcodebuild test -scheme PixdeX -destination 'platform=iOS Simulator,name=iPhone 18 Pro Max'
```

Do not commit the generated `.xcodeproj` or `Info.plist`.

## Sign for a real phone

1. Create `ios/PixdeX/Local.xcconfig` with the line `DEVELOPMENT_TEAM = <your team id>`.
2. Make sure `Signing.xcconfig` has the line `#include? "Local.xcconfig"`.
3. Run `xcodegen generate`, then open `PixdeX.xcodeproj` and run on the phone.

Neither `Signing.xcconfig` nor `Local.xcconfig` goes into git.

## Models

The Core ML models (about 1.4 GB) are in `ios/PixdeX/models/`. Git ignores them. A build without them works, but the
face and species steps do not run.
