// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / An iPhone that the Mac cannot reach is named, and never counts as somebody who did not pick up"
import { Call } from "@bluebox/core";
import { describe, expect, test } from "vitest";
import { listenForTheFirstRing } from "../src/first-ring.ts";
import { RATE, hiss, holdTune, join, lineTone, madeSpeech, quiet } from "./hold-sounds.ts";

const VOICE = { hertz: 190, pace: 1, seed: 5 };
const USA = lineTone([440, 480], 2000, 4000, 2);
const EUROPE = lineTone([425], 1000, 4000, 2);
const BRITAIN = join(lineTone([400, 450], 400, 200, 2), quiet(2000), lineTone([400, 450], 400, 200, 2), quiet(2000));
const BUSY = lineTone([480, 620], 500, 500, 8);

function hear(sound: Int16Array) {
  let times = 0;
  const ring = listenForTheFirstRing(() => {
    times += 1;
  });
  for (let at = 0; at < sound.length; at += RATE / 20) {
    const piece = Float32Array.from(sound.slice(at, at + RATE / 20), (each) => each / 32_768);
    ring.take({ type: "line", rate: RATE, sound: Buffer.from(piece.buffer).toString("base64") });
  }
  return [ring.wasHeard(), ring.onlyRang(), times];
}

describe('whether the other phone was heard ringing (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  test.each([
    ["nothing at all", quiet(40_000), [false, false, 0]],
    ["a line that only hisses", hiss(20, 3, -62), [false, false, 0]],
    ["a click", join(quiet(2000), lineTone([1000], 60, 20, 1), quiet(4000)), [false, false, 0]],
    ["ringing in America", USA, [true, true, 1]],
    ["ringing in Europe", EUROPE, [true, true, 1]],
    ["two short tones and a pause, as in Britain", BRITAIN, [true, false, 1]],
    ["ringing, and then somebody talks", join(USA, madeSpeech("Hello, this is the front desk, how can I help you today?", VOICE), quiet(1000)), [true, false, 1]],
    ["ringing, and then music", join(EUROPE, holdTune(12)), [true, false, 1]],
    ["a busy line", BUSY, [true, false, 1]],
  ])('%s (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', (_, sound, expected) => {
    expect(hear(sound)).toEqual(expected);
  });

  test('other news of the bridge is no sound (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const ring = listenForTheFirstRing(() => undefined);
    ring.take({});
    expect(ring.canHear()).toBe(false);
    expect([ring.wasHeard(), ring.wasSilent(), Call.whyItIsOver(ring.wasHeard(), false)]).toEqual([false, true, "NoSoundOfTheLine"]);
    for (const event of [{ type: "ready" }, { type: "line" }, { type: "line", rate: 1, sound: "AAAA" }]) ring.take(event);
    expect([ring.canHear(), ring.wasHeard(), ring.wasSilent(), ring.onlyRang()]).toEqual([true, false, true, false]);
  });
});
