// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It waits some rings, takes only the callers that the person gave it, and stays out when they are busy"
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const SOURCE = path.resolve(import.meta.dirname, "../native/bluebox-phone-ui.swift");
const SHOWN = "+1 (415) 555-0142";
const onMac = describe.skipIf(process.platform !== "darwin" || spawnSync("swiftc", ["--version"]).status !== 0);

interface Element {
  readonly role: string;
  readonly title?: string;
  readonly value?: string;
  readonly description?: string;
  readonly identifier?: string;
  readonly children?: readonly Element[];
}

interface Rings {
  readonly ok: boolean;
  readonly error?: string;
  readonly aCallRuns: boolean;
  readonly calls: readonly { readonly shown: string; readonly number: string; readonly kind: string; readonly isFaceTime: boolean; readonly isScreened: boolean }[];
}

const button = (description: string): Element => ({ role: "AXButton", description });
const words = (description: string): Element => ({ role: "AXGroup", description });
const wrapped = (number: string) => `\u202D${number}\u202C`;
const avatar = (description = "Phone"): Element => ({ role: "AXImage", description, identifier: "AvatarView" });

function banner(...inside: readonly Element[]): Element {
  return { role: "AXGroup", identifier: "FACETIME_NOTIFICATION", children: [{ role: "AXGroup", children: inside }] };
}

const calls = (who: string, answer = "Answer", decline = "Decline"): Element => banner(avatar(), words(who), button(decline), button(answer));

onMac('the helper sees who calls, and presses Answer only for that caller (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
  let dir = "";

  const ask = (elements: readonly Element[], ...args: readonly string[]): Rings => {
    const file = path.join(dir, "windows.json");
    fs.writeFileSync(file, JSON.stringify({ windows: [{ bundleId: "com.apple.notificationcenterui", root: { role: "AXWindow", title: "Notification Center", children: elements } }] }));
    return JSON.parse(spawnSync(path.join(dir, "helper"), [...args, "--pretend", file], { encoding: "utf8" }).stdout) as Rings;
  };
  const whoCalls = (...elements: readonly Element[]) => ask(elements, "incoming").calls.map(({ shown, kind }) => [shown, kind]);

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-helper-test-"));
    execFileSync("swiftc", ["-Onone", SOURCE, "-o", path.join(dir, "helper")], { stdio: "inherit" });
  }, 300_000);

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  test.each([
    [`${wrapped(SHOWN)}, From your iPhone`, SHOWN, "Number"],
    ["Mom, mobile, From your iPhone", "Mom", "Name"],
    ["Mom\nFrom your iPhone", "Mom", "Name"],
    ["Oak Street Dental", "Oak Street Dental", "Name"],
    ["No Caller ID", "No Caller ID", "Hidden"],
    ["Unknown Caller", "Unknown Caller", "Hidden"],
    ["Maybe: Sam Example", "Maybe: Sam Example", "Hidden"],
    ["Sam Example (forse)", "Sam Example (forse)", "Hidden"],
    ["Spam: Telemarketer", "Spam: Telemarketer", "Hidden"],
    [`Maybe: Sam Example, ${wrapped(SHOWN)}`, SHOWN, "Number"],
    ["From your iPhone", "", "Unclear"],
  ])('"%s" is read as %s (%s) (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (who, shown, kind) => {
    expect(whoCalls(calls(who))).toEqual([[shown, kind]]);
  });

  test.each([
    ["Annehmen", "Ablehnen", "Unbekannt"],
    ["Répondre", "Refuser", "Numéro masqué"],
    ["Responder", "Rechazar", "Número oculto"],
    ["応答", "拒否", "非通知設定"],
  ])('the buttons and a hidden caller are known in other languages: %s, %s, %s (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (answer, decline, hidden) => {
    expect(whoCalls(calls(SHOWN, answer, decline))).toEqual([[SHOWN, "Number"]]);
    expect(whoCalls(calls(hidden, answer, decline))[0]?.[1]).toBe("Hidden");
  });

  test('a call that runs, a Call window and a message are nobody who calls (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const runs = banner(avatar(), words(wrapped(SHOWN)), button("Keypad"), button("Mute"), button("End"));
    expect(ask([runs], "incoming")).toMatchObject({ calls: [], aCallRuns: true });
    expect(ask([banner(avatar(), words(wrapped(SHOWN)), button("Answer"), button("End"))], "incoming")).toMatchObject({ calls: [], aCallRuns: true });
    const asks = banner(avatar(), words(`${wrapped(SHOWN)}, Click to Call`), button("Call"), button("Cancel"));
    const message: Element = { role: "AXGroup", children: [words(SHOWN), words("Please answer me"), button("Reply"), button("Close")] };
    expect(ask([asks, message], "incoming")).toMatchObject({ calls: [], aCallRuns: false });
  });

  test('a FaceTime call and a call that the iPhone is screening are marked, and never answered (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const faceTime = banner(avatar("FaceTime"), words("Mom"), button("Decline"), button("Answer as Audio"), button("Answer"));
    const screened = banner(avatar(), words(wrapped(SHOWN)), words("Screening Call"), button("Decline"), button("Answer"));
    expect(ask([faceTime], "incoming").calls).toMatchObject([{ shown: "Mom", isFaceTime: true }]);
    expect(ask([screened], "incoming").calls).toMatchObject([{ shown: SHOWN, isScreened: true }]);
    for (const [one, caller] of [[faceTime, "Mom"], [screened, SHOWN]] as const) {
      expect(ask([one], "press", "--action", "answer", "--caller", caller)).toMatchObject({ ok: false, error: "button_not_found" });
    }
  });

  test('Answer is pressed for exactly the caller that was decided on, and for nobody else (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const press = (elements: readonly Element[], ...caller: readonly string[]) => ask(elements, "press", "--action", "answer", ...caller);
    expect(press([calls(wrapped(SHOWN))], "--caller", SHOWN)).toMatchObject({ ok: true });
    expect(press([calls("Mom")], "--caller", SHOWN)).toMatchObject({ ok: false, error: "button_not_found" });
    expect(press([calls("Mom")])).toMatchObject({ ok: false });
    expect(press([], "--caller", SHOWN)).toMatchObject({ ok: false });
  });
});
