#!/usr/bin/env bash
# Build the iPhone app from this checkout and install it on a connected iPhone.
# Usage: scripts/install-ios.sh [--force] [--device <udid>]
set -euo pipefail

force=0
device=""
while [ $# -gt 0 ]; do
  case "$1" in
    --force) force=1 ;;
    --device) device="${2:?--device needs a UDID}"; shift ;;
    -h|--help) sed -n '2,3s/^# //p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

fail() { echo "install-ios: $*" >&2; exit 1; }

repo="$(cd "$(dirname "$0")/.." && pwd)"
app_dir="$repo/ios/PixdeX"
build_dir="$HOME/Library/Developer/Xcode/DerivedData/PixdeX-install"

command -v xcodegen >/dev/null || fail "xcodegen is missing (brew install xcodegen)"
[ -f "$app_dir/Local.xcconfig" ] || fail "ios/PixdeX/Local.xcconfig is missing. See ios/PixdeX/README.md"
[ -d "$app_dir/models" ] || echo "Warning: ios/PixdeX/models is missing. Faces and species will not run."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

if [ -z "$device" ]; then
  xcrun devicectl list devices --json-output "$tmp/devices.json" >/dev/null
  device="$(node -e '
    const list = require(process.argv[1]).result.devices.filter((d) =>
      d.hardwareProperties.deviceType === "iPhone" &&
      d.hardwareProperties.reality === "physical" &&
      d.connectionProperties.pairingState === "paired");
    if (list.length === 1) console.log(list[0].hardwareProperties.udid);
  ' "$tmp/devices.json")"
  [ -n "$device" ] || fail "need exactly one paired iPhone, or use --device <udid>"
fi

# An install stops the app, and with it a sync in progress.
if [ "$force" -eq 0 ]; then
  xcrun devicectl device info processes --device "$device" >"$tmp/processes" ||
    fail "cannot reach the iPhone. Unlock it, then try again"
  if grep -q '/PixdeX\.app/' "$tmp/processes"; then
    fail "PixdeX is running on the iPhone. Make sure that no sync runs, close the app, or use --force"
  fi
fi

echo "Source: $(git -C "$repo" log -1 --format='%h %s') ($(git -C "$repo" branch --show-current))"

cd "$app_dir"
xcodegen generate --quiet
xcodebuild -project PixdeX.xcodeproj -scheme PixdeX -configuration Release \
  -destination "id=$device" -derivedDataPath "$build_dir" \
  -allowProvisioningUpdates -quiet build

app="$build_dir/Build/Products/Release-iphoneos/PixdeX.app"
xcrun devicectl device install app --device "$device" "$app"
echo "Installed PixdeX $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Info.plist")"
