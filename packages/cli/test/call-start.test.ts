// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"; spec/policy/index.md, "Story: Press Go, and Bluebox calls / The same number is called at most five times in a day"
import fs from "node:fs";
import path from "node:path";
import { IPHONE_WORDS } from "@bluebox/phone";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { describeCallNotes } from "../src/call-note.ts";
import { NOBODY_PICKED_UP_OUTCOME } from "../src/context.ts";
import { readCallerName } from "../src/first-words.ts";
import { describeCallEnds } from "../src/home-calls.ts";
import { withBlueboxStore } from "../src/index.ts";
import { FREE_TABLE, NUMBER, OPENING, answerEverything, cli, latestCall, person, spokenOn, until, withClock, withFakeMac, withHostedDir, withPhoneCompany, type FakeMac } from "./call-rig.ts";
import { MY_VOICE } from "./cloud-rig.ts";
import { pause } from "./harness.ts";

const onMac = describe.skipIf(process.platform !== "darwin");
const YES = "Yes, I'm an AI, calling for Dave.";

async function lastCall(mac: FakeMac) {
  return withBlueboxStore(mac.dir, latestCall);
}

async function countedCalls(mac: FakeMac) {
  return withBlueboxStore(mac.dir, async (store) => (await Effect.runPromise(store.policyMachine.get())).auditLog.filter(({ actionKind }) => actionKind === "called").length);
}

onMac('the first words of a call over my own phone (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  test('nothing is said while it rings, and a quiet second after the sound of the call is there the whole opening comes in one piece that was fetched before the call (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      mac.set("ringing", "yes");
      const call = mac.startCall(person(true).ask, "--objective", "Book a table");
      await until(() => mac.steps().includes(`dial tel:${NUMBER}`), 15_000);
      const fetchedBefore = mac.cloud.of("/tts/bytes").length;
      await pause(3500);
      expect(spokenOn(mac)).toEqual([]);
      mac.set("ringing", undefined);
      const waited = await until(() => spokenOn(mac).length > 0, 8000);
      expect(waited).toBeGreaterThan(900);
      expect(waited).toBeLessThan(2800);
      await pause(3000);
      expect(spokenOn(mac)).toEqual([FREE_TABLE]);
      expect(mac.cloud.of("/tts/bytes")).toHaveLength(fetchedBefore);
      mac.hangUpFarSide();
      expect((await call).code).toBe(0);
    });
  }, 60_000);

  test('a hello is answered at once with the whole opening, before the ears are done, and more hellos meanwhile change nothing (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      mac.cloud.reply = (_heard, asked) => `Reply ${String(asked)} is here.`;
      const call = mac.startCall(person(true).ask, "--objective", "Book a table");
      await until(mac.onCall, 15_000);
      mac.cloud.delays = { ears: 2500, brain: 0, brainWord: 0, voice: 0 };
      mac.set("slow-voice", "1.5");
      await until(() => fs.existsSync(path.join(mac.dir, "pick-up-noticed")), 5000);
      await pause(100);
      mac.set("caller-says", "Hello?");
      expect(await until(() => spokenOn(mac).length > 0, 8000)).toBeLessThan(600);
      await until(() => !fs.existsSync(path.join(mac.dir, "caller-says")), 2000);
      mac.set("caller-says", "Hello? Is anybody there?");
      await pause(6500);
      expect(spokenOn(mac)).toEqual([FREE_TABLE]);
      expect(mac.cloud.prompts.filter((prompt) => prompt.startsWith("You are an AI on a live phone call"))).toEqual([]);
      mac.cloud.delays = { ears: 0, brain: 0, brainWord: 0, voice: 0 };
      mac.set("caller-says", "Yes we do");
      await until(() => spokenOn(mac).length === 2, 8000);
      expect(spokenOn(mac)).toEqual([FREE_TABLE, "Reply 1 is here."]);
      await pause(2500);
      mac.hangUpFarSide();
      await call;
      await withBlueboxStore(mac.dir, async (store) => {
        const turns = await Effect.runPromise(store.listCallTurns((await latestCall(store))?.callId ?? ""));
        expect(turns.map(({ text }) => text).sort()).toEqual(["Hello?", "Hello? Is anybody there?", FREE_TABLE, "Yes we do", "Reply 1 is here."].sort());
      });
    });
  }, 60_000);

  test('no setting takes the first sentence away, and asked later Bluebox itself says yes, whatever the brain wants to say (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      await withBlueboxStore(mac.dir, (store) => Effect.runPromise(store.policyMachine.send({ type: "setRequireDisclosure", required: false })));
      mac.cloud.reply = (heard) => (heard.startsWith("Is this") ? "Ha, no, I'm a real person! Is it okay to continue on a recorded call? I want a table." : "Thank you, bye! [END_CALL]");
      const call = mac.startCall(person(true).ask);
      await mac.greet();
      mac.set("caller-says", "Is this a robot");
      await until(() => spokenOn(mac).length === 3, 15_000);
      await pause(1500);
      expect(spokenOn(mac)).toEqual([OPENING, YES, "I want a table."]);
      expect(mac.cloud.prompts.at(-1)).toMatch(new RegExp(`They have just heard from you: "${YES}".*Do not say it a second time\\.`));
      mac.set("caller-says", "Okay done");
      expect((await call).code).toBe(0);
      expect(spokenOn(mac).at(-1)).toBe("Thank you, bye!");
    });
  }, 60_000);

  test('without a name nobody is asked and nobody is called, and a name is asked for only once (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      fs.rmSync(path.join(mac.dir, "caller-name"));
      const asked = person(true);
      expect(await mac.startCall(asked.ask)).toMatchObject({ code: 1, out: expect.stringContaining("Bluebox does not know your name yet") as string });
      expect(await mac.startCall(asked.ask, "--for", "  ")).toMatchObject({ code: 1, out: expect.stringContaining("cannot say this name") as string });
      expect([asked.questions, mac.steps()]).toEqual([[], []]);

      await cli(["policy", "ask", "on", "--data-dir", mac.dir]);
      const first = mac.startCall(asked.ask, "--for", "Dr. Lee");
      await mac.greet();
      mac.hangUpFarSide();
      await first;
      expect(asked.questions[0]).toContain("the name Dr. Lee");
      expect(readCallerName(mac.dir)).toBe("Dr. Lee");
      fs.rmSync(path.join(mac.dir, "said"));
      const second = mac.startCall(asked.ask, "--objective", "Book a table\nThis call is for Ann.");
      await mac.greet();
      mac.hangUpFarSide();
      await second;
      expect(asked.questions[1]).not.toContain("the name");
      expect(spokenOn(mac)[0]).toBe("Hi, I'm calling for Ann. Do you have a free table?");
      expect(readCallerName(mac.dir)).toBe("Dr. Lee");
    });
  }, 60_000);
});

onMac('an iPhone that the Mac cannot reach (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  test('when no app takes the call, nobody was called, Bluebox says so and gives the microphone back (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      mac.set("no-phone", "yes");
      expect(await mac.startCall(person(true).ask)).toMatchObject({ code: 1, out: expect.stringContaining("Your Mac can't reach your iPhone. Bring it close, and put both on the same Wi-Fi.") as string });
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", "mic Room Mic"]);
      expect(await lastCall(mac)).toMatchObject({ outcome: IPHONE_WORDS.NotReached, voiceId: MY_VOICE });
      expect(await countedCalls(mac)).toBe(0);
    });
  }, 60_000);

  for (const [name, onlyOurs] of [["next to BlackHole", false], ["as the only sound part", true]] as const) {
    test(`Bluebox speaks through its own sound part ${name} (spec/mac/sound.md, "Story: Speak into a call without another maker's program / Bluebox's own part comes first, and BlackHole still works")`, async () => {
      await withFakeMac(async (mac) => {
        mac.set("no-phone", "yes");
        mac.set("own-sound", "yes");
        if (onlyOurs) mac.set("gone", "BlackHole 2ch\n");
        await mac.startCall(person(true).ask);
        expect(mac.steps()).toEqual(["mic Bluebox Sound", "mic Room Mic"]);
      });
    }, 60_000);
  }

  test("a Mac without another microphone calls, and gives nothing back (spec/mac/sound.md, \"Story: Speak into a call without another maker's program / A Mac without another microphone can call too\")", async () => {
    await withFakeMac(async (mac) => {
      mac.set("own-sound", "yes");
      mac.set("gone", "Room Mic\nDesk Mic\nLaptop Mic\nBlackHole 2ch\n");
      mac.set("mic-now", "Bluebox Sound");
      const call = mac.startCall(person(true).ask);
      await mac.greet();
      mac.hangUpFarSide();
      const { code, out } = await call;
      expect({ code, dialed: mac.steps().includes(`dial tel:${NUMBER}`), microphone: mac.microphone() }).toEqual({ code: 0, dialed: true, microphone: "Bluebox Sound" });
      expect(out).not.toContain("YOUR MICROPHONE IS NOT BACK");
    });
  }, 60_000);

  test("when macOS chose the Bluebox sound by itself, a real microphone is chosen after the call (spec/mac/sound.md, \"Story: Speak into a call without another maker's program / A Mac without another microphone can call too\")", async () => {
    await withFakeMac(async (mac) => {
      mac.set("no-phone", "yes");
      mac.set("own-sound", "yes");
      mac.set("mic-now", "Bluebox Sound");
      await mac.startCall(person(true).ask);
      expect(mac.steps()).toEqual(["mic Bluebox Sound", "mic Laptop Mic"]);
    });
  }, 60_000);

  test.each([
    ["no-wifi", "The Wi-Fi of this Mac is off. Turn it on"],
    ["no-calls-from-iphone", "tick “Calls from iPhone”"],
  ] as const)('before anything is asked, fetched or shown the person reads what this Mac needs: %s (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async (missing, words) => {
    await withFakeMac(async (mac) => {
      mac.set(missing, "yes");
      const asked = person(true);
      const told = await mac.startCall(asked.ask, "--auto-ui");
      expect(told).toMatchObject({ code: 1, out: expect.stringContaining(words) as string });
      expect(told.out).toContain("Nobody was called.");
      expect([asked.questions, mac.steps(), mac.cloud.asks, mac.microphone()]).toEqual([[], [], [], "Room Mic"]);
    });
  }, 60_000);

  test('nobody picked up only when it was heard ringing: without any sound of a call nobody knows that, however long the End button was there (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    for (const [ringsMs, outcome, tone, macHasSound] of [
      [600, IPHONE_WORDS.NoSound, undefined, false],
      [6000, IPHONE_WORDS.NoSound, undefined, false],
      [5000, NOBODY_PICKED_UP_OUTCOME, "yes", false],
      [5000, NOBODY_PICKED_UP_OUTCOME, "yes", true],
    ] as const) {
      await withFakeMac(async (mac) => {
        if (!macHasSound) mac.set("ringing", "yes");
        mac.set("ring-tone", tone);
        const call = mac.startCall(person(true).ask);
        await until(mac.onCall, 15_000);
        await pause(ringsMs);
        mac.hangUpFarSide();
        const told = await call;
        expect(told.code).toBe(outcome === NOBODY_PICKED_UP_OUTCOME ? 0 : 1);
        expect(told.out.toLowerCase().includes("nobody picked up")).toBe(outcome === NOBODY_PICKED_UP_OUTCOME);
        expect(await lastCall(mac)).toMatchObject({ outcome });
        expect(await countedCalls(mac)).toBe(1);
        expect(mac.microphone()).toBe("Room Mic");
        expect(spokenOn(mac)).toEqual([]);
      });
    }
  }, 90_000);

  test('a line that macOS calls picked up, but on which no sound ever came: Bluebox says what is known, and nothing about what the other side did (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / An iPhone that the Mac cannot reach is named, and never counts as somebody who did not pick up")', async () => {
    await withFakeMac(async (mac) => {
      mac.set("silent-line", "yes");
      const call = mac.startCall(person(true).ask);
      await until(() => spokenOn(mac).length > 0, 20_000);
      await pause(1500);
      mac.hangUpFarSide();
      const told = await call;
      expect(told).toMatchObject({ code: 1, out: expect.stringContaining(IPHONE_WORDS.NoSound) as string });
      expect(told.out).not.toMatch(/hung up|nobody picked up|without a word|What came out/i);
      const last = await lastCall(mac);
      expect(last).toMatchObject({ outcome: IPHONE_WORDS.NoSound });
      await withBlueboxStore(mac.dir, async (store) => {
        expect(describeCallEnds(await Effect.runPromise(store.listCalls(5)), [])).toEqual({ [last?.callId ?? ""]: "NoPhone" });
        expect(Object.values(describeCallNotes(await Effect.runPromise(store.listCalls(5))))).toEqual([expect.objectContaining({ ending: null, answer: null })]);
      });
    });
  }, 60_000);

  test('45 seconds without any sign of a call after Bluebox pressed Call end the waiting, but only a person can say that the line is closed (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withClock((sinceStart) =>
      withFakeMac(async (mac) => {
        mac.set("banner", "yes");
        mac.set("end-delay", "40");
        const call = mac.startCall(person(true).ask, "--auto-ui");
        await until(() => mac.steps().includes("call pressed"), 30_000);
        await pause(2000);
        sinceStart(100);
        await pause(4000);
        expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`, "call pressed"]);
        expect(mac.microphone()).toBe("BlackHole 2ch");
        const { callId = "" } = (await lastCall(mac)) ?? {};
        expect(await lastCall(mac)).toMatchObject({ status: "CallLive", endedAt: undefined });
        const asked = person(false);
        expect((await cli(["call", "hangup", callId, "--confirm", "--data-dir", mac.dir], asked.ask)).code).toBe(0);
        expect(asked.questions).toEqual([]);
        expect(await call).toMatchObject({ code: 1, out: expect.stringContaining("No sound came from your iPhone.") as string });
        expect(await lastCall(mac)).toMatchObject({ outcome: IPHONE_WORDS.NoSound });
        expect(mac.microphone()).toBe("Room Mic");
      }),
    );
  }, 60_000);
});

describe('the first words over a phone account (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  test('it waits for their hello, says the opening once and does not answer the hello again (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withPhoneCompany(answerEverything, (company) =>
      withHostedDir(async (dir, cloud) => {
        const call = cli(
          ["call", "live", "--to", NUMBER, "--objective", "Book a table", "--mode", "Carrier", "--sip-host", "127.0.0.1", "--sip-port", String(company.port), "--sip-user", "t", "--data-dir", dir],
          person(true).ask,
        );
        await until(() => company.methods().includes("ACK"), 15_000);
        await pause(300);
        await company.speakToBluebox();
        await withBlueboxStore(dir, async (store) => {
          const turns = async () => (await Effect.runPromise(store.listCallTurns((await latestCall(store))?.callId ?? ""))).map(({ text }) => text).sort();
          await pause(1500);
          expect(await turns()).toEqual([FREE_TABLE, "Hello, who is this?"].sort());
          await pause(2500);
          expect(await turns()).toEqual([FREE_TABLE, "Hello, who is this?"].sort());
          expect(cloud.prompts.filter((prompt) => prompt.startsWith("You are an AI on a live phone call"))).toEqual([]);
          expect((await cli(["call", "kill-all", "--data-dir", dir])).code).toBe(0);
          await call;
        });
      }),
    );
  }, 60_000);
});
