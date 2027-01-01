#!/usr/bin/env bash
# Build the iPhone app from this checkout and install it on a connected iPhone.
# Usage: scripts/install-ios.sh [--force | --close-if-idle] [--device <udid>]
# --close-if-idle closes a running app, but exits 3 if a GPS recording or a sync is active.
set -euo pipefail

force=0
idle=0
device=""
while [ $# -gt 0 ]; do
  case "$1" in
    --force) force=1 ;;
    --close-if-idle) idle=1 ;;
    --device) device="${2:?--device needs a UDID}"; shift ;;
    -h|--help) sed -n '2,4s/^# //p' "$0"; exit 0 ;;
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

app_running() {
  xcrun devicectl device info processes --device "$device" >"$tmp/processes" ||
    fail "cannot reach the iPhone. Unlock it, then try again"
  grep -q '/PixdeX\.app/' "$tmp/processes"
}

# The app keeps these files only while it records GPS or syncs.
refuse_if_busy() {
  app_running || return 0
  xcrun devicectl device info files --device "$device" --domain-type appDataContainer \
    --domain-identifier app.pixdex.ios >"$tmp/files" || fail "cannot read the app files on the iPhone"
  local what=""
  grep -q 'PixdeX/tracks/open' "$tmp/files" && what="records GPS"
  grep -q 'PixdeX/sync-active' "$tmp/files" && what="syncs photos"
  [ -z "$what" ] || { echo "install-ios: PixdeX $what. Not installed." >&2; exit 3; }
}

# An install stops the app, and with it a sync or a recording in progress.
if [ "$idle" -eq 1 ]; then
  refuse_if_busy
elif [ "$force" -eq 0 ] && app_running; then
  fail "PixdeX is running on the iPhone. Make sure that no sync runs, close the app, or use --force"
fi

echo "Source: $(git -C "$repo" log -1 --format='%h %s') ($(git -C "$repo" branch --show-current))"

cd "$app_dir"
xcodegen generate --quiet
xcodebuild -project PixdeX.xcodeproj -scheme PixdeX -configuration Release \
  -destination "id=$device" -derivedDataPath "$build_dir" \
  -allowProvisioningUpdates -quiet build

app="$build_dir/Build/Products/Release-iphoneos/PixdeX.app"
# The build takes minutes: check again just before the install.
[ "$idle" -eq 0 ] || refuse_if_busy
xcrun devicectl device install app --device "$device" "$app"
echo "Installed PixdeX $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Info.plist")"
