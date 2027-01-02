#!/bin/sh
# spec/core/agents.md, "Story: Have my AI agent make calls for me / One small package for each agent, and the same words for all of them"
set -eu
cd "$(dirname "$0")/.."
out=${1:-$PWD/dist/agents}
later=wait-for-the-hosted-server
work=$(mktemp -d "${TMPDIR:-/tmp}/bluebox-agents.XXXXXX")
trap 'rm -rf "$work"' EXIT
export TZ=UTC LC_ALL=C

pack() (
  rm -f "$out/$2"
  cd "$work/$1"
  find . -name .DS_Store -exec rm {} +
  find . -type f -exec chmod 644 {} +
  find . -name '*.sh' -exec chmod 755 {} +
  find . -exec touch -t 202701010000 {} +
  find . -type f | sed 's|^\./||' | sort | zip -q -X -0 "$out/$2" -@
)

mkdir -p "$out/$later" "$work/desktop/server"

cp -R plugins/bluebox "$work/gemini"
pack gemini darwin.arm64.bluebox.zip

cp plugins/bluebox-desktop/manifest.json plugins/bluebox/LICENSE plugins/bluebox/assets/icon.png "$work/desktop/"
cp plugins/bluebox/scripts/start-bluebox.sh "$work/desktop/server/"
pack desktop bluebox.mcpb

cp -R plugins/bluebox-chatgpt "$work/chatgpt"
mkdir "$work/chatgpt/assets"
cp plugins/bluebox/assets/icon.png "$work/chatgpt/assets/"
pack chatgpt "$later/bluebox-chatgpt.zip"

number=$(shasum -a 256 "$out/bluebox.mcpb" | cut -d ' ' -f 1)
if ! grep -q "\"fileSha256\": \"$number\"" server.json; then
  echo "server.json names another bluebox.mcpb. Put this number there as fileSha256: $number" >&2
  exit 1
fi
echo "Nothing was published. For the release on GitHub, next to the Mac app:"
echo "  $out/darwin.arm64.bluebox.zip"
echo "  $out/bluebox.mcpb"
echo "For ChatGPT, and not before https://app.blueboxphone.com/mcp/openai answers and its calls work:"
echo "  $out/$later/bluebox-chatgpt.zip"
