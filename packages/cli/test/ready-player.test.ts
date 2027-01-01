// spec/call/quick.md, "Story: Answer at once, and only when they are done / Where the time before an answer went stands in the log of the call"
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { createTurnTimes } from "../src/live-times.ts";
import { REPO_ROOT, withTmpDir } from "./harness.ts";

const STORY = 'spec/call/quick.md, "Story: Answer at once, and only when they are done"';
const python = spawnSync("python3", ["-c", "import numpy, sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
const START_TAKES = 0.9;

const HELPER = (log: string) => `#!${python}
import os, sys, time
def note(what):
    with open(${JSON.stringify(log)}, "a") as file:
        file.write(f"{what} {os.getpid()} {time.time()}\\n")
note("asked")
time.sleep(${String(START_TAKES)})
note("ready")
if sys.stdin.buffer.read(4):
    note("sounds")
while sys.stdin.buffer.read(4096):
    time.sleep(0.01)
note("over")
`;

const TALK = (helper: string) => `
import base64, threading, time
from pathlib import Path
import numpy as np
import bluebox_bridge as b
players = b.FarEndPlayers(Path(${JSON.stringify(helper)}), "BlackHole 2ch", 48000)
stop = threading.Event()
speaker = b.BridgeSpeaker(call_id="call-1", sample_rate=48000, tail_ms=20, open_place=lambda hush: b.FarEndPlace(players.take(), 48000, hush), other_side_talks=lambda: False, speaking=lambda _: None, stop=stop)
def say(name, seconds):
    sound = base64.b64encode((np.full(int(24000 * seconds), 0.3) * 32767).astype("<i2").tobytes()).decode()
    print("order", name, time.time(), flush=True)
    speaker.take({"type": "speak", "id": name, "text": name, "rate": 24000})
    speaker.take({"type": "sound", "id": name, "pcm": sound})
    speaker.take({"type": "said", "id": name})
time.sleep(${String(START_TAKES + 1)})
say("one", 0.3)
time.sleep(${String(START_TAKES + 1.5)})
say("two", 5)
time.sleep(0.7)
speaker.take({"type": "hush"})
time.sleep(${String(START_TAKES + 1)})
say("three", 0.3)
time.sleep(1.5)
speaker.close()
players.close()
print("closed", players.ready, flush=True)
`;

describe.skipIf(python === "")(`the player of the phone line is ready before it is needed (${STORY})`, () => {
  test("every answer is heard at once although a player needs a second to start, a stop ends only the one that plays, and none is left behind", async () => {
    await withTmpDir(async (dir) => {
      const log = path.join(dir, "players");
      const helper = path.join(dir, "helper");
      fs.writeFileSync(helper, HELPER(log), { mode: 0o755 });
      const { stdout } = await promisify(execFile)(python, ["-c", TALK(helper)], {
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: [path.join(REPO_ROOT, "packages/voice/test/fake-sound-card"), path.join(REPO_ROOT, "packages/voice/native")].join(":") },
      });
      const notes = fs.readFileSync(log, "utf8").trim().split("\n").map((line) => line.split(" "));
      const at = (what: string) => notes.filter(([kind]) => kind === what).map(([, pid = "", when = ""]) => ({ pid, when: Number(when) }));
      const orders = [...stdout.matchAll(/^order \w+ (\S+)$/gm)].map(([, when]) => Number(when));
      const sounds = at("sounds");
      expect(sounds).toHaveLength(3);
      for (const [turn, { when }] of sounds.entries()) expect(when - (orders[turn] ?? 0)).toBeLessThan(START_TAKES / 2);
      expect(new Set(sounds.map(({ pid }) => pid)).size).toBe(3);
      expect(at("over").map(({ pid }) => pid)).toEqual([sounds[0]?.pid, sounds[2]?.pid]);
      expect(at("asked")).toHaveLength(4);
      expect(stdout).toContain("closed None");
      const kinds = [...stdout.matchAll(/"type": ?"(\w+)"/g)].map(([, kind]) => kind);
      expect(kinds).toEqual(["sounding", "spoke", "sounding", "unsaid", "sounding", "spoke"]);
      for (const { pid } of at("asked")) expect(() => process.kill(Number(pid), 0)).toThrow();
    });
  }, 60_000);
});

test(`the log says how much of the silence the ears, the brain and the voice took (${STORY})`, () => {
  let now = 1000;
  const times = createTurnTimes(() => now);
  const then = (ms: number, what: string) => {
    now += ms;
    times.take(what);
  };
  then(500, "draft");
  then(100, "thrown-away");
  then(200, "draft");
  then(300, "first-words");
  then(50, "done-with-a-draft");
  then(150, "first-sound");
  then(20, "first-words");
  now += 30;
  expect(times.inWords(900)).toBe("");
  times.theyWait();
  expect(times.inWords(900)).toBe("First sound 900 ms after their last word (their turn was over after 700, the brain took 300, the voice 200)");
  times.theyWait();
  expect(times.inWords(0)).toBe("First sound 0 ms after their last word");
  times.theyWait();
  then(10, "done");
  then(40, "sounds");
  expect(times.inWords(Number.POSITIVE_INFINITY)).toBe("First sound 40 ms after their last word (their turn was over after 0)");
  times.theyWait();
  then(10, "done");
  then(400, "first-words");
  then(200, "first-sound");
  expect(times.inWords(1200)).toBe("First sound 1200 ms after their last word (their turn was over after 600, the brain took 400, the voice 200)");
});
