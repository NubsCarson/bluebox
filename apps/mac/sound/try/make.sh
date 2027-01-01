#!/bin/bash
# Makes the folder for the first try on a real Mac: the part, the program that asks the sound service, and try.sh. It installs nothing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mac=$(cd "$here/../.." && pwd)
out=${1:?"Say where the folder goes."}
mkdir -p "$out"
out=$(cd "$out" && pwd)
"$mac/sound/build.sh" --out "$out"
xcrun swiftc -O -swift-version 6 -target arm64-apple-macos14.4 "$mac"/Sources/BlueboxKit/{SoundService,SoundPart,SoundSeal}.swift "$here/main.swift" -o "$out/tool"
hash() { codesign -dvvv --arch "$1" "$out/BlueboxSound.driver" 2>&1 | sed -n 's/^CDHash=//p'; }
printf 'identifier "dev.bluebox.sound" and (cdhash H"%s" or cdhash H"%s")\n' "$(hash arm64)" "$(hash x86_64)" >"$out/rule.txt"
cp "$here/try.sh" "$out/try.sh"
chmod 755 "$out/try.sh"
codesign --verify --strict -R="$(cat "$out/rule.txt")" "$out/BlueboxSound.driver"
"$out/tool" use >/dev/null
echo "made: $out"
