// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It waits some rings, takes only the callers that the person gave it, and stays out when they are busy"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CallRecord } from "@bluebox/phone";
import { expect, test } from "vitest";
import { VOICE_LINES_FOLDER } from "../src/hosted-call.ts";
import { getReadyForACaller } from "../src/pick-up/desk.ts";
import { countTheRings, forgetTheRings, isForThePerson, mayBeTakenAgain, readWhatRings, ringsToday, talkedWithCallers, watchTheRings, type SeenCaller, type WhatRings } from "../src/pick-up/rings.ts";
import { wishInWords, type PickUpWish } from "../src/pick-up/wish.ts";
import { withDataDir } from "./call-rig.ts";
import { READY_VOICES, withCloud } from "./cloud-rig.ts";

const WISH: PickUpWish = { isOn: true, until: null, rings: 2, contacts: "AllRingThrough", names: [], takesStrangers: true, mayTell: [], voiceId: "" };
const STRANGER: SeenCaller = { shown: "(415) 555-0142", number: "4155550142", kind: "Number", isFaceTime: false, isScreened: false };
const MOM: SeenCaller = { shown: "Mom", number: "", kind: "Name", isFaceTime: false, isScreened: false };
const NOBODY: WhatRings = { calls: [], aCallRuns: false, somebodyTalks: false, isTrusted: true };
const rings = (...calls: readonly SeenCaller[]): WhatRings => ({ ...NOBODY, calls });

function pretendDesk(given: Partial<PickUpWish> = {}) {
  let isBusy = false;
  let wish: PickUpWish = { ...WISH, ...given };
  const watch = watchTheRings({ wish: () => wish, isBusy: () => isBusy, mayBeTaken: () => true });
  let now = 1_000_000;
  const moves: string[] = [];
  return {
    moves,
    busy: (is: boolean) => {
      isBusy = is;
    },
    change: (to: Partial<PickUpWish>) => {
      wish = { ...wish, ...to };
    },
    see: (seen: WhatRings, seconds: number) => {
      for (let at = 0; at < seconds * 5; at += 1) {
        now += 200;
        const news = watch.look(seen, now);
        if (news.kind !== "nothing") moves.push(news.kind === "rings" ? `rings${news.mayBecomeOurs ? "" : ", theirs"}` : news.kind);
      }
    },
  };
}

test.each([
  ["a stranger, as it is at the start", STRANGER, {}, false],
  ["Mom, as it is at the start", MOM, {}, true],
  ["Mom, who is named", MOM, { contacts: "SomeRingThrough", names: ["mom"] }, true],
  ["Mom, when only Sam is named", MOM, { contacts: "SomeRingThrough", names: ["Sam"] }, false],
  ["Mom, when nobody rings through", MOM, { contacts: "NoneRingsThrough" }, false],
  ["Zoë Example, who is named without the dots", { ...MOM, shown: "Zoë Example" }, { contacts: "SomeRingThrough", names: ["Zoe"] }, true],
  ["Tom is not Mom", { ...MOM, shown: "Tommy" }, { contacts: "SomeRingThrough", names: ["Tom"] }, false],
  ["a stranger, when strangers just ring", STRANGER, { takesStrangers: false }, true],
  ["a hidden number", { ...MOM, shown: "No Caller ID", kind: "Hidden" }, {}, false],
  ["somebody whom the banner does not name", { ...MOM, shown: "", kind: "Unclear" }, { contacts: "NoneRingsThrough" }, true],
  ["a FaceTime call", { ...STRANGER, isFaceTime: true }, { contacts: "NoneRingsThrough" }, true],
  ["a call that the iPhone is screening", { ...STRANGER, isScreened: true }, { contacts: "NoneRingsThrough" }, true],
] as const)('%s rings through or is taken as wished (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (_, caller, wish, isTheirs) => {
  expect(isForThePerson(caller, { ...WISH, ...wish })).toBe(isTheirs);
});

test('the person has all their rings, and then Bluebox takes it once (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  const desk = pretendDesk();
  desk.see(rings(STRANGER), 9);
  expect(desk.moves).toEqual(["rings"]);
  desk.see(rings(STRANGER), 5);
  expect(desk.moves).toEqual(["rings", "take-it"]);
  desk.see(NOBODY, 1);
  expect(desk.moves).toEqual(["rings", "take-it", "gone"]);
});

test('a call that the person takes, a second caller, and the next caller each count for themselves (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  const desk = pretendDesk();
  desk.see(rings(STRANGER), 8);
  desk.see({ ...NOBODY, aCallRuns: true }, 5);
  expect(desk.moves).toEqual(["rings", "gone"]);
  desk.see(rings(STRANGER), 8);
  desk.see(rings({ ...STRANGER, shown: "(415) 555-0143", number: "4155550143" }), 9);
  expect(desk.moves).not.toContain("take-it");
  desk.see(rings(STRANGER, MOM), 20);
  expect(desk.moves).not.toContain("take-it");
});

test('a busy person, a meeting on this Mac and a switch that was turned off keep Bluebox out (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  for (const seen of [{ ...rings(STRANGER), aCallRuns: true }, { ...rings(STRANGER), somebodyTalks: true }]) {
    const desk = pretendDesk();
    desk.see(seen, 30);
    expect(desk.moves).toEqual(["rings, theirs"]);
  }
  const talking = pretendDesk();
  talking.busy(true);
  talking.see(rings(STRANGER), 30);
  expect(talking.moves).toEqual(["rings, theirs"]);
  const off = pretendDesk();
  off.see(rings(STRANGER), 9);
  off.change({ isOn: false });
  off.see(rings(STRANGER), 10);
  expect(off.moves).toEqual(["rings"]);
  const over = pretendDesk({ until: 1_009_000 });
  over.see(rings(STRANGER), 30);
  expect(over.moves).toEqual(["rings"]);
});

test('the same caller is taken three times an hour, and nobody runs up the bill (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  const now = 100 * 3_600_000;
  const taken = (minutesAgo: number, destination = "+14155550142", pickedUp = 1) => ({ destination, createdAt: now - minutesAgo * 60_000, metadataJson: JSON.stringify({ pickedUp }) }) as CallRecord;
  expect(mayBeTakenAgain(STRANGER, [taken(5), taken(10)], now)).toBe(true);
  expect(mayBeTakenAgain(STRANGER, [taken(5), taken(10), taken(59)], now)).toBe(false);
  expect(mayBeTakenAgain(STRANGER, [taken(5), taken(10), taken(61)], now)).toBe(true);
  expect(mayBeTakenAgain(STRANGER, [taken(5), taken(10), taken(20, "+14155550142", 0)], now)).toBe(true);
  expect(mayBeTakenAgain(STRANGER, Array.from({ length: 40 }, (_, i) => taken(70 + i, `+1415555${String(1000 + i)}`)), now)).toBe(false);
});

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day"
test('callers together get thirty minutes a day, and then the phone just rings and the person reads why (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day")', () => {
  const now = 100 * 3_600_000;
  const talked = (minutesAgo: number, talkedSeconds: number | undefined, lastedSeconds = 600, pickedUp = 1) =>
    ({ destination: `+1415555${String(1000 + minutesAgo)}`, createdAt: now - minutesAgo * 60_000, endedAt: now - minutesAgo * 60_000 + lastedSeconds * 1000, metadataJson: JSON.stringify({ pickedUp, talkedSeconds }) }) as CallRecord;
  const almost = [talked(100, 600), talked(200, 600), talked(300, 540)];
  expect(talkedWithCallers(almost, now)).toBe(1740);
  expect(mayBeTakenAgain(STRANGER, almost, now)).toBe(true);
  expect(mayBeTakenAgain(STRANGER, [...almost, talked(400, 1)], now)).toBe(false);
  expect(mayBeTakenAgain(STRANGER, [...almost, talked(1441, 600)], now)).toBe(true);
  expect(talkedWithCallers([talked(100, 30, 3_600), talked(200, undefined, 90), talked(300, undefined, 3_600), talked(400, 500, 500, 0)], now)).toBe(30 + 90 + 600);
  expect(wishInWords(WISH, now, 0).join(" ")).toContain("It talks with callers for at most 30 minutes a day, about $2.");
  expect(wishInWords(WISH, now, 61).join(" ")).toContain("2 are used.");
  expect(wishInWords(WISH, now, 1741).join(" ")).toContain("The 30 minutes a day for callers are used up, so your phone just rings for now.");
});

test('who only rings and hangs up cannot empty the plan either: Bluebox gets ready for a hundred rings a day (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day")', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-rings-"));
  let now = 24 * 3_600_000;
  const afterARestart = () => countTheRings(dir, () => now);
  try {
    for (let ring = 0; ring < 100; ring += 1) {
      const rings = afterARestart();
      expect(rings.mayGetReady()).toBe(true);
      rings.gotReady();
      now += 6_000;
    }
    expect(afterARestart().mayGetReady()).toBe(false);
    expect(wishInWords({ ...WISH, until: null }, now, 0, ringsToday(dir, now).length).join(" ")).toContain("It rang 100 times within a day, so your phone just rings for now.");
    now = 48 * 3_600_000;
    expect(afterARestart().mayGetReady()).toBe(true);
    for (let ring = 0; ring < 100; ring += 1) afterARestart().gotReady();
    expect(afterARestart().mayGetReady()).toBe(false);
    forgetTheRings(dir);
    expect(afterARestart().mayGetReady()).toBe(true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('what the helper tells is read, and something else is nobody who calls (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  expect(readWhatRings({ ok: true, trusted: true, calls: [{ shown: "Mom", number: "", kind: "Name", isFaceTime: false, isScreened: false }, 7], aCallRuns: false, somebodyTalks: true })).toEqual({ calls: [MOM], aCallRuns: false, somebodyTalks: true, isTrusted: true });
  expect(readWhatRings({ trusted: false })).toMatchObject({ calls: [], isTrusted: false });
  expect(readWhatRings({ calls: [{ kind: "Odd" }] })?.calls[0]?.kind).toBe("Unclear");
  expect(readWhatRings(undefined)).toBeUndefined();
});

test('switching on fetches the sound of every sentence once, and a ring never waits for more than the most important ones (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / The caller hears first whose phone it is, and whoever asks is told that it is an AI")', async () => {
  await withDataDir((dir) =>
    withCloud(async (cloud) => {
      cloud.give(dir);
      cloud.voices = READY_VOICES;
      const voiceId = READY_VOICES[0]?.id ?? "";
      const fetched = async (itRings: boolean) => {
        const before = cloud.of("/tts/bytes").length;
        (await getReadyForACaller(dir, { name: "Dave", mayTell: [] }, voiceId, itRings)).close();
        return cloud.of("/tts/bytes").length - before;
      };
      const all = await fetched(false);
      expect(all).toBeGreaterThan(50);
      expect(await fetched(true)).toBe(1);
      fs.rmSync(path.join(dir, VOICE_LINES_FOLDER), { recursive: true, force: true });
      const inAHurry = await fetched(true);
      expect(inAHurry).toBeGreaterThan(20);
      expect(inAHurry).toBeLessThan(40);
      expect(await fetched(false)).toBe(all - inAHurry + 1);
    }),
  );
}, 30_000);
