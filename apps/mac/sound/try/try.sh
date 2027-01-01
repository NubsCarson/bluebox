#!/bin/bash
# spec/mac/sound.md, "Story: Speak into a call without another maker's program / A part that silences the Mac does not stay"
set -uo pipefail
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH

main() {
  here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P) || exit 1
  folder=/Library/Audio/Plug-Ins/HAL tool=$here/tool isPretend=no
  owner=(sudo -p "Type the password of this Mac and press Return (you will not see it): ")
  if [ -n "${TRY_FOLDER:-}${TRY_TOOL:-}${TRY_SUDO:-}" ]; then
    case ${TRY_FOLDER:-/Library} in /Library* | /System* | *..* | [!/]*) refusePretending ;; esac
    [ -n "${TRY_TOOL:-}" ] && [ -n "${TRY_SUDO:-}" ] || refusePretending
    folder=$TRY_FOLDER tool=$TRY_TOOL owner=("$TRY_SUDO") isPretend=yes
  fi
  part=$here/BlueboxSound.driver place=$folder/BlueboxSound.driver patience=${TRY_PATIENCE:-30}
  notes=${TRY_NOTES:-$here}
  before=$notes/before.txt log=$notes/log.txt
  undo="$(printf '%q' "$here/try.sh") undo"
  byHand="sudo rm -rf $place; sudo killall coreaudiod"
  wasIn=no
  ! isIn || wasIn=yes

  mkdir -p "$notes" 2>/dev/null
  { : >>"$log"; } 2>/dev/null || log=/dev/null
  { echo; echo "=== $(date) try.sh ${1:-} on macOS $(sw_vers -productVersion)"; } >>"$log" 2>/dev/null

  case ${1:-} in
    '' | undo) ;;
    *) echo "Use it like this: $(printf '%q' "$here/try.sh")   or   $undo"; exit 64 ;;
  esac
  if [ "$(id -u)" = 0 ]; then say "Please start this without sudo. It asks for your password by itself. Nothing was changed."; exit 1; fi
  if [ "$isPretend" = no ] && ! { [ -t 0 ] && [ -t 1 ]; }; then say "Only the owner of this Mac starts this, in a Terminal window. Nothing was changed."; exit 1; fi
  exec 9<"$here/try.sh"
  lockf -s -t 0 9
  if [ $? = 75 ]; then say "This is already running in another window. Finish it there, or press Control and C there. Nothing was changed here."; exit 1; fi
  rule=$(cat "$here/rule.txt" 2>>"$log")
  if [ ! -x "$tool" ] || [ -z "$rule" ] || ! codesign --verify --strict -R="$rule" "$part" 2>>"$log" || ! work=$(cat "$part/Contents/Resources/change.sh"); then
    say "A file of this test is missing or was changed. Nothing was done."
    [ "${1:-}" != undo ] || ! isIn || sayHowByHand
    exit 1
  fi

  if [ "${1:-}" = undo ]; then undoIt; else tryIt; fi
}

refusePretending() { echo "A pretend run needs its own folder, tool and sudo." >&2; exit 64; }

say() { printf '%s\n' "$*"; note "said: $*"; }
note() { printf '%s  %s\n' "$(date +%H:%M:%S)" "$*" 2>/dev/null >>"$log"; }
line() { sed -n "$1p"; }
isIn() { [ -e "$place" ] || [ -L "$place" ]; }
sayHowByHand() { say "When you are in no call, paste this line here and press Return:"; say "$byHand"; }

change() {
  "${owner[@]}" /bin/bash -c "$work" bluebox "$1" "$folder" "$part" "$rule" "$(id -u)" "$tool"
  local answer=$?
  note "change $1 answered $answer"
  return $answer
}

look() {
  local all
  all=$("$tool" chosen 2>>"$log") || return 1
  microphone=$(printf '%s\n' "$all" | line 1) microphoneName=$(printf '%s\n' "$all" | line 2)
  speakers=$(printf '%s\n' "$all" | line 3) speakersName=$(printf '%s\n' "$all" | line 4)
  [ -n "$microphone" ] && [ -n "$speakers" ]
}

remember() {
  oldMicrophone='' oldMicrophoneName='' oldSpeakers=''
  look || return 1
  oldMicrophone=$microphone oldMicrophoneName=$microphoneName oldSpeakers=$speakers
  if [ "$microphone" = dev.bluebox.sound ] && [ -s "$before" ]; then
    oldMicrophone=$(line 1 <"$before") oldMicrophoneName=$(line 2 <"$before")
  fi
}

isAsBefore() { look && [ "$microphone" = "$oldMicrophone" ] && [ "$speakers" = "$oldSpeakers" ]; }

waitFor() {
  local until=$((SECONDS + patience))
  until "$@"; do
    [ "$SECONDS" -lt "$until" ] || return 1
    sleep 0.3
  done
}
speakersAreBack() { look && [ "$speakers" = "$oldSpeakers" ]; }
isListed() { [ "$("$tool" listed 2>>"$log")" = yes ]; }

giveMicrophoneBack() {
  [ -n "$oldMicrophone" ] && look && [ "$microphone" != "$oldMicrophone" ] || return 0
  if "$tool" choose "$oldMicrophone" 2>>"$log"; then say "Your Mac had switched the microphone. It is \"$oldMicrophoneName\" again."; fi
}

takeOut() {
  local answer
  change remove
  answer=$?
  case $answer in
    0) ;;
    3) giveMicrophoneBack; say "A call is running, so I left the Bluebox sound in. After the call, start this:  $undo"; return 1 ;;
    5)
      say "The Bluebox sound is out. If you hear nothing from your Mac in a minute, restart it once, then its sound is as before."
      return 0
      ;;
    *)
      if isIn; then giveMicrophoneBack; say "I could not take it out."; sayHowByHand; return 1; fi
      ;;
  esac
  if [ -z "$oldSpeakers" ]; then say "The Bluebox sound is out."; return 0; fi
  waitFor speakersAreBack && giveMicrophoneBack
  if isAsBefore; then say "The Bluebox sound is out again. Everything is as before."
  else say "The Bluebox sound is out. Please look in System Settings, Sound, if your microphone and speakers are the right ones."; fi
}

giveUp() {
  trap '' INT TERM HUP QUIT PIPE
  say "It does not work yet: $1"
  say "I put everything back now."
  takeOut
  say "The details for Claude are in $log"
  exit 1
}

stopped() {
  trap '' INT TERM HUP QUIT PIPE
  echo
  if [ "$isAdded" = no ] && { [ "$wasIn" = yes ] || ! isIn; }; then say "Stopped. Nothing was changed."; exit 130; fi
  say "Stopped. I put everything back now."
  takeOut
  exit 130
}

undoIt() {
  local use
  isIn || { say "The Bluebox sound is not on this Mac. There is nothing to take out."; exit 0; }
  use=$("$tool" use 2>>"$log")
  note "use: $use"
  case $use in call*) say "${use#call } is in a call on this Mac. Nothing was changed. Start this again when the call is over."; exit 1 ;; esac
  remember
  trap '' INT TERM HUP QUIT PIPE TSTP
  takeOut
  exit
}

tryIt() {
  local use started=$SECONDS answer heard time
  isAdded=no
  say "I put Bluebox's own sound into this Mac, play a short tone through it that you can't hear, and tell you if it works."
  say "Your Mac asks for your password, its sound stops for a few seconds, and if anything is wrong I put everything back by myself."
  echo
  use=$("$tool" use 2>>"$log")
  note "use: $use"
  case $use in
    free) ;;
    recording*) say "${use#recording } uses the microphone right now and gets a short gap." ;;
    call*) say "${use#call } is in a call on this Mac. Nothing was changed. Start this again when the call is over."; exit 1 ;;
    *) say "Your Mac did not say if a call is running. Nothing was changed. Please try again."; exit 1 ;;
  esac
  remember || { say "Your Mac did not say which microphone and speakers it uses. Nothing was changed."; exit 1; }
  if [ "$("$tool" speakers 2>>"$log")" = wireless ]; then
    say "\"$speakersName\" is wireless and comes back too slowly for this test. Choose the speakers of this Mac in System Settings, Sound, and start this again. Nothing was changed."
    exit 1
  fi
  if [ $((SECONDS - started)) -ge 5 ]; then say "Your Mac is very busy right now, so its sound could come back too late. Nothing was changed. Please start this again when it is quieter."; exit 1; fi
  if ! { printf '%s\n' "$oldMicrophone" "$oldMicrophoneName" >"$before"; } 2>>"$log"; then say "I could not write a note into $notes. Is the disk full? Nothing was changed."; exit 1; fi
  say "Your microphone is \"$oldMicrophoneName\", your speakers are \"$speakersName\". Both stay."
  echo

  trap '' TSTP
  trap stopped INT TERM HUP QUIT PIPE
  change add
  answer=$?
  case $answer in
    0) isAdded=yes ;;
    3) say "A call came in, so I changed nothing. Start this again when the call is over."; exit 1 ;;
    4) say "Your Mac did not say if a call is running, so I changed nothing. Please try again."; exit 1 ;;
    5)
      ! isIn || giveUp "the sound of your Mac did not come back by itself."
      if waitFor speakersAreBack; then say "It does not work yet, and I took the Bluebox sound out again. The sound of your Mac needed longer than usual, but it is back."
      else say "It does not work yet, and I took the Bluebox sound out again. If you hear nothing from your Mac in a minute, restart it once."; fi
      say "The details for Claude are in $log"
      exit 1
      ;;
    *)
      if [ "$wasIn" = no ] && isIn; then giveUp "it was cut off in the middle."; fi
      say "Nothing was added. Everything is as before."
      say "The details for Claude are in $log"
      exit 1
      ;;
  esac

  waitFor speakersAreBack || giveUp "your speakers did not come back within $patience seconds."
  note "speakers are back"
  waitFor isListed || giveUp "your Mac did not start it without a restart."
  note "listed; its own process: $(pgrep -lf 'BlueboxSound.driver' | cut -c1-200 | tr '\n' ' ')"
  giveMicrophoneBack
  say "It is in, and your speakers are back. Now the tone. If your Mac asks for the microphone, press Allow."
  for time in 1 2 3; do
    heard=$("$tool" tone 2>>"$log")
    answer=$?
    note "tone $time answered $answer: $heard"
    [ "$answer" = 1 ] || break
  done
  note "crash reports: $(find /Library/Logs/DiagnosticReports "$HOME/Library/Logs/DiagnosticReports" -newer "$before" \( -name '*BlueboxSound*' -o -name '*oreaudiod*' -o -name '*Core-Audio*' \) 2>/dev/null | tr '\n' ' ')"
  [ "$answer" = 0 ] || [ "$answer" = 2 ] || giveUp "${heard:-the test of the tone broke off.}"
  isAsBefore || { giveMicrophoneBack; isAsBefore; } || giveUp "your microphone or speakers changed."
  trap - INT TERM HUP QUIT PIPE
  echo
  say "It works. $heard"
  say "Your microphone and speakers are the same as before. You can leave it in."
  say "To take it out again:  $undo"
  say "Should this file be gone one day, this line does the same:  $byHand"
}

main "$@"
exit
