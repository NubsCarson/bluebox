#!/bin/bash
set -uo pipefail
state=$PRETEND_SOUND
echo asked >>"$state/sudo"
: >"$state/at-the-password"
[ ! -e "$state/slow-password" ] || sleep 3
[ ! -e "$state/wrong-password" ] || { echo "Sorry, try again." >&2; exit 1; }
if [ -e "$state/right-once" ]; then mv "$state/right-once" "$state/wrong-password"; fi
if [ -e "$state/call-comes-in" ]; then echo "call Zoom" >"$state/use"; fi
if [ -e "$state/is-killed" ]; then
  mv "$state/is-killed" "$state/was-killed"
  "$@" &
  until [ -s "$state/started" ]; do sleep 0.05; done
  kill -KILL $!
  exit 137
fi
exec "$@"
