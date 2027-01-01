#!/usr/bin/env bash
set -euo pipefail

NODE_VERSION=26.13.0
NODE_SHA=d38bd5e5a2ddce6bbb5ce45e46e208337da4d51fffe611e567fd32073d6439f6
UV_VERSION=0.12.3
UV_SHA=546f7f8a6c70ff13a3a9d2bc958db3427298cebf3e0cb756f9177133b7068843

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$HERE/dist"
CACHE="$OUT/cache"
APP="$OUT/Bluebox.app"
NATIVE="$ROOT/packages/voice/native"
SIGN_ID="${BLUEBOX_SIGN_ID:--}"
VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$ROOT/package.json")"
BUILD="$(git -C "$ROOT" rev-list --count HEAD)"
MIN_MACOS="$(/usr/libexec/PlistBuddy -c "Print :LSMinimumSystemVersion" "$HERE/Info.plist")"
TARGET="arm64-apple-macos$MIN_MACOS"

[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo "Bluebox.app is built on a Mac with an Apple chip." >&2; exit 1; }

fetch() {
  local url="$1" sha="$2" file="$3"
  [[ -f "$file" ]] && [[ "$(shasum -a 256 "$file" | cut -d ' ' -f 1)" == "$sha" ]] && return
  curl -fsSL "$url" -o "$file"
  [[ "$(shasum -a 256 "$file" | cut -d ' ' -f 1)" == "$sha" ]] || { echo "$url does not match its checksum." >&2; exit 1; }
}

sign() {
  codesign --force --timestamp --options runtime --sign "$SIGN_ID" "$@"
}

small_app() {
  local name="$1" exec="$2" id="$3" version="$4" audio="$5" app="$APP/Contents/Helpers/$1.app"
  mkdir -p "$app/Contents/MacOS"
  swiftc -O -target "$TARGET" "$NATIVE/$exec.swift" -o "$app/Contents/MacOS/$exec"
  /usr/libexec/PlistBuddy -c "Add :CFBundleExecutable string $exec" -c "Add :CFBundleIdentifier string $id" \
    -c "Add :CFBundleInfoDictionaryVersion string 6.0" -c "Add :CFBundleName string $name" \
    -c "Add :CFBundlePackageType string APPL" -c "Add :CFBundleShortVersionString string $VERSION" \
    -c "Add :CFBundleVersion string $version" -c "Add :LSUIElement bool true" "$app/Contents/Info.plist" >/dev/null
  if [[ -n "$audio" ]]; then
    /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string Bluebox" -c "Add :NSAudioCaptureUsageDescription string $audio" "$app/Contents/Info.plist"
  fi
  sign "$app"
}

runs_on_oldest() {
  local file
  for file in "$@"; do
    [[ "$(vtool -show-build "$file" | awk '$1 == "minos" { print $2 }')" == "$MIN_MACOS" ]] ||
      { echo "$file is not built for macOS $MIN_MACOS, the oldest that Info.plist promises." >&2; exit 1; }
  done
}

mkdir -p "$CACHE"
fetch "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-darwin-arm64.tar.gz" "$NODE_SHA" "$CACHE/node.tar.gz"
fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-aarch64-apple-darwin.tar.gz" "$UV_SHA" "$CACHE/uv.tar.gz"
rm -rf "$CACHE/node" "$CACHE/uv" "$APP" "$OUT/stage"
mkdir -p "$CACHE/node" "$CACHE/uv"
tar -xzf "$CACHE/node.tar.gz" -C "$CACHE/node" --strip-components 1
tar -xzf "$CACHE/uv.tar.gz" -C "$CACHE/uv" --strip-components 1
export PATH="$CACHE/node/bin:$PATH"

(
  cd "$ROOT"
  command pnpm install --frozen-lockfile
  command pnpm build
  command pnpm --filter @bluebox/cli deploy --legacy --prod "$OUT/stage"
)
rm -rf "$OUT/stage/test" "$OUT/stage/vitest.config.ts" "$OUT/stage/tsconfig.json"
find "$OUT/stage/node_modules/@bluebox" "$OUT/stage/node_modules/@elizaos/plugin-bluebox" -maxdepth 2 \( -name test -o -name src -o -name gen \) -prune -exec rm -rf {} +
cp "$ROOT/skills/bluebox/SKILL.md" "$ROOT/LICENSE" "$OUT/stage/"
cp -R "$ROOT/apps/console/dist" "$OUT/stage/console"

mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers" "$APP/Contents/Resources"
mv "$OUT/stage" "$APP/Contents/Resources/app"
find "$APP/Contents/Resources/app" -type l ! -exec test -e {} \; -delete
cp "$HERE/launch.sh" "$HERE/bluebox" "$APP/Contents/Resources/"
echo "$VERSION-$BUILD" >"$APP/Contents/Resources/build-id"
sed -e "s/__VERSION__/$VERSION/" -e "s/__BUILD__/$BUILD/" "$HERE/Info.plist" >"$APP/Contents/Info.plist"

ICONS="$OUT/Bluebox.iconset"
rm -rf "$ICONS" && mkdir -p "$ICONS"
sips -s format png -z 1024 1024 "$ROOT/apps/console/public/favicon.svg" --out "$OUT/icon.png" >/dev/null
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$OUT/icon.png" --out "$ICONS/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size * 2))" "$((size * 2))" "$OUT/icon.png" --out "$ICONS/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONS" -o "$APP/Contents/Resources/Bluebox.icns"

cp "$CACHE/node/bin/node" "$CACHE/uv/uv" "$APP/Contents/Helpers/"
swiftc -O -target "$TARGET" "$NATIVE/bluebox-audio-route.swift" -o "$APP/Contents/Helpers/bluebox-audio-route"
sign "$APP/Contents/Helpers/uv" "$APP/Contents/Helpers/bluebox-audio-route"
rm -f "$OUT/handsfree.plist" "$OUT/handsfree.entitlements"
/usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string dev.bluebox.handsfree" -c "Add :CFBundleInfoDictionaryVersion string 6.0" \
  -c "Add :CFBundleName string Bluebox" -c "Add :CFBundleShortVersionString string $VERSION" -c "Add :CFBundleVersion string $BUILD" \
  -c "Add :NSBluetoothAlwaysUsageDescription string Bluebox places and ends calls on your phone over Bluetooth." \
  -c "Add :NSMicrophoneUsageDescription string Bluebox hears the phone call through the sound device that carries it." "$OUT/handsfree.plist" >/dev/null
/usr/libexec/PlistBuddy -c "Add :com.apple.security.device.audio-input bool true" "$OUT/handsfree.entitlements" >/dev/null
swiftc -O -target "$TARGET" "$NATIVE/bluebox-handsfree.swift" -o "$APP/Contents/Helpers/bluebox-handsfree" -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$OUT/handsfree.plist"
sign --entitlements "$OUT/handsfree.entitlements" "$APP/Contents/Helpers/bluebox-handsfree"
small_app BlueboxHelper bluebox-phone-ui dev.bluebox.helper "$(sed -n 's/^private let helperVersion = \([0-9]*\)$/\1/p' "$NATIVE/bluebox-phone-ui.swift")" ""
small_app BlueboxListener bluebox-audio-tap dev.bluebox.listener "$BUILD" "Bluebox listens to your phone calls, so that the AI can answer. It hears only the call."

swiftc -O -target "$TARGET" "$HERE/Bluebox.swift" -o "$APP/Contents/MacOS/Bluebox"
sign --entitlements "$HERE/Bluebox.entitlements" "$APP"
codesign --verify --deep --strict "$APP"
runs_on_oldest "$APP/Contents/MacOS/Bluebox" "$APP/Contents/Helpers/bluebox-handsfree" "$APP/Contents/Helpers/bluebox-audio-route" \
  "$APP/Contents/Helpers/BlueboxHelper.app/Contents/MacOS/bluebox-phone-ui" "$APP/Contents/Helpers/BlueboxListener.app/Contents/MacOS/bluebox-audio-tap"

DMG="$OUT/Bluebox-$VERSION.dmg"
rm -rf "$OUT/dmg" "$DMG"
mkdir "$OUT/dmg"
ditto "$APP" "$OUT/dmg/Bluebox.app"
ln -s /Applications "$OUT/dmg/Applications"
hdiutil create -quiet -volname Bluebox -srcfolder "$OUT/dmg" -format UDZO "$DMG"
rm -rf "$OUT/dmg"
[[ "$SIGN_ID" == "-" ]] || codesign --force --timestamp --sign "$SIGN_ID" "$DMG"

if [[ -n "${BLUEBOX_NOTARY_KEY:-}" ]]; then
  xcrun notarytool submit "$DMG" --key "$BLUEBOX_NOTARY_KEY" --key-id "$BLUEBOX_NOTARY_KEY_ID" --issuer "$BLUEBOX_NOTARY_ISSUER" --wait
  xcrun stapler staple "$DMG"
fi
echo "Built $DMG"
