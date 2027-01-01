// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An AI agent switches it on when the person says so, and only then"
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { PickUpView } from "@bluebox/core";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { whatCameOut } from "../src/errand.ts";
import { withBlueboxStore } from "../src/index.ts";
import { lastTimeWith } from "../src/last-time.ts";
import { deskAtWork } from "../src/pick-up/desk.ts";
import { pickUpForAnAgent } from "../src/pick-up/for-agents.ts";
import { until } from "./call-rig.ts";
import { pause } from "./harness.ts";
import { withRingingMac, type RingingMac } from "./pick-up-rig.ts";
import { withStranger } from "./stranger.ts";

const THE_DENTIST = "+14155550142";

function asks(mac: RingingMac, asked: Readonly<Record<string, unknown>>) {
  return withBlueboxStore(mac.dir, (store) => pickUpForAnAgent(store, asked));
}

test('an agent reads who called, hands a running talk over, and what a caller said never counts as the last time Bluebox called there (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  await withRingingMac(async (mac) => {
    mac.cloud.note = () => "WHO: Anna from Oak Street Dental\nWHAT: wants to move your cleaning to Tuesday at 10.\nWRONG NUMBER: no\nURGENT: no";
    const nobody = { ok: false, error: "nobody_on_the_line" };
    expect(await asks(mac, { change: "look" })).toMatchObject({ ok: true, gives: { isOn: false, messages: [] } });
    expect(await asks(mac, { change: "take_over" })).toMatchObject(nobody);
    fs.rmSync(path.join(mac.dir, "caller-name"), { force: true });
    expect(await asks(mac, { change: "on" })).toMatchObject({ ok: false, error: "no_name", message: expect.stringContaining("again with name") as string });
    expect(await asks(mac, { change: "on", name: "Dave", mayTell: ["The safe code is 4821"] })).toMatchObject({ ok: false, error: "wrong_use" });
    const { plan } = mac.cloud;
    mac.cloud.plan = null;
    expect(await asks(mac, { change: "on", name: "Dave" })).toMatchObject({ ok: false, error: "NO_PLAN" });
    mac.cloud.plan = plan;

    const desk = await mac.waiting();
    mac.somebodyCalls();
    await until(() => mac.spoken().length > 0, 20_000);
    await pause(800);
    await mac.says("This is Anna from Oak Street Dental, we have to move the cleaning to Tuesday at ten.");
    await pause(1_000);
    expect(await asks(mac, { change: "look" })).toMatchObject({ ok: true, gives: { isOn: true, messages: [{ from: THE_DENTIST, isRunning: true }] } });
    expect(await asks(mac, { change: "take_over" })).toMatchObject({ ok: true });
    await until(() => mac.microphone() === "Room Mic", 10_000);
    expect(mac.has("on-call")).toBe(true);
    mac.set("on-call", undefined);
    await until(() => desk.seen().includes("Anna from Oak Street Dental wants"), 20_000);
    expect(await asks(mac, { change: "off" })).toMatchObject({ ok: true, gives: { isOn: false, messages: [{ isRunning: false, line: "Anna from Oak Street Dental wants to move your cleaning to Tuesday at 10." }] } });
    await desk.end();

    await withBlueboxStore(mac.dir, async (store) => {
      const look = () => lastTimeWith(store, THE_DENTIST, Date.now(), (record) => ({ ...whatCameOut(record), answer: whatCameOut(record).answer ?? "" }));
      expect(await look()).toBeUndefined();
      const [record] = await Effect.runPromise(store.listAllCalls());
      await Effect.runPromise(store.noteOnCall(record?.callId ?? "", { pickedUp: 0 }));
      expect(await look()).toMatchObject({ note: expect.stringMatching(/^Anna from Oak Street Dental wants to move your cleaning to Tuesday/) as string });
    });
  });
}, 120_000);

test('"pick up for me until 5" works as one tool in an agent, and "off" is enough to end it (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  await withStranger(async (stranger) => {
    const { bluebox, dir } = stranger;
    const desk = () => deskAtWork(path.join(dir, "bluebox"));
    const use = async (asked: Readonly<Record<string, unknown>>, tool = "pick_up") => {
      const { stdout } = await promisify(execFile)(bluebox, ["do", tool, JSON.stringify(asked)], { encoding: "utf8" }).catch((cause: unknown) => ({ stdout: (cause as { readonly stderr: string }).stderr.replace(/^error: /, "") }));
      return JSON.parse(stdout) as Partial<PickUpView> & { readonly says?: string; readonly next?: string; readonly error?: string; readonly message?: string };
    };
    expect(await use({ change: "look" })).toMatchObject({ isOn: false, says: "Bluebox does not pick up. Your phone just rings." });
    expect((await use({ change: "on" })).message).toContain("do this again with name");
    expect((await use({ change: "on", name: "Ann" })).message).toContain("setup_next");
    for (const waits of [30, 30]) await use({ waitSeconds: waits }, "setup_next");
    await use({ iPhoneIsOn: true }, "setup_next");
    const on = await use({ change: "on", until: "2 hours", ringThrough: ["Mom"], mayTell: ["I'm back at 3"] });
    expect(on).toMatchObject({ isOn: true, messages: [] });
    expect(on.says).toMatch(/^Bluebox picks up until .+, after 3 rings\. Mom rings through\..*"I'm back at 3"$/);
    const first = desk();
    expect(first).toBeDefined();
    process.kill(first ?? 0, "SIGKILL");
    await expect.poll(desk).toBeUndefined();
    expect(await use({ change: "look" })).toMatchObject({ isOn: true });
    const second = desk();
    expect(second).toBeDefined();
    process.kill(second ?? 0, "SIGKILL");
    await stranger.restart();
    await expect.poll(desk, { timeout: 30_000 }).toBeDefined();
    expect(await use({ change: "off" })).toMatchObject({ isOn: false, next: "Tell the person in a few words that their phone just rings again." });
    await expect.poll(desk, { timeout: 20_000 }).toBeUndefined();
  });
}, 120_000);
