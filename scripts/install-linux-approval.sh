#!/bin/sh
set -eu

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
FROM=$HERE/../packaging/linux
HELPER=/usr/libexec/bluebox-approve
ACTIONS=/usr/share/polkit-1/actions
POLICY=$ACTIONS/ai.bluebox.approve.policy

say() { printf '%s\n' "$*"; }
stop() {
  printf 'The approval window was not installed: %s\n' "$*" >&2
  exit 1
}

[ "$(uname -s)" = Linux ] || stop "this step is only for Linux."
[ -f "$FROM/bluebox-approve" ] || stop "$FROM/bluebox-approve is missing."
[ -f "$FROM/ai.bluebox.approve.policy" ] || stop "$FROM/ai.bluebox.approve.policy is missing."
command -v pkexec >/dev/null 2>&1 || stop "polkit (pkexec) is not installed. Install your system's polkit package first."
[ -d "$ACTIONS" ] || stop "$ACTIONS does not exist, so polkit is not set up the usual way on this system."

if [ "$(id -u)" -eq 0 ]; then
  as_root() { "$@"; }
else
  command -v sudo >/dev/null 2>&1 || stop "sudo is not installed. Run this script as root."
  say "Two files are copied into system folders, so sudo may ask for a password."
  as_root() { sudo "$@"; }
fi

as_root install -d -o root -g root -m 0755 /usr/libexec
as_root install -o root -g root -m 0755 "$FROM/bluebox-approve" "$HELPER"
as_root install -o root -g root -m 0644 "$FROM/ai.bluebox.approve.policy" "$POLICY"

say "Installed $HELPER (owner root, mode 0755): it does nothing and only gives the window something to approve."
say "Installed $POLICY (owner root, mode 0644): it makes the desktop ask for your own password every time."
if command -v pkaction >/dev/null 2>&1 && pkaction --action-id ai.bluebox.approve >/dev/null 2>&1; then
  say "polkit knows the action ai.bluebox.approve. Bluebox can now ask for your yes in the desktop's password window."
else
  say "polkit does not list the action ai.bluebox.approve yet. Sign out and in again, then run: pkaction --action-id ai.bluebox.approve"
fi
