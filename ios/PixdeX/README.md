# PixdeX iPhone app

The app indexes photos on the phone (faces, species, description, rating) and sends the result to the Worker.
It also shows the PixdeX site, opens the original of a photo from Photos, and records GPS tracks.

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

## Scheduled install and menu bar

`mac/scheduled-install.sh` renews the 7-day signing and installs. A `launchd` agent runs it. Do not use cron: cron
cannot write the signing certificate.

- It uses `install-ios.sh --close-if-idle`, which closes an idle PixdeX. It does not close PixdeX while PixdeX records
  GPS or syncs (exit code 3). The script then sends a notification to the phone and tries again each minute for an hour.
- It moves the old provisioning profile away first. Without this, the expiry date does not change.
- After a good install, it moves one Apple Reminders item, "PixdeX expires tomorrow". The iPhone gets it from iCloud.
- The log is `~/.local/state/pixdex-ios.log`.

Write `~/Library/LaunchAgents/app.pixdex.ios-install.plist` with `ProgramArguments` set to the full path of the script
and `StartCalendarInterval` set to your times. Load it with `launchctl bootstrap gui/$(id -u) <plist>`. Then use
"Install now" in the menu one time, and let it use Reminders.

`mac/pixdex.1m.sh` is a SwiftBar plugin. Link it: `ln -s "$PWD/mac/pixdex.1m.sh" ~/.config/swiftbar/`. The icon is
the PixdeX logo on a plate that follows the theme. Each corner mark shows one thing, and the marks show together:

| Mark | Meaning |
|---|---|
| Red up and green down arrows | An original is being sent |
| Red crossed-out cloud | The originals server or its tunnel is down |
| Violet magnifier | The indexer runs |
| Blue download arrow | An install runs |
| Amber hourglass | An install waits for PixdeX to be idle |
| Red triangle | The last install failed |

The originals server writes `~/.local/state/pixdex-originals.json`. Restart it after an update. Indexer progress
shows only for the batch indexer. Test the menu with `node --test mac/*.test.mjs`.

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

## GPS tracks

Record your path while you shoot, then export it as a GPX file for Lightroom.

1. Open the Tracks tab and tap "Allow location". Select "While Using", then "Always". Keep Precise Location on.
2. Say "Hey Siri, start GPS tracking using PixdeX", or tap Start.
3. After the shoot, say "Hey Siri, stop GPS tracking using PixdeX", or tap Stop.
4. To export, tap Export, select days or a time range, and share the file.

- Do not swipe PixdeX away during a session: the recording stops. Between sessions it is safe.
- A track stays on this iPhone until you delete it. It is not in the iCloud backup. Deleting the app deletes it.
- With free signing, the app stops opening after 7 days. Before a shoot, install again over the top.
- "Point distance" in Settings sets how far you move between two points: 5 (default), 10 or 25 m.

## Models

The Core ML models (about 1.4 GB) are in `ios/PixdeX/models/`. Git ignores them. A build without them works, but the
face and species steps do not run.
