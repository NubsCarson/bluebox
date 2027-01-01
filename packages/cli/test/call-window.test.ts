// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / The Call window of the Mac is pressed only for the number of this call, and waits no longer than a minute"
import fs from "node:fs";
import path from "node:path";
import { PRESS_CALL } from "@bluebox/core";
import { IPHONE_WORDS } from "@bluebox/phone";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { describeCallLines } from "../src/call-note.ts";
import { whatCameOut } from "../src/errand.ts";
import { withBlueboxStore } from "../src/index.ts";
import { NUMBER, OPENING, cli, latestCall, person, spokenOn, until, withClock, withFakeMac, type FakeMac } from "./call-rig.ts";
import { pause } from "./harness.ts";

const onMac = describe.skipIf(process.platform !== "darwin");

async function shownOn(mac: FakeMac): Promise<readonly string[]> {
  return withBlueboxStore(mac.dir, async (store) =>
    (await Effect.runPromise(store.listCallTurns((await latestCall(store))?.callId ?? ""))).map(({ speaker, text }) => `${speaker}: ${text}`),
  );
}

onMac('the small window in which macOS asks before the iPhone calls (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  test('nobody presses Call: the person reads what to do, and after a minute the window is taken away, the microphone is back and the waiting cost nothing (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withClock((sinceStart) =>
      withFakeMac(async (mac) => {
        mac.set("banner", "yes");
        mac.set("call-hidden", "yes");
        const call = mac.startCall(person(true).ask, "--auto-ui");
        await until(mac.bannerShown, 15_000);
        const askedBefore = mac.cloud.asks.length;
        const read = async () => (await shownOn(mac)).includes(`TurnSystem: ${PRESS_CALL}`);
        for (let look = 0; look < 60 && !(await read()); look += 1) await pause(500);
        expect(await shownOn(mac)).toEqual([`TurnSystem: ${PRESS_CALL}`]);
        const waiting = await withBlueboxStore(mac.dir, latestCall);
        expect(Object.values(describeCallLines(waiting === undefined ? [] : [waiting]))).toEqual([PRESS_CALL]);
        sinceStart(50);
        await pause(1500);
        expect(mac.bannerShown()).toBe(true);
        sinceStart(75);
        expect(await call).toMatchObject({ code: 1, out: expect.stringContaining("Nobody was called, because nobody pressed Call in the small window on your Mac within a minute.") as string });
        expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`, "banner closed", "mic Room Mic"]);
        expect(mac.microphone()).toBe("Room Mic");
        expect(spokenOn(mac)).toEqual([]);
        expect(mac.cloud.asks).toHaveLength(askedBefore);
        const record = await withBlueboxStore(mac.dir, latestCall);
        expect(record).toMatchObject({ status: "CallKilled", outcome: "stopped: nobody pressed Call on this Mac within a minute" });
        expect(record === undefined ? undefined : whatCameOut(record)).toMatchObject({ end: "NotPressed", answer: "Nobody was called, because nobody pressed Call in the small window at the top right of your Mac." });
      }),
    );
  }, 90_000);

  test.each([
    ["says the same as macOS when nothing more is known", {}, "NoDirectLink", []],
    ["is known by the time when Bluebox does not know its words", { "unknown-words": "yes" }, "NoDirectLink", []],
    ["names the VPN when the iPhone is there and nothing gets through", { "iphone-in-wifi": "silent", vpn: "yes" }, "VpnInTheWay", ["asks the Wi-Fi for Anns-iPhone.local", "sends to 192.0.2.77"]],
  ] as const)(
    'a Call window that turns into "Call Failed" a moment after Call was pressed is closed, nobody is called again, and the person reads why: it %s (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")',
    async (_, screen, trouble, looks) => {
      await withFakeMac(async (mac) => {
        mac.set("banner", "yes");
        mac.set("fails-first", "9");
        for (const [setting, value] of Object.entries(screen)) mac.set(setting as Parameters<FakeMac["set"]>[0], value);
        const told = await mac.startCall(person(true).ask, "--auto-ui");
        expect(told).toMatchObject({ code: 1, out: expect.stringContaining(IPHONE_WORDS[trouble]) as string });
        expect(told.out.toLowerCase()).not.toContain("nobody picked up");
        expect(told.out).not.toContain("Anns-iPhone");
        expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`, "call pressed", "failed window closed", ...looks, "mic Room Mic"]);
        expect(await withBlueboxStore(mac.dir, latestCall)).toMatchObject({ status: "CallCompleted", outcome: IPHONE_WORDS[trouble] });
        expect(spokenOn(mac)).toEqual([]);
      });
    },
    60_000,
  );

  test('an alert of the app Phone in the middle of the screen is closed within two seconds, the call is tried once more, and then it goes through (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      mac.set("banner", "yes");
      mac.set("fails-with-alert", "1\nNotReached\n3");
      const call = mac.startCall(person(true).ask, "--auto-ui");
      await until(() => mac.steps().includes("alert"), 30_000);
      expect(await until(() => mac.steps().includes("alert closed"), 10_000)).toBeLessThan(2000);
      await until(mac.onCall, 20_000);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`, "call pressed", "alert", "alert closed", `dial tel:${NUMBER}`, "call pressed"]);
      await until(() => spokenOn(mac).length > 0, 10_000);
      expect(spokenOn(mac)).toEqual([OPENING]);
      mac.hangUpFarSide();
      expect((await call).code).toBe(0);
    });
  }, 90_000);

  test.each([
    ["NotReached", 2],
    ["NoDirectLink", 1],
    ["OnAnotherCall", 1],
    ["OtherAccount", 1],
    ["NotAllowed", 1],
  ] as const)('the alert "%s" ends the call after %i tries with its own sentence, never with "nobody picked up", and nothing of macOS stays on the screen (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async (trouble, dials) => {
    await withFakeMac(async (mac) => {
      mac.set("banner", "yes");
      mac.set("fails-with-alert", `9\n${trouble}\n1`);
      const told = await mac.startCall(person(true).ask, "--auto-ui");
      expect(told).toMatchObject({ code: 1, out: expect.stringContaining(IPHONE_WORDS[trouble]) as string });
      expect(told.out.toLowerCase()).not.toContain("nobody picked up");
      expect(mac.steps().filter((step) => step.startsWith("dial"))).toHaveLength(dials);
      expect(mac.steps().filter((step) => step === "alert closed")).toHaveLength(dials);
      expect(mac.steps().at(-1)).toBe("mic Room Mic");
      expect(fs.existsSync(path.join(mac.dir, "alert-shown"))).toBe(false);
      expect(await withBlueboxStore(mac.dir, latestCall)).toMatchObject({ status: "CallCompleted", outcome: IPHONE_WORDS[trouble] });
      expect(spokenOn(mac)).toEqual([]);
    });
  }, 90_000);

  test('an alert that stood there before is closed before the call and is not taken for this one, and one that comes after a stop is closed as well (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      mac.set("alert-shown", "NotReached");
      const call = mac.startCall(person(true).ask, "--auto-ui");
      await until(mac.onCall, 20_000);
      expect(mac.steps().filter((step) => !step.startsWith("mic"))).toEqual(["alert closed", `dial tel:${NUMBER}`]);
      await until(() => spokenOn(mac).length > 0, 10_000);
      mac.hangUpFarSide();
      expect((await call).code).toBe(0);
    });
    await withFakeMac(async (mac) => {
      mac.set("ringing", "yes");
      const call = mac.startCall(person(true).ask);
      await until(mac.onCall, 20_000);
      await pause(1500);
      const { callId = "" } = (await withBlueboxStore(mac.dir, latestCall)) ?? {};
      await cli(["call", "hangup", callId, "--data-dir", mac.dir]);
      await until(() => mac.steps().at(-1) === "mic Room Mic", 10_000);
      mac.set("alert-shown", "NotReached");
      await call;
      expect(mac.steps().at(-1)).toBe("alert closed");
      expect(await withBlueboxStore(mac.dir, latestCall)).toMatchObject({ status: "CallKilled", outcome: "stopped: stop button" });
    });
  }, 90_000);

  test('for somebody in the contacts the window shows a name and no number: Bluebox looked it up before the call and presses it (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      mac.set("banner", "yes");
      mac.set("contact", JSON.stringify({ ok: true, mayLook: true, withTheNumber: 1, withTheName: 1, name: "Ann Miller" }));
      mac.set("window-shows", "Ann Miller");
      const call = mac.startCall(person(true).ask, "--auto-ui");
      await until(mac.onCall, 20_000);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`, "call pressed"]);
      await until(() => spokenOn(mac).length > 0, 10_000);
      expect(spokenOn(mac)).toEqual([OPENING]);
      mac.hangUpFarSide();
      expect(await call).toMatchObject({ code: 0, out: expect.not.stringContaining("Ann Miller") as string });
    });
  }, 90_000);

  test.each([
    ["two contacts have this name", { withTheNumber: 1, withTheName: 2, name: "Ann Miller" }],
    ["two contacts have this number", { withTheNumber: 2, withTheName: 1, name: "Ann Miller" }],
    ["the window shows somebody else", { withTheNumber: 1, withTheName: 1, name: "Ann" }],
    ["Bluebox may not look", undefined],
  ])('it is not pressed when %s, and the person who presses it makes the call (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async (_, contact) => {
    await withFakeMac(async (mac) => {
      mac.set("banner", "yes");
      mac.set("window-shows", "Ann Miller");
      if (contact !== undefined) mac.set("contact", JSON.stringify({ ok: true, mayLook: true, ...contact }));
      const call = mac.startCall(person(true).ask, "--auto-ui");
      await until(mac.bannerShown, 20_000);
      for (let look = 0; look < 60 && !(await shownOn(mac)).includes(`TurnSystem: ${PRESS_CALL}`); look += 1) await pause(500);
      expect(await shownOn(mac)).toContain(`TurnSystem: ${PRESS_CALL}`);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`]);
      mac.personPressesCall(200);
      await until(() => spokenOn(mac).length > 0, 20_000);
      expect(spokenOn(mac)).toEqual([OPENING]);
      mac.hangUpFarSide();
      expect((await call).code).toBe(0);
    });
  }, 90_000);

  test('a window for another number is not pressed and the person is told, and the right one is pressed when it comes late (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    await withFakeMac(async (mac) => {
      mac.set("banner", "yes");
      mac.set("another-number", "yes");
      const call = mac.startCall(person(true).ask, "--auto-ui");
      await until(mac.bannerShown, 15_000);
      const told = async () => (await shownOn(mac)).some((line) => line.includes("is for another number, so Bluebox did not press it"));
      for (let look = 0; look < 60 && !(await told()); look += 1) await pause(500);
      expect(await told()).toBe(true);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`]);
      mac.set("another-number", undefined);
      await until(mac.onCall, 10_000);
      expect(mac.steps()).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`, "call pressed"]);
      await until(() => spokenOn(mac).length > 0, 10_000);
      expect(spokenOn(mac)).toEqual([OPENING]);
      mac.hangUpFarSide();
      expect((await call).code).toBe(0);
    });
  }, 90_000);
});
