// spec/cloud/free.md, "Story: Try one real call before I pay"
import fs from "node:fs";
import path from "node:path";
import { IPHONE_WORDS } from "@bluebox/phone";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { writeCallNote } from "../src/call-note.ts";
import { FREE_CALL_OVER_OUTCOME, NOBODY_PICKED_UP_OUTCOME, THEY_HUNG_UP_OUTCOME, TROUBLE_OUTCOME, ensureLiveCallRecord } from "../src/context.ts";
import { MARK_AS_FREE, freeNoteIn, sayWhatWasNotSaidYet } from "../src/free-call.ts";
import { describeCallEnds } from "../src/home-calls.ts";
import { connectHosted, needHostedAccess } from "../src/hosted.ts";
import { openHostedCall, openHostedTalk, pickVoice } from "../src/hosted-call.ts";
import { createHostedVoiceClient } from "../src/hosted-voice-client.ts";
import { withBlueboxStore } from "../src/index.ts";
import { fingerprintOfThisMac } from "../src/this-mac.ts";
import { NUMBER, person, withHostedDir } from "./call-rig.ts";
import { READY_VOICES, type FakeCloud } from "./cloud-rig.ts";
import { onOwnPage } from "./page-rig.ts";

const SAID = ["Luigi's, hello?", "Seven is full. I have 7:30."] as const;
const GOOD = "ENDING: got it\nSENTENCE: Friday at 7:30.\nPROOF: I have 7:30";
const A_MACHINE = "ENDING: nobody picked up\nSENTENCE: Only their voicemail answered.\nPROOF:";

function isNew(cloud: FakeCloud): void {
  cloud.plan = null;
  cloud.left = 0;
  cloud.freeCall = { answer: "ItIsThere", tries_left: 3 };
  cloud.voices = [...cloud.voices, ...READY_VOICES];
}

describe('this Mac and its free call (spec/cloud/free.md, "Story: Try one real call before I pay")', () => {
  test('the number of this Mac stays on it, and only its fingerprint goes along with the key (spec/cloud/free.md, "Story: Try one real call before I pay")', async () => {
    await withHostedDir(async (dir, cloud) => {
      const print = fingerprintOfThisMac(dir);
      const kept = path.join(dir, "this-mac");
      const number = fs.readFileSync(kept, "utf8").trim();
      expect([print, fingerprintOfThisMac(dir)]).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/), print]);
      expect([number.length >= 40, number.includes(print), fs.statSync(kept).mode & 0o777]).toEqual([true, false, 0o600]);
      const service = connectHosted(needHostedAccess(dir));
      await service.voices();
      service.close();
      expect(cloud.asks.map(({ mac }) => mac)).toEqual([print]);
      expect(fs.readFileSync(path.join(dir, "cloud-key.json"), "utf8")).not.toContain("mac");
    });
  });

  test('a new account may call without a plan, and a ready voice speaks although an own one is there (spec/cloud/free.md, "Story: Try one real call before I pay")', async () => {
    await withHostedDir(async (dir, cloud) => {
      isNew(cloud);
      await onOwnPage(dir, person(true).ask, async (page) => {
        const key = async () => (await page.ask("GET", "key")).body;
        expect(await key()).toMatchObject({ voice: "Skylar", left: null, problem: null, freeCall: { answer: "ItIsThere", triesLeft: 3 } });
        for (const [answer, problem] of [["ItIsUsedUp", "NO_PLAN"], ["TheTriesAreUsed", "NO_PLAN"], ["NoFreeCalls", "NO_PLAN"], ["UsedUpForToday", "FREE_LIMIT"], ["TooManyAtOnce", "FREE_BUSY"]] as const) {
          cloud.freeCall = { answer, tries_left: 0 };
          expect(await key(), answer).toMatchObject({ problem, freeCall: { answer } });
        }
        cloud.plan = "Bluebox";
        cloud.left = 9_000_000;
        expect(await key()).toMatchObject({ voice: "Me", left: 9_000_000, problem: null, freeCall: null });
      });
    });
  });

  test('before a free call its goodbye is there as sound, and a person with a plan does not pay for that line (spec/call/quick.md, "Story: Answer at once, and only when they are done")', async () => {
    await withHostedDir(async (dir, cloud) => {
      const open = () => openHostedCall({ dataDir: dir, voiceId: "", callerName: "Rose", goodbyes: [], begin: () => Promise.resolve({ callerName: "Rose", words: "Hi, I'm calling for Rose. Is it open?", asks: true }) });
      const spoken = () => cloud.of("/tts/bytes").map(({ text }) => text);
      const paid = await open();
      paid.close();
      expect([paid.isFree, spoken().some((text) => text.includes("Thank you for your time"))]).toEqual([false, false]);
      isNew(cloud);
      const free = await open();
      free.close();
      expect([free.isFree, free.voiceId, spoken().some((text) => text.includes("Thank you for your time"))]).toEqual([true, "ready_skylar", true]);
    });
  });
});

describe('when the free call is over (spec/cloud/free.md, "Story: Try one real call before I pay")', () => {
  test.each([
    ["they talked", THEY_HUNG_UP_OUTCOME, SAID, GOOD, true],
    ["the three minutes were over", FREE_CALL_OVER_OUTCOME, SAID, GOOD, true],
    ["only a machine answered", THEY_HUNG_UP_OUTCOME, ["Please leave a message."], A_MACHINE, false],
    ["nobody picked up", NOBODY_PICKED_UP_OUTCOME, [], "", false],
    ["the iPhone was not there", IPHONE_WORDS.NotReached, [], "", false],
    ["our service broke", `${TROUBLE_OUTCOME}: it did not answer`, SAID, GOOD, false],
  ] as const)('%s: the service hears whether somebody was reached (spec/cloud/free.md, "Story: Try one real call before I pay")', async (_, outcome, theirs, note, reached) => {
    await withHostedDir((dir, cloud) =>
      withBlueboxStore(dir, async (store) => {
        isNew(cloud);
        cloud.note = () => note;
        const call = { callId: "call-1", destination: NUMBER, voiceId: "voice", mode: "MacContinuity", objective: "Ask for a table.", transport: "mac-continuity" } as const;
        await ensureLiveCallRecord(store, { ...call, status: "CallLive" });
        for (const text of theirs) await Effect.runPromise(store.recordCallTurn({ callId: call.callId, speaker: "TurnCaller", text }));
        await ensureLiveCallRecord(store, { ...call, status: "CallCompleted", outcome, ended: true });
        const write = () => writeCallNote({ store, callId: call.callId, access: () => needHostedAccess(dir) });
        await write();
        expect(cloud.reports).toEqual([]);
        await Effect.runPromise(store.noteOnCall(call.callId, MARK_AS_FREE));
        await write();
        expect(cloud.reports).toEqual([reached]);
        const record = await Effect.runPromise(store.getCallRecord(call.callId));
        expect(record === undefined ? null : freeNoteIn(record)).toEqual({ wasUsed: reached, triesLeft: reached ? 0 : 2 });
        if (outcome === FREE_CALL_OVER_OUTCOME) expect(describeCallEnds(await Effect.runPromise(store.listCalls(9)), [])).toEqual({ "call-1": "FreeCallOver" });
      }),
    );
  });

  test('a word about the call that did not get through is said again before anything else, and only once (spec/cloud/free.md, "Story: Try one real call before I pay")', async () => {
    await withHostedDir(async (dir, cloud) => {
      isNew(cloud);
      cloud.note = () => GOOD;
      cloud.refuse = (route) => (route === "/v1/free-call/over" ? "SILENT" : undefined);
      await onOwnPage(dir, person(true).ask, async ({ store, ask }) => {
        const call = { callId: "call-1", destination: NUMBER, voiceId: "voice", mode: "MacContinuity", objective: "Ask for a table.", transport: "mac-continuity" } as const;
        await ensureLiveCallRecord(store, { ...call, status: "CallLive" });
        await Effect.runPromise(store.noteOnCall(call.callId, MARK_AS_FREE));
        await Effect.runPromise(store.recordCallTurn({ callId: call.callId, speaker: "TurnCaller", text: SAID[0] }));
        await sayWhatWasNotSaidYet(store);
        expect(cloud.of("/v1/free-call/over")).toEqual([]);
        await ensureLiveCallRecord(store, { ...call, status: "CallCompleted", outcome: `${TROUBLE_OUTCOME}: it did not answer`, ended: true });
        await writeCallNote({ store, callId: call.callId, access: () => needHostedAccess(dir) });
        expect([cloud.of("/v1/free-call/over").length, cloud.reports]).toEqual([1, []]);
        cloud.refuse = () => undefined;
        const before = cloud.asks.length;
        await ask("GET", "key");
        expect([cloud.asks[before]?.route, cloud.reports]).toEqual(["/v1/free-call/over", [false]]);
        await ask("GET", "key");
        expect(cloud.reports).toEqual([false]);
        const record = await Effect.runPromise(store.getCallRecord(call.callId));
        expect(record === undefined ? null : freeNoteIn(record)).toEqual({ wasUsed: false, triesLeft: 2 });
      });
    });
  }, 30_000);

  test('talking at home, and speech for another program, never touch the free call (spec/cloud/free.md, "Story: Try one real call before I pay")', async () => {
    await withHostedDir(async (dir, cloud) => {
      isNew(cloud);
      const talk = await openHostedTalk(needHostedAccess(dir), "");
      await talk.hear(Buffer.from("When do you open"));
      talk.close();
      const client = createHostedVoiceClient({ dataDir: dir });
      await Effect.runPromise(client.listVoices());
      expect(cloud.asks.map(({ route }) => route)).toEqual(["/v1/voices", "/v1/audio/transcriptions", "/v1/voices"]);
      expect(cloud.asks.map(({ mac }) => mac)).toEqual(["", "", ""]);
    });
  });

  test('a voice that needs a plan is picked only when there is no other (spec/core/home.md, "Story: Pick who speaks for me and see what I have left")', () => {
    const voice = (id: string, kind: "own" | "ready") => ({ id, name: id, kind, language: "en", createdAt: 1, line: "" });
    const [own, ready] = [{ ...voice("own", "own"), needsPlan: true }, voice("ready", "ready")] as const;
    expect([pickVoice([own, ready], "", "own").id, pickVoice([own], "").id, pickVoice([voice("own", "own"), ready], "").id]).toEqual(["ready", "own", "own"]);
  });
});
