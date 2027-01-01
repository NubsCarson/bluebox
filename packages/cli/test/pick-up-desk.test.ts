// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { withBlueboxStore } from "../src/index.ts";
import { createPastCalls } from "../src/past-calls.ts";
import { deskAtWork } from "../src/pick-up/desk.ts";
import { until, withDataDir } from "./call-rig.ts";
import { pause } from "./harness.ts";
import { brainForCallers } from "./pick-up-brain.ts";
import { withRingingMac } from "./pick-up-rig.ts";

const CHILD = path.join(import.meta.dirname, "pick-up-child.ts");

test('in the background it waits on, one desk for one folder, takes a hidden caller, and "off" ends it (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  await withRingingMac(async (mac) => {
    const program = async (...args: readonly string[]) => {
      const { stdout } = await promisify(execFile)(process.execPath, [CHILD, "pick-up", ...args, "--json", "--data-dir", mac.dir], { env: process.env });
      return (JSON.parse(stdout) as { readonly data: Readonly<Record<string, unknown>> }).data;
    };
    mac.cloud.note = () => "WHO: unknown\nWHAT: says the boat is ready.\nWRONG NUMBER: no\nURGENT: no";
    mac.cloud.reply = brainForCallers((heard) => (heard.includes("all") ? { act: "BYE" } : { thing: "the boat" }));
    expect(await program()).toMatchObject({ isOn: false, isWaitingForCalls: false, contacts: "AllRingThrough", rings: 3 });
    expect(await program("on", "--rings", "1", "--until", "5 minutes", "--tell", "I'm back at 3")).toMatchObject({ isOn: true, isWaitingForCalls: true, voiceId: "ready_skylar", mayTell: ["I'm back at 3"] });
    await until(() => deskAtWork(mac.dir) !== undefined, 20_000);
    const first = deskAtWork(mac.dir);
    expect(await program("on", "--rings", "1", "--until", "5 minutes", "--ring-through", "Mom, Sam")).toMatchObject({ isOn: true, contacts: "SomeRingThrough", names: ["Mom", "Sam"], mayTell: ["I'm back at 3"] });
    await pause(1_500);
    expect(deskAtWork(mac.dir)).toBe(first);
    await expect(program("watch")).rejects.toMatchObject({ stdout: expect.stringContaining("waiting for calls already") as string });

    mac.somebodyCalls("No Caller ID", "Hidden");
    await until(() => mac.spoken().length > 0, 30_000);
    await pause(800);
    await mac.says("Tell him the boat is ready.");
    await until(() => mac.spoken().length > 2, 10_000);
    await pause(1_500);
    await mac.says("No, that's all.");
    await until(() => mac.steps().includes("mic Room Mic"), 30_000);
    expect(mac.steps()).toEqual(["mic BlackHole 2ch", "answer pressed", "end pressed", "mic Room Mic"]);
    let messages: unknown;
    for (let look = 0; look < 20 && !JSON.stringify(messages ?? "").includes("boat"); look += 1) {
      await pause(300);
      ({ messages } = await program("messages"));
    }
    expect(messages).toMatchObject([{ from: "No Caller ID", isRunning: false, isUrgent: false, line: "No Caller ID says the boat is ready." }]);
    await withBlueboxStore(mac.dir, async (store) => {
      const nothing = () => undefined;
      const past = createPastCalls({ store, errands: () => [], end: () => Promise.resolve(), forgotten: nothing, allForgotten: () => Promise.resolve() });
      const page = await past.answer("GET", "calls", { search: "boat" });
      expect(page).toMatchObject({ ok: true, gives: { calls: [{ name: "No Caller ID", ending: "GotIt", answer: "No Caller ID says the boat is ready." }] } });
      const [record] = await Effect.runPromise(store.listAllCalls());
      expect(await Effect.runPromise(store.forgetCall(record?.callId ?? ""))).toBe(true);
    });
    expect(await program("messages")).toEqual({ messages: [] });
    expect(await program("off")).toMatchObject({ isOn: false, until: null });
    await until(() => deskAtWork(mac.dir) === undefined, 15_000);
    expect(deskAtWork(mac.dir)).toBeUndefined();
  });
}, 180_000);

test('it says that it picks up only when it really sees who calls, and "off" counts also while its helper keeps dying (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  await withRingingMac(async (mac) => {
    const program = (...args: readonly string[]) => promisify(execFile)(process.execPath, [CHILD, "pick-up", ...args, "--json", "--data-dir", mac.dir], { env: process.env }).then(({ stdout }) => (JSON.parse(stdout) as { readonly data: Readonly<Record<string, unknown>> }).data);
    mac.set("helper-dies", "");
    await expect(program("on")).rejects.toMatchObject({ stdout: expect.stringContaining("so your phone just rings") as string });
    expect(deskAtWork(mac.dir)).toBeUndefined();
    expect(await program("status")).toMatchObject({ isOn: false, isWaitingForCalls: false });
    mac.set("helper-dies", undefined);
    expect(await program("on")).toMatchObject({ isOn: true, isWaitingForCalls: true });
    mac.set("helper-dies", "");
    await program("off");
    await until(() => deskAtWork(mac.dir) === undefined, 15_000);
    expect(deskAtWork(mac.dir)).toBeUndefined();
  });
}, 120_000);

test('a desk that ends in the very moment when somebody looks is simply not there (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  await withDataDir(async (dir) => {
    const mark = path.join(dir, "pick-up.pid");
    const comesAndGoes = `const fs = require("node:fs"); for (const end = Date.now() + 3000; Date.now() < end; ) { fs.writeFileSync(${JSON.stringify(mark)}, ${JSON.stringify(String(process.pid))}); fs.rmSync(${JSON.stringify(mark)}); }`;
    const desk = spawn(process.execPath, ["-e", comesAndGoes], { stdio: "ignore" });
    let hasEnded = false;
    desk.once("exit", () => {
      hasEnded = true;
    });
    const seen = new Set<number | undefined>();
    while (!hasEnded) {
      for (let look = 0; look < 2_000; look += 1) seen.add(deskAtWork(dir));
      await pause(1);
    }
    expect([...seen].filter((pid) => pid !== undefined)).toEqual([process.pid]);
    expect(seen).toContain(undefined);
  });
}, 30_000);

test('an old mark of a desk that is long gone stops nobody, and a desk that was replaced ends by itself (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  await withRingingMac(async (mac) => {
    const mark = path.join(mac.dir, "pick-up.pid");
    fs.writeFileSync(mark, `${String(process.pid)}\n`);
    expect(deskAtWork(mac.dir)).toBe(process.pid);
    const longAgo = new Date(Date.now() - 60_000);
    fs.utimesSync(mark, longAgo, longAgo);
    expect(deskAtWork(mac.dir)).toBeUndefined();
    const desk = await mac.waiting();
    expect(deskAtWork(mac.dir)).toBe(process.pid);
    fs.writeFileSync(mark, `${String(process.ppid)}\n`);
    await until(() => desk.seen().includes("waiting for calls already"), 10_000);
    expect(desk.seen()).toContain("waiting for calls already");
    expect(fs.readFileSync(mark, "utf8").trim()).toBe(String(process.ppid));
    await desk.end();
  });
}, 60_000);
