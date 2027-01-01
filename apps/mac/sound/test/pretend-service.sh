#!/bin/bash
# spec/mac/sound.md, "Story: Speak into a call without another maker's program / One press and the Mac's password, never in a call"
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
state=${PRETEND_SOUND:-$here/state}
question=${!#}
say() { [ ! -e "$state/$1" ] || cat "$state/$1"; }
hasPart() { [ -e "$(say folder)/BlueboxSound.driver" ]; }
version() { plutil -extract CFBundleVersion raw -o - "$(say folder)/BlueboxSound.driver/Contents/Info.plist"; }
isDown() {
  if [ -e "$state/crashes-with-the-part" ] && [ -e "$state/started" ] && hasPart; then echo 1 >"$state/down"; fi
  [ -s "$state/down" ]
}
# macOS starts a crashed service again by itself, after a moment.
comesBack() { if [ -e "$state/down" ] && ! hasPart; then [ "$(wc -l <"$state/down")" -lt 4 ] && echo 1 >>"$state/down" || : >"$state/down"; fi; }
isStarting() { [ -e "$state/needs-a-second" ] && [ -e "$state/started" ] && [ $(($(date +%s) - $(stat -f %m "$state/started"))) -lt 2 ]; }

echo "$question" >>"$state/asked"
case $question in
  use) isDown || say use ;;
  running) if isDown; then comesBack; else say running; fi ;;
  stop)
    ! isDown || exit 1
    [ ! -e "$state/may-not-stop" ] || exit 1
    echo $(($(say running) + 1)) >"$state/running"
    hasPart && echo with >>"$state/started" || echo without >>"$state/started"
    echo stopped
    ;;
  speakers)
    ! isDown && ! isStarting || exit 1
    [ ! -e "$state/silent-after-a-start" ] || [ ! -e "$state/started" ] || exit 1
    ! hasPart || [ ! -e "$state/silent-with-version-$(version)" ] || exit 1
    if [ -s "$state/later-speakers" ] && [ -e "$state/started" ]; then say later-speakers; else say speakers; fi
    ;;
  microphone) say microphone ;;
  *) exit 2 ;;
esac
