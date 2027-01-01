#!/bin/bash
# Tries try.sh and change.sh with a pretend sudo and pretend folders: try/test.sh FOLDER, the one that make.sh made. Nothing is installed.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
made=$(cd "${1:?"Say where the folder is that make.sh made."}" && pwd)
perl -e 'exit(($SIG{INT} // "") eq "IGNORE")' || { echo "Start it in the foreground: behind a & nothing hears Control and C." >&2; exit 64; }
work=$(mktemp -d "${TMPDIR:-/tmp}/try-sound-test.XXXXXX")
work=$(cd "$work" && pwd -P)
disk=
finish() {
  [ -z "$disk" ] || hdiutil detach -quiet -force "$disk"
  rm -rf "${work:?}"
}
trap finish EXIT
cp "$here/../test/pretend-service.sh" "$here/pretend-tool.sh" "$here/pretend-sudo.sh" "$work/"
realMac() { ls -la /Library/Audio/Plug-Ins/HAL; ps -o lstart= -p "$(pgrep -x coreaudiod)"; "$made/tool" chosen; }
real=$(realMac) failed=0 number=0

fresh() {
  number=$((number + 1))
  state=$work/$number folder=${where:-$work/$number}/HAL
  mkdir -p "$state" "$folder/Another.driver"
  echo "$folder" >"$state/folder"; echo free >"$state/use"; echo 100 >"$state/running"; echo BuiltInSpeakerDevice >"$state/speakers"
  echo 0 >"$state/tone-answer"; echo "The tone came out clean." >"$state/tone-words"
  mark "$@"
  export PRETEND_SOUND=$state PRETEND_PATIENCE=10 TRY_PATIENCE=3 TRY_FOLDER=$folder TRY_TOOL=$work/pretend-tool.sh TRY_SUDO=$work/pretend-sudo.sh TRY_NOTES=${where:-$state}/notes
}
mark() { local one; for one in "$@"; do echo yes >"$state/$one"; done; }
run() { out=$("$made/try.sh" "$@" 2>&1 </dev/null); code=$?; }
wrong() { echo "FAILED  $*"; failed=1; }
until_() { for _ in $(seq 200); do ! "$@" || return 0; sleep 0.05; done; wrong "waited too long for: $*"; }
starts() { [ ! -e "$state/started" ] || tr '\n' ' ' <"$state/started"; }
isStartedAgain() { [ "$(starts)" = "with without " ]; }
is() {
  local name=$1 wantedCode=$2 wantedWords=$3 wantedThere=$4 there=no
  [ ! -e "$folder/BlueboxSound.driver" ] || there=yes
  if [ "$code" = "$wantedCode" ] && [[ $out == *"$wantedWords"* ]] && [ "$there" = "$wantedThere" ] && [ -z "$(find "$folder" -name '.bluebox*')" ] && [ -d "$folder/Another.driver" ]; then echo "ok  $name"
  else wrong "$name: code $code, there $there"; printf '%s\n' "$out" | sed 's/^/      /'; ls -A "$folder"; fi
}
# A new process group, so that a signal reaches everything in it, the way a Terminal window does it.
begin() { set -m; "$made/try.sh" "$@" >"$state/out" 2>&1 </dev/null & child=$!; set +m; }
end() { wait "$child"; code=$?; out=$(cat "$state/out"); }

fresh; run; is "it works, and says so" 0 "It works. The tone came out clean." yes
run undo; is "undo takes it out" 0 "Everything is as before." no
run undo; is "undo twice does no harm" 0 "nothing to take out" no
fresh; run; run; is "a second try works too" 0 "It works." yes
fresh; run; mark wrong-password; run; is "a second try with a wrong password leaves the first one" 1 "Nothing was added" yes

fresh; echo "call Zoom" >"$state/use"; run; is "in a call nothing happens" 1 "Zoom is in a call" no
[ ! -e "$state/sudo" ] || wrong "it asked for the password in a call"
fresh; : >"$state/use"; run; is "an unclear answer counts as a call" 1 "did not say if a call is running" no
fresh call-comes-in; run; is "a call that comes in during the password" 1 "A call came in" no
[ -z "$(starts)" ] || wrong "the sound was stopped in a call"
fresh; echo "recording Voice Memos" >"$state/use"; run; is "a recording is named" 0 "Voice Memos uses the microphone" yes
fresh wrong-password; run; is "a wrong password changes nothing" 1 "Nothing was added" no
fresh no-answer; run; is "a Mac that does not answer" 1 "Nothing was changed" no
fresh; mkdir "$state/notes"; : >"$state/notes/before.txt"; chmod 444 "$state/notes/before.txt"; run; is "no note of the microphone from before, no start" 1 "Nothing was changed." no
[ ! -e "$state/sudo" ] || wrong "it asked for the password without a note"
fresh; echo wireless >"$state/speakers"; run; is "wireless speakers are too slow for it" 1 "is wireless" no
[ ! -e "$state/sudo" ] || wrong "it asked for the password with wireless speakers"
fresh busy; run; is "a Mac that is too busy" 1 "very busy" no
[ ! -e "$state/sudo" ] || wrong "it asked for the password on a busy Mac"

fresh silent-with-version-1; run; is "silent with the part: everything goes back" 1 "Nothing was added. Everything is as before." no
[ "$(starts)" = "with without " ] || wrong "the sound did not start again without the part"
fresh silent-after-a-start; run; is "silent with and without the part" 1 "The sound of your Mac needed longer than usual, but it is back" no
fresh crashes-with-the-part; run; is "the part crashes the sound" 1 "Everything is as before." no
[ -e "$state/down" ] && [ ! -s "$state/down" ] || wrong "nobody waited for the sound after the crash"
fresh needs-a-second; run; is "the sound needs a moment" 0 "It works." yes
fresh loses-the-speakers; run; is "the speakers do not come back" 1 "your speakers did not come back within" no
fresh never-listed; run; is "macOS does not start it" 1 "did not start it without a restart" no
[[ $out == *"Everything is as before."* ]] || wrong "it does not say that everything is back"
fresh may-not-stop never-listed; run; is "the sound cannot be stopped" 1 "did not start it without a restart" no
fresh; echo 1 >"$state/tone-answer"; echo "Nothing came out at the other end." >"$state/tone-words"; run; is "a bad tone takes it out" 1 "Nothing came out at the other end." no
fresh; echo 134 >"$state/tone-answer"; : >"$state/tone-words"; run; is "the test of the tone crashes" 1 "the test of the tone broke off" no
fresh; echo 2 >"$state/tone-answer"; echo "The sound went through, the part itself counted it." >"$state/tone-words"; run; is "no yes for the microphone" 0 "It works. The sound went through" yes
fresh takes-the-microphone; run; is "the microphone is given back" 0 "had switched the microphone" yes
[ "$(cat "$state/chosen-again")" = BuiltIn ] || wrong "another microphone was chosen"
fresh right-once never-listed takes-the-microphone; run; is "the second password is wrong: it says how by hand" 1 "sudo rm -rf $folder/BlueboxSound.driver; sudo killall coreaudiod" yes
[ "$(cat "$state/chosen-again")" = BuiltIn ] || wrong "the microphone stayed on the part"

fresh; run; echo "Desk" >"$state/chosen-again"; run undo; is "undo keeps the microphone that was chosen since" 0 "Everything is as before." no
[ "$(cat "$state/chosen-again")" = Desk ] || wrong "undo changed the microphone"
fresh; run; echo dev.bluebox.sound >"$state/chosen-again"; run undo; is "undo chooses the one from before when ours was chosen" 0 "had switched the microphone" no
[ "$(cat "$state/chosen-again")" = BuiltIn ] || wrong "undo left the microphone on the part"
fresh; run; echo "call Zoom" >"$state/use"; run undo; is "undo waits for the end of a call" 1 "Zoom is in a call" yes
fresh; run; mark call-comes-in; run undo; is "a call comes in while undo asks for the password" 1 "After the call, start this" yes
[ "$(starts)" = "with " ] || wrong "undo stopped the sound in a call"
fresh; run; mark no-answer; : >"$state/use"; run undo; is "the sound is dead after a restart of the Mac: undo still works" 0 "The Bluebox sound is out." no
fresh; run; mark crashes-with-the-part; run undo; is "the part crashes the sound after a restart of the Mac: undo still works" 0 "The Bluebox sound is out." no
fresh; run; mkdir "$folder/.bluebox.AbCdEf"; run undo; is "undo clears what a cut-off change left" 0 "Everything is as before." no
fresh; mkdir -p "$folder/.bluebox.AbCdEf/new"; run; is "a start clears it too" 0 "It works." yes

fresh is-killed; run; is "the step with the rights is killed in the middle" 1 "it was cut off in the middle" no
for signal in INT TERM HUP QUIT; do
  fresh slow-password; begin; until_ [ -e "$state/at-the-password" ]; kill "-$signal" -- "-$child"; end; is "$signal at the password" 130 "Stopped. Nothing was changed." no
  [ -z "$(starts)" ] || wrong "the sound was stopped"
  fresh needs-a-second; begin; until_ [ -s "$state/started" ]; kill "-$signal" -- "-$child"; end; is "$signal while the sound starts again" 130 "Stopped. I put everything back now." no
  [ "$(starts)" = "with without " ] || wrong "$signal: the sound was started like this: $(starts)"
  fresh slow-tone; begin; until_ [ -e "$state/tone-runs" ]; kill "-$signal" -- "-$child"; end; is "$signal during the tone" 130 "Everything is as before." no
  fresh; run; mark needs-a-second; begin undo; until_ isStartedAgain; kill "-$signal" -- "-$child"; end; is "$signal during undo" 0 "Everything is as before." no
done
fresh needs-a-second; begin; until_ [ -s "$state/started" ]; kill -INT "$(pgrep -f "$folder $made" | tail -n 1)"; end; is "Control and C reaches only the step with the rights" 0 "It works." yes

fresh slow-tone; script -q /dev/null "$made/try.sh" >/dev/null 2>&1 </dev/null & window=$!
until_ [ -e "$state/tone-runs" ]; kill -KILL "$window"; wait "$window" 2>/dev/null
until_ grep -qs "change remove answered 0" "$TRY_NOTES/log.txt"; until_ lockf -k -s -t 0 "$made/try.sh" true
[ ! -e "$folder/BlueboxSound.driver" ] && echo "ok  the window is closed during the tone" || wrong "a closed window left it in"
fresh slow-tone right-once takes-the-microphone; script -q /dev/null "$made/try.sh" >/dev/null 2>&1 </dev/null & window=$!
until_ [ -e "$state/tone-runs" ]; kill -KILL "$window"; wait "$window" 2>/dev/null
until_ grep -qs "I could not take it out" "$TRY_NOTES/log.txt"; until_ lockf -k -s -t 0 "$made/try.sh" true
[ "$(cat "$state/chosen-again")" = BuiltIn ] && echo "ok  the window is closed and nobody can type the password: the microphone is right" || wrong "the microphone stayed on the part"
mv "$state/wrong-password" "$state/was-wrong"; rm "$state/slow-tone"; run undo; is "and undo afterwards works" 0 "The Bluebox sound is out" no

fresh slow-tone; begin; until_ [ -e "$state/tone-runs" ]; out=$("$made/try.sh" 2>&1); code=$?; is "a second start beside the first" 1 "already running in another window" yes
out=$("$made/try.sh" undo 2>&1); code=$?; is "undo beside the first" 1 "already running in another window" yes
end; is "the first one goes on undisturbed" 0 "It works." yes

place=$work/"It's \"here\" \$(x) & so on"; cp -R "$made" "$place"; plain=$made
where=$work/"A disk's \"folder\" \$(y)"; made=$place; fresh; run; is "spaces and quotes in every path" 0 "It works." yes
line=$(printf '%s\n' "$out" | sed -n 's/^To take it out again:  //p'); out=$(bash -c "$line" 2>&1); code=$?; is "its own line for undo works there too" 0 "Everything is as before." no
where=''; fresh
echo else >>"$place/BlueboxSound.driver/Contents/Resources/change.sh"; run; is "a changed file does nothing" 1 "missing or was changed" no
[ ! -e "$state/sudo" ] || wrong "it asked for the password with a changed file"
made=$plain; run; made=$place; run undo; is "undo with a changed file says how by hand" 1 "sudo rm -rf $folder/BlueboxSound.driver; sudo killall coreaudiod" yes
made=$plain

hdiutil create -quiet -size 3m -fs HFS+ -volname "Full disk" "$work/disk.dmg" && hdiutil attach -quiet -nobrowse -mountpoint "$work/disk" "$work/disk.dmg" && disk=$work/disk
fill() { dd if=/dev/zero of="$disk/filled" bs=4k 2>/dev/null; dd if=/dev/zero of="$disk/filled-2" bs=512 2>/dev/null; }
where=$disk; fresh; run; is "a small disk with room" 0 "It works." yes
fill; run undo; is "undo on a full disk" 0 "Everything is as before." no
[ "$(df "$disk" | awk 'NR == 2 { print $4 }')" -lt 700 ] || wrong "the disk was not full"
fill; export TRY_NOTES=$state/notes; run; is "a start on a full disk" 1 "Nothing was added. Everything is as before." no
export TRY_NOTES=$disk/other; run; is "a full disk without room for the notes" 1 "Is the disk full? Nothing was changed." no
where=''

fresh; unset TRY_SUDO; run; is "half a pretend run is refused" 64 "needs its own folder" no
for real_ in /Library/Audio/Plug-Ins/HAL /Library/Audio/Plug-Ins/HAL/ /System/Volumes/Data/Library/Audio/Plug-Ins/HAL "$work/../../../Library" here; do
  fresh; export TRY_FOLDER=$real_; run; is "a pretend run never gets $(basename "$real_")" 64 "needs its own folder" no
done
fresh; run else; is "another word" 64 "Use it like this" no
fresh; unset TRY_SUDO TRY_TOOL TRY_FOLDER; sed 's|owner=(sudo .*|owner=(false)|' "$made/try.sh" >"$place/try.sh"
grep -q 'owner=(false)' "$place/try.sh" && out=$("$place/try.sh" 2>&1 </dev/null); code=$?; is "without a Terminal window it does nothing" 1 "Only the owner of this Mac" no

[ "$real" = "$(realMac)" ] || wrong "the real Mac was touched"
[ "$failed" = 0 ] && echo "all of it passed"
exit "$failed"
