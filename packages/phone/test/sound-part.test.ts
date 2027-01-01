// spec/mac/sound.md, "Story: Speak into a call without another maker's program"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { HELPER_VERSION, audioToGiveBack, createMacContinuityTransport, giveAudioBack, openBlueboxStore, virtualMicrophone } from "../src/index.vibe";

const OURS = "Bluebox Sound";
const BLACKHOLE = "BlackHole 2ch";

function pretendMac(microphones: readonly string[], chosen: string, answersList = true) {
  let now = { input: chosen, output: "Speakers" };
  const said: string[] = [];
  const route = (args: readonly string[]) => {
    if (args[0] === "--list") {
      if (!answersList) return Promise.reject(new Error("no answer"));
      const devices = [...microphones, "Speakers"].map((name) => ({ name, uid: name === "Mac Mic" ? "BuiltInMicrophoneDevice" : name, hasInput: name !== "Speakers", hasOutput: name === "Speakers" }));
      return Promise.resolve(JSON.stringify(devices));
    }
    if (args.length === 2) {
      said.push(args.join(" + "));
      now = { input: args[0] ?? "", output: args[1] ?? "" };
    }
    return Promise.resolve(JSON.stringify(now));
  };
  return { route, said, now: () => now };
}

describe("Bluebox speaks through what is there (spec/mac/sound.md, \"Story: Speak into a call without another maker's program / Bluebox's own part comes first, and BlackHole still works\")", () => {
  test.each([
    [[OURS, BLACKHOLE], OURS],
    [[BLACKHOLE, OURS], OURS],
    [[OURS], OURS],
    [[BLACKHOLE], BLACKHOLE],
    [[], BLACKHOLE],
  ])("%j", async (devices, chosen) => {
    expect(await Effect.runPromise(virtualMicrophone(pretendMac(["Mac Mic", ...devices], "Mac Mic").route))).toBe(chosen);
  });

  test.each([
    [["Mac Mic", OURS, BLACKHOLE], "Mac Mic", OURS, "Mac Mic"],
    [["Mac Mic", BLACKHOLE], "Mac Mic", BLACKHOLE, "Mac Mic"],
    [[OURS], OURS, OURS, OURS],
    [["Mac Mic", OURS], OURS, OURS, "Mac Mic"],
  ])("a prepared call on a Mac with %j takes the right one and gives the right one back", async (microphones, chosen, taken, after) => {
    const mac = pretendMac(microphones, chosen);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-sound-"));
    const store = await Effect.runPromise(openBlueboxStore(dir));
    try {
      const transport = createMacContinuityTransport({
        platformOverride: "darwin",
        binDir: "/opt",
        phoneUi: () => Promise.resolve({ ok: true, trusted: true, version: HELPER_VERSION, buttons: [] }),
        runner: { execFile: async (_file, args) => ({ stdout: await mac.route(args.length === 0 ? ["--json"] : args), stderr: "" }) },
      });
      const context = { callId: "call-1", destination: "+14155550131", voiceId: "voice", objective: "", hangupConfirmed: true, store };
      expect((await Effect.runPromise(transport.arm(context))).activeInput).toBe(taken);
      expect(mac.now().input).toBe(taken);
      expect((await Effect.runPromise(transport.hangup(context))).restoredInput).toBe(after);
      expect(mac.now().input).toBe(after);
    } finally {
      await Effect.runPromise(store.close());
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a Mac without another microphone (spec/mac/sound.md, \"Story: Speak into a call without another maker's program / A Mac without another microphone can call too\")", () => {
  test.each([
    ["only ours is there", [OURS], OURS, OURS, []],
    ["a real one is there and ours was chosen", ["Desk Mic", "Mac Mic", OURS], OURS, "Mac Mic", ["Mac Mic + Speakers"]],
    ["the person had chosen a real one", ["Desk Mic", "Mac Mic", OURS], "Desk Mic", "Desk Mic", ["Desk Mic + Speakers"]],
    ["only another program's microphone is there", [OURS, "Loopback Audio"], OURS, OURS, []],
  ])("%s", async (_name, microphones, chosen, after, said) => {
    const mac = pretendMac(microphones, chosen);
    const before = await Effect.runPromise(audioToGiveBack(mac.route, mac.now(), OURS));
    const given = await Effect.runPromise(giveAudioBack(mac.route, before, OURS));
    expect({ after: given.route.input, problem: given.problem, said: mac.said }).toEqual({ after, problem: "", said });
  });

  test("a Mac that does not list its microphones is not called fine", async () => {
    const mac = pretendMac([], OURS, false);
    expect((await Effect.runPromise(giveAudioBack(mac.route, mac.now(), OURS))).problem).toContain("YOUR MICROPHONE IS NOT BACK");
  });
});
