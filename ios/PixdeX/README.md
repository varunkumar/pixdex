# PixdeX iPhone app

The app indexes photos on the phone (faces, species, description, rating) and sends the result to the Worker.
It also shows the PixdeX site and opens the original of a photo from Photos.

Rules and design: [agent note](../../docs/agents/iphone-app.md).

## Build and test

You need Xcode and `xcodegen`. From a fresh clone:

```
cd ios/PixdeX
cp Signing.example.xcconfig Signing.xcconfig
echo 'DEVELOPMENT_TEAM = YOUR_TEAM_ID' > Local.xcconfig
xcodegen generate
xcodebuild test -scheme PixdeX -destination 'platform=iOS Simulator,name=iPhone 18 Pro Max'
```

- Replace `YOUR_TEAM_ID` with your Apple team ID. Git ignores `Signing.xcconfig` and `Local.xcconfig`.
- To list the simulators, run `xcrun simctl list devices available`. Use any iPhone name in the destination.
- Do not commit the generated `.xcodeproj` or `Info.plist`.

## Install on a phone

From the root of the repo:

```
scripts/install-ios.sh
```

- It builds the checked-out code and installs it on the one paired iPhone. Use `--device <udid>` if you have more.
- It stops if PixdeX runs on the phone, because an install stops a sync. Use `--force` to install anyway.
- For a short command, add this line to your shell aliases:
  `alias pixdex-ios="$HOME/repos/pixdex/scripts/install-ios.sh"`

## Run the app

1. In Settings, enter the Worker URL, the site URL, your owner email and the phone ingest token.
   The app keeps the token in the iOS Keychain.
2. Choose the photos: Favourites (default), an Album, a Year or All photos.
3. Open Sync and select Start.

- The app runs only while the phone charges. Turn off "Only while charging" to run on battery.
- It pauses when the phone is hot, and continues when it cools.
- "Find species" is off by default.
- It skips a photo that is only in iCloud. It never downloads it.
- If the token ends, the app asks you to sign in again.

## Models

The Core ML models (about 1.4 GB) are in `ios/PixdeX/models/`. Git ignores them. A build without them works, but the
face and species steps do not run.
