// spec/core/agents.md, "Story: Have my AI agent make calls for me / The set-up shows one thing at a time, goes on by itself, and begins where it stopped"
import fs from "node:fs";
import path from "node:path";
import { HELPER_VERSION } from "@bluebox/phone";
import { describe, expect, test } from "vitest";
import { createAgentSetUp, hearsAndIsHeard } from "../src/agent-set-up.ts";
import { withTmpDir } from "./harness.ts";

function writeScript(file: string, lines: readonly string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `#!/bin/sh\n${lines.join("\n")}\n`, { mode: 0o755 });
}

describe('set-up retries a busy Mac before asking for a restart (spec/core/agents.md, "Story: Have my AI agent make calls for me")', () => {
  test.skipIf(process.platform !== "darwin")("retries audio device listing once when the first call returns empty", async () => {
    await withTmpDir(async (dir) => {
      const countFile = path.join(dir, "list-count");
      const marker = path.join(dir, "busy-once");
      fs.writeFileSync(marker, "");
      writeScript(path.join(dir, "bin", "bluebox-audio-route"), [
        'if [ "$1" = "--list" ]; then',
        `  echo x >> "${countFile}"`,
        `  if [ -e "${marker}" ]; then`,
        `    /bin/rm "${marker}"`,
        "    exit 1",
        "  fi",
        '  echo \'[{"uid":"BlackHole2ch_UID","name":"BlackHole 2ch","hasInput":true,"hasOutput":true}]\'',
        "  exit 0",
        "fi",
        "exit 0",
      ]);
      writeScript(path.join(dir, "bin", "bluebox-audio-tap"), ['echo \'{"mayHear":"yes"}\'']);
      writeScript(path.join(dir, "bin", "bluebox-phone-ui"), [`echo '{"ok":true,"version":${String(HELPER_VERSION)},"trusted":true,"line":{"callsWithoutIPhone":true}}'`]);

      const setUp = createAgentSetUp({
        dataDir: dir,
        account: () => Promise.resolve({ lastFour: "1234", voice: null, left: 60, problem: null, freeCall: null }),
        signIn: () => ({ address: "https://app.blueboxphone.com", word: "RIVER" }),
        iPhoneIsReady: () => Promise.resolve(true),
        rememberTheIPhone: () => undefined,
      });

      const view = await setUp({});
      expect(view).toMatchObject({ ok: true, gives: { step: "AllIsReady" } });
      expect(fs.readFileSync(countFile, "utf8").trim().split("\n")).toHaveLength(2);

      fs.writeFileSync(marker, "");
      expect(await hearsAndIsHeard(dir)).toEqual({ ok: true, gives: null });
      expect(fs.readFileSync(countFile, "utf8").trim().split("\n")).toHaveLength(4);
    });
  });
});
