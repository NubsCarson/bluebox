#!/bin/bash
set -euo pipefail

usage() {
  cat <<'END'
bash scripts/try-install.sh             Install this folder, as it stands, into an empty home and look whether an agent can use it.
bash scripts/try-install.sh --branch B  The same with branch B as it is on GitHub. For the last look before the merge.
bash scripts/try-install.sh --released  The same with the line that strangers paste, from the internet. For the day of the release.

Nobody is called, nothing outside of the empty home is changed, and it is removed at the end. BLUEBOX_BRIDGE=no leaves out the part for the Mac.
END
}

root=$(cd "$(dirname "$0")/.." && pwd)
case ${1:-} in
  "") branch= ;;
  --branch) branch=${2:?--branch needs the name of a branch on GitHub} ;;
  --released) branch=main ;;
  *) usage && exit 2 ;;
esac

home=$(mktemp -d "${TMPDIR:-/tmp}/bluebox-try.XXXXXX")
bluebox=$home/.local/bin/bluebox
mkdir "$home.tmp"
in_the_empty_home() {
  env -i HOME="$home" PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=en_US.UTF-8 TMPDIR="$home.tmp" CODEX_CI=1 \
    ${BLUEBOX_BRIDGE:+BLUEBOX_BRIDGE="$BLUEBOX_BRIDGE"} ${source:+BLUEBOX_SOURCE="$source"} "$@"
}
close_it() {
  pid=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$home/.bluebox/relay.json" 2>/dev/null || true)
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; fi
  for _ in $(seq 1 40); do [ -e "$home/.bluebox/relay.json" ] || break; sleep 0.25; done
  chmod -R u+w "$home" "$home.tmp" && rm -rf "$home" "$home.tmp"
}
trap close_it EXIT
fail() {
  printf 'NOT GOOD: %s\n' "$*" >&2
  exit 1
}
# spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely": the stop sign of a Mac lies in the real home folder, whatever HOME says
ask() { in_the_empty_home env VITEST=true BLUEBOX_TEST_STOP_DIR="$home/.bluebox/state" "$bluebox" do "$@" 2>&1 || true; }

mkdir "$home/.codex"
if [ -n "$branch" ]; then
  source=
  [ "$branch" = main ] || source=https://codeload.github.com/NubsCarson/bluebox/tar.gz/refs/heads/$branch
  curl -fsSL "https://raw.githubusercontent.com/NubsCarson/bluebox/$branch/scripts/install.sh" -o "$home/install.sh"
else
  source=file://$home/bluebox.tar.gz
  name=$(basename "$root")
  git -C "$root" ls-files -co --exclude-standard | while read -r file; do if [ -f "$root/$file" ]; then printf '%s/%s\n' "$name" "$file"; fi; done >"$home/files"
  tar -czf "$home/bluebox.tar.gz" -C "$(dirname "$root")" -T "$home/files"
  cp "$root/scripts/install.sh" "$home/install.sh"
fi

started=$(date +%s)
in_the_empty_home sh "$home/install.sh" | tee "$home/said"
printf '\nInstalled in %s seconds.\n' "$(($(date +%s) - started))"
grep -q "Codex has Bluebox from its next start on." "$home/said" || fail "the agent that ran it was not connected"
grep -q "bluebox/bin\|\.local/bin/bluebox" "$home/.codex/config.toml" || fail "nothing stands in the settings of the agent"
[ -f "$home/.agents/skills/bluebox/SKILL.md" ] || fail "the agent did not get the skill"
ask calls_list | grep -q "There are no earlier calls on this Mac." || fail "Bluebox did not wake up by itself: $(ask calls_list)"
ask call_start '{"who":"+19375550111","what":"Ask when they open."}' | grep -q "Nobody was called" || fail "a call without an account gave no plain answer"
step=$(ask setup_next)
# spec/core/agents.md, "Story: Have my AI agent make calls for me / The set-up shows one thing at a time, goes on by itself, and begins where it stopped"
case $(uname -s) in
  Darwin)
    grep -q "do setup_next" "$home/said" || fail "it does not say how an agent goes on"
    printf '%s' "$step" | grep -q '"step": "SignIn"' || [ "${BLUEBOX_BRIDGE:-yes}" = no ] || fail "the set-up does not begin: $step"
    ;;
  *)
    grep -q "An AI agent stops here" "$home/said" && ! grep -q "do setup_next" "$home/said" || fail "it sends an agent on, where nobody can be called"
    for answer in "$step" "$(ask call_start '{"who":"Mom","what":"Ask about Sunday."}')" "$(ask plan_status)" "$(ask voice_list)" "$(ask place_find '{"words":"plumber"}')"; do
      ! printf '%s' "$answer" | grep -q setup_next && printf '%s' "$answer" | grep -q "install.sh | sh" || fail "it leads in a circle on a computer that is not a Mac: $answer"
    done
    printf '%s' "$step" | grep -q "This computer is not a Mac" || fail "it does not say that calls need a Mac: $step"
    ;;
esac

# spec/core/agents.md, "Story: Have my AI agent make calls for me / Whoever wants Bluebox gone gets it gone, and hears what is left"
leave() { in_the_empty_home env VITEST=true BLUEBOX_TEST_STOP_DIR="$home/.bluebox/state" "$bluebox" uninstall "$@" 2>&1 || true; }
said=$(leave)
printf '%s' "$said" | grep -q "Nothing was deleted yet." || fail "it does not say first what goes"
printf '%s' "$said" | grep -q "Then: ~/.local/bin/bluebox uninstall --yes" || fail "it names a command that nobody has: $said"
! printf '%s' "$said" | grep -q "account" || fail "it speaks of an account that nobody has: $said"
[ -x "$bluebox" ] && [ -d "$home/.bluebox" ] || fail "the question alone has deleted something"
gone=$(leave --yes)
printf '%s' "$gone" | grep -q "Bluebox is gone from this computer." || fail "it did not go: $gone"
for place in "$bluebox" "$home/.bluebox" "$home/.local/share/bluebox" "$home/.agents/skills/bluebox"; do
  [ ! -e "$place" ] || fail "it says that it is gone, but $place is still there"
done
! grep -q bluebox "$home/.codex/config.toml" || fail "it still stands in the settings of the agent"
left=$(cd "$home" && find . -type f ! -path ./.codex/config.toml ! -path ./bluebox.tar.gz ! -path ./files ! -path ./install.sh ! -path ./said | sed 's|^\./||' | cut -d / -f 1-3 | sort | uniq -c)
[ -z "$left" ] || fail "it says that it is gone, but this is left of it: $left"
echo "GOOD: a stranger's agent can install Bluebox, go on, and take it off again."
