#!/bin/bash
set -euo pipefail
state=$PRETEND_SOUND
say() { [ ! -e "$state/$1" ] || cat "$state/$1"; }
hasPart() { [ -e "$(say folder)/BlueboxSound.driver" ]; }
[ ! -e "$state/busy" ] || sleep 2
case ${!#} in
  listed) if hasPart && [ ! -e "$state/never-listed" ]; then echo yes; else echo no; fi ;;
  chosen)
    [ ! -e "$state/no-answer" ] || exit 1
    if [ -e "$state/loses-the-speakers" ] && [ "$(grep -c . "$state/started" 2>/dev/null)" = 1 ]; then exit 1; fi
    if [ -s "$state/chosen-again" ]; then printf '%s\nMicrophone %s\n' "$(say chosen-again)" "$(say chosen-again)"
    elif [ -e "$state/takes-the-microphone" ] && hasPart; then printf 'dev.bluebox.sound\nBluebox Sound\n'
    else printf 'BuiltIn\nMacBook Microphone\n'; fi
    printf 'BuiltInSpeakerDevice\nMacBook Speakers\n'
    ;;
  tone)
    : >"$state/tone-runs"
    [ ! -e "$state/slow-tone" ] || sleep 5
    say tone-words
    exit "$(say tone-answer)"
    ;;
  *)
    if [ "${1:-}" = choose ]; then echo "$2" >"$state/chosen-again"; exit; fi
    exec "$(dirname "$0")/pretend-service.sh" "$@"
    ;;
esac
