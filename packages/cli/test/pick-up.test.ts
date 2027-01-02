// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import fs from "node:fs";
import path from "node:path";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { withBlueboxStore } from "../src/index.ts";
import { switchOff, switchOn } from "../src/pick-up/switch.ts";
import { readWishToPickUp, saveWishToPickUp } from "../src/pick-up/wish.ts";
import { cli, until } from "./call-rig.ts";
import { pause } from "./harness.ts";
import { brainForCallers } from "./pick-up-brain.ts";
import { STRANGER, takenOn, withRingingMac, type RingingMac } from "./pick-up-rig.ts";

const OPENING = "Hi, this is Dave's phone. What can I do for you?";
const NOTE = "WHO: Anna from Oak Street Dental\nWHAT: wants to move your cleaning to Tuesday at 10.\nWRONG NUMBER: no\nURGENT: no";
const A_TEST = 120_000;

describe('Bluebox picks up on the Mac (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  test('a stranger rings, hears whose phone it is, leaves a message, and the person reads one line (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      mac.cloud.note = () => NOTE;
      mac.cloud.reply = brainForCallers((heard) => (heard.includes("all") ? { act: "BYE" } : { act: "DECIDE", thing: "the cleaning to Tuesday at ten", name: "Anna", call: "-" }));
      const desk = await mac.waiting();
      expect(mac.steps()).toEqual([]);
      const fetched = () => mac.cloud.of("/tts/bytes").filter(({ text }) => text === OPENING).length;
      const before = fetched();
      const rangAt = performance.now();
      mac.somebodyCalls();
      expect(await until(() => fetched() > before, 10_000)).toBeLessThan(4_000);
      expect(mac.steps()).toEqual([]);
      await until(() => mac.has("on-call"), 20_000);
      expect(performance.now() - rangAt).toBeGreaterThan(4_500);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", "answer pressed"]);
      await until(() => mac.spoken().length > 0, 10_000);
      expect(mac.spoken()).toEqual([OPENING]);
      await pause(800);
      await mac.says("This is Anna from Oak Street Dental, we have to move the cleaning to Tuesday at ten.");
      await until(() => mac.spoken().length > 3, 10_000);
      await pause(1_500);
      await mac.says("No, that's all, thanks.");
      await until(() => desk.seen().includes("Anna from Oak Street Dental wants"), 20_000);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", "answer pressed", "end pressed", "mic Room Mic"]);
      const answer = "Hi, Anna. I can't decide that, but I'll tell Dave about the cleaning to Tuesday at ten. Is the number you're calling from a good one to reach you?";
      expect(mac.spoken().join(" ")).toBe(`${OPENING} ${answer} Thanks for calling. Goodbye.`);
      const [call] = await takenOn(mac);
      expect(call).toMatchObject({ destination: "+14155550142", status: "CallCompleted", outcome: "completed", audioRouteLeased: false, needsHangup: false });
      expect(call?.words).toEqual([
        `TurnAgent: ${OPENING}`,
        "TurnCaller: This is Anna from Oak Street Dental, we have to move the cleaning to Tuesday at ten.",
        `TurnAgent: ${answer}`,
        "TurnCaller: No, that's all, thanks.",
        "TurnAgent: Thanks for calling. Goodbye.",
      ]);
      expect((await mac.pickUp("messages")).out).toContain("Anna from Oak Street Dental wants to move your cleaning to Tuesday at 10.");
      expect(mac.cloud.asks.filter((asked) => asked.mac !== "")).toEqual([]);
      await desk.end();
      expect((await mac.pickUp("status")).out).toContain("Bluebox does not pick up. Your phone just rings.");
    });
  }, A_TEST);

  test('it speaks through Bluebox Sound where the Mac has it, and a microphone that was left on it becomes the real one again (spec/mac/sound.md, "Story: Speak into a call without another maker\'s program")', async () => {
    await withRingingMac(async (mac) => {
      mac.set("has-sound-part", "");
      mac.set("mic-now", "Bluebox Sound");
      const desk = await mac.waiting();
      mac.somebodyCalls();
      await until(() => mac.spoken().length > 0, 20_000);
      const borrowed = await withBlueboxStore(mac.dir, (store) => Effect.runPromise(store.readAudioRouteLease()));
      expect(borrowed).toMatchObject({ previousInput: "Room Mic", activeInput: "Bluebox Sound" });
      mac.set("on-call", undefined);
      await until(() => mac.microphone() === "Room Mic", 20_000);
      expect(mac.steps()).toEqual(["mic Bluebox Sound", "answer pressed", "mic Room Mic"]);
      await desk.end();
    });
  }, A_TEST);

  test('whoever the person takes, or who rings through, is left alone, and the microphone is never touched (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      const desk = await mac.waiting();
      mac.somebodyCalls();
      await pause(2_000);
      mac.set("rings", undefined);
      await pause(4_500);
      mac.somebodyCalls("Mom", "Name");
      await pause(7_000);
      expect(desk.seen()).toContain("Mom is calling. This one is yours.");
      mac.set("rings", undefined);
      mac.somebodyCalls(STRANGER, "Number", '"isFaceTime":true,"isScreened":false');
      await pause(6_500);
      mac.set("rings", undefined);
      mac.set("on-call", "");
      mac.somebodyCalls();
      await pause(6_500);
      expect(mac.steps()).toEqual([]);
      expect(mac.microphone()).toBe("Room Mic");
      expect(await takenOn(mac)).toEqual([]);
      mac.set("rings", undefined);
      await desk.end();
    });
  }, A_TEST);

  test('a banner that goes away at the last moment gives the microphone back, and nobody was answered (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      mac.set("goes-away-at-answer", "");
      const desk = await mac.waiting();
      mac.somebodyCalls();
      await until(() => mac.steps().length === 2, 20_000);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", "mic Room Mic"]);
      await until(() => desk.seen().includes("nobody was answered"), 5_000);
      await pause(1_000);
      expect(await takenOn(mac)).toEqual([]);
      expect(mac.spoken()).toEqual([]);
      await desk.end();
    });
  }, A_TEST);

  test.each([
    ["the person says off", (mac: RingingMac) => mac.pickUp("off")],
    ["the person wants this one to ring through", (mac: RingingMac) => mac.pickUp("on", "--rings", "1", "--strangers", "ring")],
    ["a meeting begins on this Mac", (mac: RingingMac) => mac.set("somebody-talks", "")],
  ] as const)('in the seconds in which the sound part starts, %s: nobody is answered, and the microphone is never touched (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async (_, change) => {
    await withRingingMac(async (mac) => {
      const python = path.join(mac.dir, "fake-path/python");
      fs.writeFileSync(python, fs.readFileSync(python, "utf8").replace("exec ", ': > "$D/sound-part-starts"\nwhile [ ! -e "$D/change-is-made" ]; do /bin/sleep 0.05; done\nexec '), { mode: 0o755 });
      const desk = await mac.waiting();
      mac.somebodyCalls();
      await until(() => fs.existsSync(path.join(mac.dir, "sound-part-starts")), 20_000);
      await change(mac);
      fs.writeFileSync(path.join(mac.dir, "change-is-made"), "");
      await until(() => desk.seen().includes("nobody was answered"), 20_000);
      expect(desk.seen()).toContain("Bluebox did not pick up. It was switched off, or you were busy on this Mac, before it could answer.");
      expect(mac.steps()).toEqual([]);
      expect([mac.has("rings"), mac.has("on-call"), mac.microphone()]).toEqual([true, false, "Room Mic"]);
      await pause(1_000);
      expect([mac.spoken(), await takenOn(mac)]).toEqual([[], []]);
      mac.set("rings", undefined);
      await desk.end();
    });
  }, A_TEST);

  // spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day"
  test('strangers together have thirty minutes a day: a talk ends when they are over, and then the phone just rings (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day")', async () => {
    await withRingingMac(async (mac) => {
      const longTalk = { callId: "call-in-before", idempotencyKey: "call-in-before", destination: "+14155550199", voiceId: "", mode: "MacContinuity", status: "CallCompleted", objective: "", systemPrompt: "", transport: "MacContinuity", remoteCallId: "", recordRequested: false, recordingConsent: "ConsentNone", recordingSaved: false, recordingPath: "", audioRouteLeased: false, needsHangup: false, turnCount: 2, outcome: "completed", metadataJson: JSON.stringify({ pickedUp: 1, talkedSeconds: 1_738 }) } as const;
      const before = Date.now() - 7_200_000;
      await withBlueboxStore(mac.dir, (store) => Effect.runPromise(store.upsertCallRecord({ ...longTalk, createdAt: before, updatedAt: before, endedAt: before + 1_740_000 })));
      mac.cloud.reply = brainForCallers(() => ({}));
      const desk = await mac.waiting();
      mac.somebodyCalls();
      await until(() => mac.spoken().length > 0, 20_000);
      const began = performance.now();
      for (let words = 1; mac.has("on-call") && words < 20; words += 1) {
        await mac.says(`And that is point ${String(words)} of my long story.`);
        await pause(5_000);
      }
      expect(performance.now() - began).toBeLessThan(85_000);
      expect(mac.spoken().join(" ")).toContain("I have to hang up now, but I'll pass on what you said. Goodbye.");
      await until(() => desk.seen().includes("The call is over"), 10_000);
      expect((await mac.pickUp("status")).out).toContain("The 30 minutes a day for callers are used up, so your phone just rings for now.");
      const steps = mac.steps().length;
      mac.somebodyCalls("+1 (415) 555-0143");
      await pause(8_000);
      expect(mac.steps()).toHaveLength(steps);
      expect(mac.has("rings")).toBe(true);
      mac.set("rings", undefined);
      await desk.end();
    });
  }, 180_000);

  test('what callers may be told counts for the time it was said for, and next week nobody hears it (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      const notes = async (...asked: readonly string[]) => {
        const switched = await switchOn(mac.dir, { until: asked[0], ...(asked[1] === undefined ? {} : { mayTell: [asked[1]] }) });
        return switched.ok ? switched.wish.mayTell : switched.message;
      };
      expect(await notes("2 hours", "I'm back at 3")).toEqual(["I'm back at 3"]);
      expect(await notes("3 hours")).toEqual(["I'm back at 3"]);
      const wish = readWishToPickUp(mac.dir);
      saveWishToPickUp(mac.dir, { ...wish, until: Date.now() - 1 });
      expect(await notes("2 hours")).toEqual([]);
      expect(await notes("2 hours", "I'm back at 4")).toEqual(["I'm back at 4"]);
      switchOff(mac.dir);
      expect(readWishToPickUp(mac.dir).mayTell).toEqual([]);
      expect(await notes("2 hours")).toEqual([]);
    });
  }, A_TEST);

  test('the person takes over: Bluebox falls silent, the microphone is back and the line stays open (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      mac.cloud.note = () => NOTE;
      const desk = await mac.waiting();
      expect((await mac.pickUp("take")).out).toContain("Bluebox is not talking with anybody right now.");
      mac.somebodyCalls();
      await until(() => mac.spoken().length > 0, 20_000);
      await pause(800);
      await mac.says("It's Anna from Oak Street Dental.");
      await pause(1_500);
      expect((await mac.pickUp("take")).out).toContain("is yours now");
      await until(() => mac.microphone() === "Room Mic", 10_000);
      const saidBefore = mac.spoken().length;
      await pause(2_500);
      expect(mac.has("on-call")).toBe(true);
      expect(mac.spoken()).toHaveLength(saidBefore);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", "answer pressed", "mic Room Mic"]);
      mac.set("on-call", undefined);
      await until(() => desk.seen().includes("Dental said:"), 20_000);
      expect(desk.seen()).toContain("Anna from Oak Street Dental said: “It's Anna from Oak Street Dental.”");
      expect(mac.steps()).not.toContain("end pressed");
      expect((await takenOn(mac))[0]?.words).toContain("TurnSystem: Dave took over.");
      await desk.end();
    });
  }, A_TEST);

  test('switching it off lets a running talk finish, and the next call just rings; a stop ends the talk at once (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      const desk = await mac.waiting();
      mac.somebodyCalls();
      await until(() => mac.spoken().length > 0, 20_000);
      await mac.pickUp("off");
      await pause(2_500);
      expect(mac.has("on-call")).toBe(true);
      await cli(["policy", "stop", "--data-dir", mac.dir]);
      await until(() => !mac.has("on-call"), 10_000);
      expect(mac.steps().slice(0, 3)).toEqual(["mic BlackHole 2ch", "answer pressed", "end pressed"]);
      await desk.end();
      expect(mac.microphone()).toBe("Room Mic");
      expect((await takenOn(mac))[0]).toMatchObject({ status: "CallKilled" });
    });
  }, A_TEST);

  test('when the hosted service does not answer, nobody is picked up and the phone goes on ringing (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      const desk = await mac.waiting();
      mac.cloud.refuse = () => "NO_MONEY";
      mac.somebodyCalls();
      await until(() => desk.seen().includes("Bluebox did not pick up."), 20_000);
      expect(mac.has("rings")).toBe(true);
      expect(mac.steps()).toEqual([]);
      mac.set("rings", undefined);
      await pause(1_000);
      mac.cloud.refuse = () => undefined;
      mac.cloud.plan = null;
      mac.cloud.freeCall = { answer: "ItIsThere", tries_left: 3 };
      const asked = mac.cloud.of("/tts/bytes").length;
      mac.somebodyCalls();
      await until(() => desk.seen().includes("Picking up calls is part of the plan."), 20_000);
      expect(mac.cloud.of("/tts/bytes")).toHaveLength(asked);
      expect(mac.steps()).toEqual([]);
      mac.set("rings", undefined);
      await desk.end();
    });
  }, A_TEST);
});

describe('what "pick-up on" needs (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  test('it is off at the start, and a wrong time, a code in a note and an old helper are refused (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    await withRingingMac(async (mac) => {
      expect((await mac.pickUp()).out).toContain("Bluebox does not pick up.");
      for (const [args, why] of [
        [["--until", "soonish"], "does not understand"],
        [["--rings", "9"], "--rings"],
        [["--tell", "The door code is 4821"], "never tells callers a code"],
        [["--contacts", "some"], "--contacts ring"],
        [["--voice", "Nobody"], 'no voice called "Nobody"'],
      ] as const) {
        const answer = await mac.pickUp("on", ...args);
        expect(answer.code, why).not.toBe(0);
        expect(answer.out).toContain(why);
      }
      const plan = mac.cloud.plan;
      mac.cloud.plan = null;
      expect(await mac.pickUp("on")).toMatchObject({ code: 1, out: expect.stringContaining("Picking up calls is part of the plan.") as string });
      mac.cloud.plan = plan;
      mac.set("old-helper", "");
      expect((await mac.pickUp("on")).code).toBe(1);
      mac.set("old-helper", undefined);
      mac.set("blind", "");
      expect((await mac.pickUp("on")).code).toBe(1);
      expect((await mac.pickUp("status")).out).toContain("Bluebox does not pick up.");
    });
  }, A_TEST);
});
