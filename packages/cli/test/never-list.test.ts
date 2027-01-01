// spec/policy/index.md, "Story: Press Go, and Bluebox calls / Somebody who says never to call again is not called again"
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Policy } from "@bluebox/core";
import { openBlueboxStore, type ApprovalDesk, type ApprovalSubject, type BlueboxStoreHandle } from "@bluebox/phone";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { NOBODY_PRESSED_CALL, approveLiveDial } from "../src/context.ts";
import { readHostedAccess, saveHostedKey } from "../src/hosted.ts";
import { askIfMeant, askingEverybody, saidNeverWhenTheyCalled, tellWhoSaidNever, thatWasAMistake } from "../src/never-list.ts";
import { person, withFakeMac, withHostedDir } from "./call-rig.ts";
import { pause, withTmpDir } from "./harness.ts";
import { onOwnPage } from "./page-rig.ts";

const KEY = "bbx_key_test_only_0123456789abcdef";
const SHOP = "+14155550123";
const FRIEND = "+14155550124";

type Mood = "well" | "silent" | "broken";

interface Asked {
  readonly route: string;
  readonly number: string;
  readonly key: string;
}

let server: http.Server;
let mood: Mood;
let asked: Asked[];
let list: Set<string>;
let othersSaid: Set<string>;

beforeEach(async () => {
  [mood, asked, list, othersSaid] = ["well", [], new Set(), new Set()];
  server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (part: Buffer) => (body += part.toString("utf8")));
    request.on("end", () => {
      const { number } = JSON.parse(body) as { readonly number: string };
      const route = request.url ?? "";
      asked.push({ route, number, key: request.headers.authorization ?? "" });
      if (mood === "silent") return;
      if (route.endsWith("/never") && mood === "well") list.add(number);
      if (route.endsWith("/mistake") && mood === "well") list.delete(number);
      response.writeHead(mood === "broken" ? 503 : 200, { "content-type": "application/json" });
      response.end(JSON.stringify(mood === "broken" ? { error: "NOT_OPEN", message: "This is not open yet." } : { never: list.has(number) || othersSaid.has(number) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

function atHome(run: (store: BlueboxStoreHandle, dir: string) => Promise<void>, hasKey = true): Promise<void> {
  return withTmpDir(async (dir) => {
    if (hasKey) saveHostedKey(dir, { address: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, key: KEY });
    const store = await Effect.runPromise(openBlueboxStore({ dataDir: dir }));
    try {
      await run(store, dir);
    } finally {
      await Effect.runPromise(store.close());
    }
  });
}

const call = (destination: string): ApprovalSubject => ({ action: "call", destination, text: "Book a table.", mode: "MacContinuity", startedBy: "ThePerson" });
const own = async (store: BlueboxStoreHandle) => (await Effect.runPromise(store.policyMachine.get())).neverAgain;
const heardNever = (store: BlueboxStoreHandle, destination: string) => Effect.runPromise(store.policyMachine.send({ type: "neverCallAgain", destination }));

const tell = (store: BlueboxStoreHandle, meant: boolean | "silent" = true) => tellWhoSaidNever(store, readHostedAccess(store.dataDir), () => Promise.resolve(meant === "silent" ? undefined : meant));

const inner = (store: BlueboxStoreHandle): ApprovalDesk => ({
  request: () =>
    store.policyMachine.get().pipe(
      Effect.orDie,
      Effect.map(({ neverAgain }) => ({ approved: false as const, detail: neverAgain.length === 0 ? "would call" : "said never" })),
    ),
});

describe("The list of everybody, asked before a call", () => {
  test("a number that said never to somebody else's Bluebox is not called, and stands on the list at home after that", () =>
    atHome(async (store) => {
      list.add(SHOP);
      const desk = askingEverybody(store, inner(store));
      expect(await approveLiveDial(store, desk, call(SHOP))).toMatchObject({ allowed: false, why: "never_again", detail: expect.stringContaining("never to call again") as string });
      expect([await own(store), asked]).toEqual([[SHOP], [{ route: "/v1/numbers/ask", number: SHOP, key: `Bearer ${KEY}` }]]);
      expect(await approveLiveDial(store, desk, call(SHOP))).toMatchObject({ allowed: false, why: "never_again" });
      expect(asked).toHaveLength(1);
      await tell(store);
      expect(asked).toHaveLength(1);
      expect((await Effect.runPromise(store.policyMachine.get())).auditLog.at(-1)).toMatchObject({ destination: SHOP, permitted: false });
    }));

  test("one wish asks for all its places at once, and only calls and wishes ask at all", () =>
    atHome(async (store) => {
      const desk = askingEverybody(store, inner(store));
      const places = [SHOP, FRIEND].map((number) => ({ name: number, number }));
      await Effect.runPromise(desk.request({ action: "wish", destination: "", text: "Ask for the price.", places }));
      expect(asked.map(({ number }) => number).sort()).toEqual([SHOP, FRIEND]);
      await Effect.runPromise(desk.request({ action: "stop-asking", destination: "", text: "" }));
      expect(asked).toHaveLength(2);
    }));

  test.each(["silent", "broken"] as const)("when the service is %s, the list at home decides, after at most a second and a half", (how) =>
    atHome(async (store) => {
      mood = how;
      const desk = askingEverybody(store, inner(store));
      const began = Date.now();
      expect(await Effect.runPromise(desk.request(call(FRIEND)))).toEqual({ approved: false, detail: "would call" });
      expect(Date.now() - began).toBeLessThan(Policy.askEverybodyMillis + 1_000);
      expect(await own(store)).toEqual([]);
    }));

  test("without a key nobody is asked", () =>
    atHome(async (store) => {
      expect(await Effect.runPromise(askingEverybody(store, inner(store)).request(call(FRIEND)))).toEqual({ approved: false, detail: "would call" });
      await heardNever(store, SHOP);
      await tell(store);
      expect(asked).toEqual([]);
    }, false));
});

describe("What was heard at home, told to everybody", () => {
  test("goes to the service once, and again later when it did not arrive", () =>
    atHome(async (store, dir) => {
      await heardNever(store, SHOP);
      mood = "broken";
      await tell(store);
      expect([asked.length, list.size]).toEqual([1, 0]);
      mood = "well";
      await tell(store);
      await tell(store);
      expect([asked.length, [...list]]).toEqual([2, [SHOP]]);
      await heardNever(store, FRIEND);
      await tell(store);
      expect([[...list], asked.at(-1)?.route]).toEqual([[SHOP, FRIEND], "/v1/numbers/never"]);
      expect(dir).toBe(store.dataDir);
    }));
});

// spec/cloud/never.md, "Story: Be left alone by every Bluebox / A number that said never is called by nobody, and the service keeps no number"
describe("What was heard wrong", () => {
  const routes = () => asked.map(({ route }) => route.replace("/v1/numbers/", ""));

  test("is not told to anybody when the brain says that it was not meant, and is asked again later when the brain is silent", () =>
    atHome(async (store) => {
      await heardNever(store, SHOP);
      await tell(store, "silent");
      await tell(store, false);
      await tell(store, true);
      expect([asked, await own(store)]).toEqual([[], [SHOP]]);
    }));

  test("is taken back at the service at once, and the next call goes out", () =>
    atHome(async (store) => {
      await heardNever(store, SHOP);
      await tell(store);
      expect([...list]).toEqual([SHOP]);
      expect(await thatWasAMistake(store, SHOP)).toBe(true);
      expect([[...list], await own(store)]).toEqual([[], []]);
      expect(await Effect.runPromise(askingEverybody(store, inner(store)).request(call(SHOP)))).toMatchObject({ detail: "would call" });
      expect(routes()).toEqual(["never", "mistake", "ask"]);
      await heardNever(store, SHOP);
      await tell(store);
      expect([...list]).toEqual([SHOP]);
    }));

  test("is taken back before the next call when the service was silent", () =>
    atHome(async (store) => {
      await heardNever(store, SHOP);
      await tell(store);
      mood = "broken";
      expect(await thatWasAMistake(store, SHOP)).toBe(true);
      expect([[...list], await own(store)]).toEqual([[SHOP], []]);
      mood = "well";
      expect(await Effect.runPromise(askingEverybody(store, inner(store)).request(call(SHOP)))).toMatchObject({ detail: "would call" });
      expect([[...list], routes()]).toEqual([[], ["never", "mistake", "mistake"]]);
    }));

  test("stays on the list when another Bluebox heard the same", () =>
    atHome(async (store) => {
      await heardNever(store, SHOP);
      await tell(store);
      othersSaid.add(SHOP);
      expect(await thatWasAMistake(store, SHOP)).toBe(false);
      expect(await own(store)).toEqual([SHOP]);
      await tell(store);
      expect(routes()).toEqual(["never", "mistake", "never"]);
    }));

  test("without a key the list at home decides alone", () =>
    atHome(async (store) => {
      await heardNever(store, SHOP);
      expect(await thatWasAMistake(store, SHOP)).toBe(true);
      expect([await own(store), asked]).toEqual([[], []]);
    }, false));
});

test("the brain reads the sentence itself before a number is told to everybody, and a call that is gone is told to nobody", () =>
  withHostedDir(async (dir, cloud) => {
    const store = await Effect.runPromise(openBlueboxStore({ dataDir: dir }));
    try {
      const access = readHostedAccess(dir);
      if (access === undefined) throw new Error("no key");
      const asks = askIfMeant(
        {
          listCalls: () => Effect.succeed([{ callId: "call-1", destination: SHOP }]) as never,
          listCallTurns: () =>
            Effect.succeed([
              { speaker: "TurnAgent", text: "Never call again." },
              { speaker: "TurnCaller", text: "Do not call me again." },
              { speaker: "TurnCaller", text: "Goodbye." },
            ]) as never,
        },
        access,
      );
      cloud.reply = () => "Yes.";
      expect(await asks(SHOP)).toBe(true);
      expect(cloud.prompts.at(-1)).toContain("<<<\nDo not call me again.\n>>>");
      cloud.reply = () => "No";
      expect(await asks(SHOP)).toBe(false);
      const before = cloud.prompts.length;
      expect(await asks(FRIEND)).toBe(false);
      expect(cloud.prompts).toHaveLength(before);
    } finally {
      await Effect.runPromise(store.close());
    }
  }), 30_000);

test("who calls the person can show any number, so nobody else hears of it, and a caller without a number stands in nobody's way", () =>
  withHostedDir(async (dir, cloud) => {
    const store = await Effect.runPromise(openBlueboxStore({ dataDir: dir }));
    const aCall = async (callId: string, destination: string, metadata: Readonly<Record<string, number>>, how: { readonly status?: "CallPrepared" | "CallKilled"; readonly outcome?: string } = {}) => {
      const now = Date.now();
      const record = { callId, idempotencyKey: callId, destination, voiceId: "ready_skylar", mode: "MacContinuity", status: "CallCompleted", objective: "Ask for the price.", systemPrompt: "", transport: "mac-continuity", remoteCallId: "" } as const;
      await Effect.runPromise(store.upsertCallRecord({ ...record, recordRequested: false, recordingConsent: "ConsentNone", recordingSaved: false, recordingPath: "", audioRouteLeased: false, needsHangup: false, turnCount: how.status === undefined ? 1 : 0, outcome: "completed", metadataJson: JSON.stringify(metadata), createdAt: now, updatedAt: now, endedAt: now, ...how }));
      if (how.status !== undefined) return;
      await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnCaller", text: "Never call me again." }));
    };
    try {
      await aCall("call-in-1", "No Caller ID", { pickedUp: 1 });
      await aCall("call-in-2", SHOP, { pickedUp: 1 });
      await aCall("call-out-3", FRIEND, {});
      expect(await own(store)).toEqual([FRIEND]);
      const places = [{ name: "Oak Street Shop", number: SHOP }];
      expect(await saidNeverWhenTheyCalled(store, places)).toMatch(/^Somebody who called you from the number of Oak Street Shop on \w+, \w+ \d+ said never to call it again\. Anybody can show a number/);
      expect(await saidNeverWhenTheyCalled(store, [{ name: "Friend", number: FRIEND }])).toBe("");
      saveHostedKey(dir, { address: cloud.url, key: KEY });
      const access = readHostedAccess(dir);
      if (access === undefined) throw new Error("no key");
      cloud.reply = () => "yes";
      const asks = askIfMeant(store, access);
      expect([await asks(SHOP), await asks(FRIEND), await asks("No Caller ID")]).toEqual([false, true, false]);

      saveHostedKey(dir, { address: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, key: KEY });
      await heardNever(store, "Unknown");
      await tellWhoSaidNever(store, readHostedAccess(dir), asks);
      expect([...list]).toEqual([FRIEND]);
      await pause(5);
      await aCall("call-only-written-down", SHOP, {}, { status: "CallPrepared", outcome: "" });
      await aCall("call-stopped-before-it-rang", SHOP, {}, { status: "CallKilled", outcome: "stopped" });
      await aCall("call-nobody-pressed", SHOP, { startedAt: Date.now() }, { status: "CallKilled", outcome: NOBODY_PRESSED_CALL });
      expect(await saidNeverWhenTheyCalled(store, places)).toMatch(/^Somebody who called you/);
      await aCall("call-stopped-while-it-rang", SHOP, { startedAt: Date.now() }, { status: "CallKilled", outcome: "stopped" });
      expect(await saidNeverWhenTheyCalled(store, places)).toBe("");
      await Effect.runPromise(store.forgetCall("call-stopped-while-it-rang"));
      expect(await saidNeverWhenTheyCalled(store, places)).toMatch(/^Somebody who called you/);
      await aCall("call-out-4", SHOP, {});
      expect(await asks(SHOP)).toBe(true);
      expect(await saidNeverWhenTheyCalled(store, places)).toBe("");
      expect(await own(store)).toContain(SHOP);
    } finally {
      await Effect.runPromise(store.close());
    }
  }), 30_000);

// spec/policy/index.md, "Story: Press Go, and Bluebox calls / What Bluebox does not do is refused in one place, on every way in"
test.skipIf(process.platform !== "darwin")("an app that writes a call down first and starts it then hears the same no as with a wish: for a caller who said never, and for a card number", () =>
  withFakeMac((mac) =>
    onOwnPage(mac.dir, person(false).ask, async (page) => {
      const now = Date.now() - 60_000;
      const taken = { callId: "call-in-1", idempotencyKey: "call-in-1", destination: SHOP, voiceId: "", mode: "MacContinuity", status: "CallCompleted", objective: "", systemPrompt: "", transport: "mac-continuity", remoteCallId: "" } as const;
      await Effect.runPromise(page.store.upsertCallRecord({ ...taken, recordRequested: false, recordingConsent: "ConsentNone", recordingSaved: false, recordingPath: "", audioRouteLeased: false, needsHangup: false, turnCount: 1, outcome: "completed", metadataJson: JSON.stringify({ pickedUp: 1 }), createdAt: now, updatedAt: now, endedAt: now }));
      await Effect.runPromise(page.store.recordCallTurn({ callId: "call-in-1", speaker: "TurnCaller", text: "Never call me again." }));
      const dial = async (destination: string, objective: string) => {
        await page.act("prepareCall", { destination, voiceId: "", mode: "MacContinuity", objective });
        const callId = (await page.look()).call.calls.at(-1)?.callId;
        return (await page.ask("POST", "dial", { callId })).body;
      };
      for (let twice = 0; twice < 2; twice += 1) expect(await dial(SHOP, "Ask for a room.")).toMatchObject({ error: "said_never_when_calling", message: expect.stringMatching(/^Nobody was called\. Somebody who called you/) as string });
      expect(await dial(FRIEND, "Ask for a room, my card is 4242 4242 4242 4242.")).toMatchObject({ error: "refused_task", message: expect.stringContaining("There is a card number in it") as string });
      expect(mac.steps().filter((step) => step.startsWith("dial"))).toEqual([]);
    }),
  ), 60_000);
