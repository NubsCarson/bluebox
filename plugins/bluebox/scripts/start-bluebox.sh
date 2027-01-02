#!/bin/sh
# Starts the Bluebox that is installed on this Mac, and nothing else. It downloads nothing.
if [ -x ~/.local/bin/bluebox ]; then
  exec ~/.local/bin/bluebox mcp --stdio --actor "$1"
fi
if command -v bluebox >/dev/null 2>&1; then
  exec bluebox mcp --stdio --actor "$1"
fi
if [ -x /Applications/Bluebox.app/Contents/Resources/bluebox ]; then
  exec /Applications/Bluebox.app/Contents/Resources/bluebox mcp --stdio --actor "$1"
fi
echo "Bluebox is not installed on this computer yet. How to install it: https://blueboxphone.com/get" >&2
exit 1
