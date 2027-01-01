#!/usr/bin/env bash
# Scheduled PixdeX install on the iPhone (launchd: app.pixdex.ios-install). It gets a new 7-day signing profile,
# moves the expiry Reminder, and writes the state that the menu bar plugin shows.
export PATH="${PIXDEX_TEST_BIN:+$PIXDEX_TEST_BIN:}$HOME/.nvm/versions/node/v24.12.0/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
repo="$(cd "$(dirname "$0")/.." && pwd)"
state="$HOME/.local/state"
log="$state/pixdex-ios.log"
status="$state/pixdex-ios.status"
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
old="$state/pixdex-profiles"
app="$HOME/Library/Developer/Xcode/DerivedData/PixdeX-install/Build/Products/Release-iphoneos/PixdeX.app"
install="${PIXDEX_INSTALL:-$repo/scripts/install-ios.sh}"
wait_seconds="${PIXDEX_WAIT_SECONDS:-60}"
mkdir -p "$old"

# The status file: state, time, detail, then the last good install (time and expiry).
last="$(sed -n '4p' "$status" 2>/dev/null)"
set_status() { printf '%s\n%s\n%s\n%s\n' "$1" "$(date '+%a %d %b %H:%M')" "$2" "$last" >"$status"; }

# Xcode reuses a cached profile until it expires. Set the PixdeX one aside so that it gets a new one.
moved=()
for f in "$profiles"/*.mobileprovision; do
  [ -f "$f" ] || continue
  if security cms -D -i "$f" 2>/dev/null | grep -q '\.app\.pixdex\.ios</string>'; then
    mv "$f" "$old/" && moved+=("$(basename "$f")")
  fi
done

phone() {
  local dir
  dir="$(mktemp -d)"
  xcrun devicectl list devices --json-output "$dir/devices.json" >/dev/null 2>&1
  node -e 'const d = require(process.argv[1]).result.devices.find((x) => x.hardwareProperties.deviceType === "iPhone"
    && x.connectionProperties.pairingState === "paired"); if (d) console.log(d.hardwareProperties.udid);' \
    "$dir/devices.json" 2>/dev/null
  command rm -rf "$dir"
}

# Exit 3 from the install: a GPS recording or a sync is active. Tell the phone, then wait for it to be idle.
tries="${PIXDEX_TRIES:-60}"
notified=0
while :; do
  set_status installing ""
  run="$(mktemp)"
  { echo "== $(date)"; "$install" --close-if-idle; } >"$run" 2>&1
  rc=$?
  echo "exit $rc" >>"$run"
  cat "$run" >>"$log"
  reason="$(grep '^install-ios: ' "$run" | tail -1 | sed 's/^install-ios: //' | tr -d '"\\|')"
  rm -f "$run"
  [ "$rc" -eq 3 ] || break
  tries=$((tries - 1))
  [ "$tries" -gt 0 ] || break
  set_status waiting "$reason"
  if [ "$notified" -eq 0 ]; then
    udid="$(phone)"
    [ -z "$udid" ] || xcrun devicectl device notification post --device "$udid" --name app.pixdex.ios.update-waiting \
      >>"$log" 2>&1
    notified=1
  fi
  sleep "$wait_seconds"
done

# Reminders syncs to the phone: one item, due a day before the app stops opening.
remind() {
  osascript - "$1" <<'APPLESCRIPT'
on run argv
  set expiry to (current date) + ((item 1 of argv) as integer)
  set itemName to "PixdeX expires tomorrow"
  tell application "Reminders"
    set found to (reminders of default list whose name is itemName)
    if found is {} then
      set r to make new reminder at end of default list with properties {name:itemName}
    else
      set r to item 1 of found
    end if
    set completed of r to false
    set body of r to "Check the PixdeX icon in the Mac menu bar, or run pixdex-ios."
    set remind me date of r to expiry - 1 * days
  end tell
end run
APPLESCRIPT
}

if [ "$rc" -eq 0 ]; then
  version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Info.plist" 2>/dev/null)"
  left="$(security cms -D -i "$app/embedded.mobileprovision" 2>/dev/null |
    python3 -c 'import sys,plistlib,datetime as d
e = plistlib.loads(sys.stdin.buffer.read())["ExpirationDate"].replace(tzinfo=d.timezone.utc)
print(int((e - d.datetime.now(d.timezone.utc)).total_seconds()))' 2>/dev/null)"
  until=""
  if [ -n "$left" ]; then
    until="$(date -v+"${left}"S '+%a %d %b')"
    remind "$left" >>"$log" 2>&1 || echo "Reminder not updated" >>"$log"
  fi
  last="$version, installed $(date '+%a %d %b %H:%M'), signed until ${until:-?}"
  set_status ok ""
else
  # Put the old profile back if no new one was made.
  for name in ${moved[@]+"${moved[@]}"}; do [ -f "$profiles/$name" ] || cp "$old/$name" "$profiles/"; done
  set_status failed "${reason:-Build or install error. See the log.}"
fi
exit "$rc"
