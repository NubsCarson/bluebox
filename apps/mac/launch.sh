#!/bin/sh
set -eu

resources=$(cd "$(dirname "$0")" && pwd)
helpers=$(cd "$resources/../Helpers" && pwd)
data=${BLUEBOX_DATA_DIR:-$HOME/.bluebox}
build=$(cat "$resources/build-id")
PATH=$helpers:/usr/bin:/bin:/usr/sbin:/sbin
BLUEBOX_COMMAND=$resources/bluebox
BLUEBOX_HELPERS_DIR=$helpers
export PATH BLUEBOX_COMMAND BLUEBOX_HELPERS_DIR

umask 077
mkdir -p "$data/bin" "$data/state"

if [ "$(cat "$data/state/app-helpers" 2>/dev/null || true)" != "$build" ] ||
  ! cmp -s "$helpers/BlueboxHelper.app/Contents/MacOS/bluebox-phone-ui" "$data/BlueboxHelper.app/Contents/MacOS/bluebox-phone-ui"; then
  for name in BlueboxHelper BlueboxListener; do
    rm -rf "$data/$name.app"
    ditto "$helpers/$name.app" "$data/$name.app"
  done
  ln -sfn "$data/BlueboxHelper.app/Contents/MacOS/bluebox-phone-ui" "$data/bin/bluebox-phone-ui"
  ln -sfn "$data/BlueboxListener.app/Contents/MacOS/bluebox-audio-tap" "$data/bin/bluebox-audio-tap"
  rm -f "$data/bin/bluebox-audio-route"
  ditto "$helpers/bluebox-audio-route" "$data/bin/bluebox-audio-route"
  echo "$build" >"$data/state/app-helpers"
fi

if [ "$(cat "$data/state/app-voices" 2>/dev/null || true)" != "$build" ]; then
  echo "Setting up the voices. The first time this downloads about 4 GB and takes a few minutes."
  if bash "$resources/app/node_modules/@bluebox/voice/native/setup-voice-env.sh"; then
    echo "$build" >"$data/state/app-voices"
  else
    echo "The voices could not be set up. Bluebox starts without them and tries again the next time it opens."
  fi
fi

exec "$helpers/node" "$resources/app/src/main.ts" serve --spawn-voice
