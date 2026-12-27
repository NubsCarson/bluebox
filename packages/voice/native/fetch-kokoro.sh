#!/usr/bin/env bash
set -euo pipefail

TARGET="$1"
SOURCE="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"

checksum() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1"
  else
    sha256sum "$1"
  fi | cut -d ' ' -f 1
}

fetch() {
  local file="$1" expected="$2" part
  if [[ -f "$TARGET/$file" ]]; then
    return
  fi
  part="$TARGET/$file.part"
  printf '[bluebox] Downloading %s...\n' "$file"
  curl -fL --retry 3 -o "$part" "$SOURCE/$file"
  if [[ "$(checksum "$part")" != "$expected" ]]; then
    rm -f "$part"
    printf 'Error: %s does not match its expected SHA-256, so it was not installed.\n' "$file" >&2
    exit 1
  fi
  mv "$part" "$TARGET/$file"
}

mkdir -p "$TARGET"
fetch kokoro-v1.0.onnx 7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5
fetch voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
printf '[bluebox] Kokoro-82M model files are in %s\n' "$TARGET"
