// spec/call/hold.md, "Story: Wait on hold and get through a menu / Only phone keys are pressed, at most 12 at a time, and never a number that nobody wrote"
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const SOURCE = path.resolve(import.meta.dirname, "../native/bluebox-phone-ui.swift");
const STORY = 'spec/call/hold.md, "Story: Wait on hold and get through a menu"';
const NUMBER = "+14155550142";
const SHOWN = "+1 (415) 555-0142";
const LETTERS = ["1, \u00A0", "2, ABC", "3, DEF", "4, GHI", "5, JKL", "6, MNO", "7, PQRS", "8, TUV", "9, WXYZ", "*", "0, +", "#"];
const onMac = describe.skipIf(process.platform !== "darwin" || spawnSync("swiftc", ["--version"]).status !== 0);

interface Element {
  readonly role: string;
  readonly title?: string;
  readonly value?: string;
  readonly description?: string;
  readonly identifier?: string;
  readonly leadsTo?: string;
  readonly children?: readonly Element[];
}

interface Words {
  readonly keypad: string;
  readonly end: string;
  readonly back: string;
}

const ENGLISH: Words = { keypad: "Keypad", end: "End", back: "Back" };
const button = (description: string, leadsTo?: string): Element => ({ role: "AXButton", description, ...(leadsTo === undefined ? {} : { leadsTo }) });
const callWindow = (children: readonly Element[]): Element => ({ role: "AXGroup", identifier: "FACETIME_NOTIFICATION", children: [{ role: "AXGroup", children }] });
const title = (shown: string): Element => ({ role: "AXGroup", description: `\u202D${shown}\u202C, 1:52` });
const ofMacOS = (elements: readonly Element[]) => [
  { bundleId: "com.apple.mobilephone", root: { role: "AXWindow", children: elements.filter(({ role }) => role === "AXWindow") } },
  { bundleId: "com.apple.notificationcenterui", root: { role: "AXWindow", children: elements.filter(({ role }) => role !== "AXWindow") } },
];

const talking = (shown = SHOWN, words = ENGLISH, leadsTo = "keypad"): Element =>
  callWindow([title(shown), button(words.keypad, leadsTo), button("FaceTime Video"), button("Mute"), button("More"), button(words.end, "nothing")]);

const withKeypad = (shown = SHOWN, words = ENGLISH, labels: readonly string[] = LETTERS, typed = ""): Element =>
  callWindow([
    button(words.back, "call"),
    title(shown),
    button(words.end, "nothing"),
    { role: "AXStaticText", value: typed },
    { role: "AXGroup", description: words.keypad, children: labels.map((label) => button(label)) },
  ]);

onMac(`the helper presses real keys on the keypad of macOS (${STORY})`, () => {
  let dir = "";

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-keypad-test-"));
    execFileSync("swiftc", ["-Onone", SOURCE, "-o", path.join(dir, "helper")], { stdio: "inherit" });
  }, 300_000);

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const ask = (now: readonly Element[], later: Readonly<Record<string, readonly Element[]>>, ...args: readonly string[]) => {
    const record = path.join(dir, "pressed");
    fs.writeFileSync(record, "");
    const screen = path.join(dir, "screen.json");
    fs.writeFileSync(screen, JSON.stringify({ windows: ofMacOS(now), record, later: Object.fromEntries(Object.entries({ nothing: [], ...later }).map(([name, elements]) => [name, ofMacOS(elements)])) }));
    const answer = JSON.parse(spawnSync(path.join(dir, "helper"), [...args, "--number", NUMBER, "--pretend", screen], { encoding: "utf8" }).stdout) as Readonly<Record<string, unknown>>;
    return { answer, touched: fs.readFileSync(record, "utf8").split("\n").filter(Boolean) };
  };
  const pressKeys = (keys: string, now = [talking()], later: Readonly<Record<string, readonly Element[]>> = { keypad: [withKeypad()], call: [talking()] }) =>
    ask(now, later, "press", "--action", "keys", "--keys", keys);

  test(`opens the keypad, presses exactly the wanted keys one after the other, and goes back so that End stays in reach (${STORY})`, () => {
    expect(pressKeys("2")).toMatchObject({ answer: { ok: true, pressed: "2" }, touched: ["Keypad", "2, ABC", "Back"] });
    expect(pressKeys("4,0*#1")).toMatchObject({ answer: { ok: true, pressed: "40*#1" }, touched: ["Keypad", "4, GHI", "0, +", "*", "#", LETTERS[0], "Back"] });
    expect(pressKeys("9", [withKeypad()])).toMatchObject({ answer: { ok: true, pressed: "9" }, touched: ["9, WXYZ"] });
  });

  test.each([
    ["German", { keypad: "Ziffernblock", end: "Beenden", back: "Zur\u00FCck" }],
    ["French", { keypad: "Clavier", end: "Raccrocher", back: "Retour" }],
    ["Japanese", { keypad: "\u30AD\u30FC\u30D1\u30C3\u30C9", end: "\u7D42\u4E86", back: "\u623B\u308B" }],
    ["Greek", { keypad: "\u03A0\u03BB\u03B7\u03BA\u03C4\u03C1\u03BF\u03BB\u03CC\u03B3\u03B9\u03BF", end: "\u03A4\u03AD\u03BB\u03BF\u03C2", back: "\u03A0\u03AF\u03C3\u03C9" }],
  ] as const)(`knows the keypad and End by the words of macOS itself: %s (${STORY})`, (_, words) => {
    const later = { keypad: [withKeypad(SHOWN, words)], call: [talking(SHOWN, words)] };
    expect(pressKeys("5", [talking(SHOWN, words)], later)).toMatchObject({ answer: { ok: true, pressed: "5" }, touched: [words.keypad, "5, JKL", words.back] });
    expect(ask([withKeypad(SHOWN, words)], later, "press", "--action", "end").touched).toEqual([words.end]);
  });

  test(`reads the digits of another writing and finds star and pound by their place (${STORY})`, () => {
    const arabic = ["\u0661", "\u0662", "\u0663", "\u0664", "\u0665", "\u0666", "\u0667", "\u0668", "\u0669", "\u0646\u062C\u0645\u0629", "\u0660", "\u0645\u0631\u0628\u0639"];
    expect(pressKeys("3*0#", [talking()], { keypad: [withKeypad(SHOWN, ENGLISH, arabic)], call: [talking()] })).toMatchObject({
      answer: { ok: true, pressed: "3*0#" },
      touched: ["Keypad", arabic[2], arabic[9], arabic[10], arabic[11], "Back"],
    });
  });

  test(`presses nothing when the window is for another number, when no call runs, and when there is no keypad (${STORY})`, () => {
    const other = "+1 (415) 555-0101";
    expect(pressKeys("2", [talking(other)], { keypad: [withKeypad(other)], call: [] })).toMatchObject({ answer: { ok: false, error: "another_number", pressed: "" }, touched: [] });
    const asksToCall = callWindow([{ role: "AXGroup", description: `${SHOWN}, Click to Call` }, button("Call"), button("Cancel")]);
    expect(pressKeys("2", [asksToCall])).toMatchObject({ answer: { ok: false, error: "no_running_call", pressed: "" }, touched: [] });
    const without = callWindow([title(SHOWN), button("Mute"), button("End")]);
    expect(pressKeys("2", [without])).toMatchObject({ answer: { ok: false, error: "keypad_not_found", pressed: "" }, touched: [] });
    const opensNothing = pressKeys("2", [talking()], { keypad: [talking()] });
    expect(opensNothing).toMatchObject({ answer: { ok: false, error: "keypad_not_found", pressed: "" }, touched: ["Keypad"] });
  });

  test(`of two calls only the one with this number gets the key, and one call that shows a name is the one that runs (${STORY})`, () => {
    const other = talking("+1 (415) 555-0101", ENGLISH, "wrong");
    expect(pressKeys("7", [other, talking()], { keypad: [other, withKeypad()], call: [other, talking()], wrong: [] }).touched).toEqual(["Keypad", "7, PQRS", "Back"]);
    expect(pressKeys("7", [talking("Ann")], { keypad: [withKeypad("Ann")], call: [talking("Ann")] })).toMatchObject({ answer: { ok: true, pressed: "7" } });
    expect(pressKeys("7", [talking("Ann"), talking("Ben")])).toMatchObject({ answer: { ok: false, pressed: "" }, touched: [] });
  });

  test(`presses the keys in the window of the call and not on the keypad for dialing of the app Phone (${STORY})`, () => {
    const dialer: Element = { role: "AXWindow", children: [button("Recents"), button("End"), { role: "AXGroup", children: LETTERS.map((label) => button(`${label} `)) }] };
    for (const shown of [SHOWN, "Ann"]) {
      expect(pressKeys("2", [dialer, talking(shown)], { keypad: [dialer, withKeypad(shown)], call: [dialer, talking(shown)] })).toMatchObject({ answer: { ok: true, pressed: "2" }, touched: ["Keypad", "2, ABC", "Back"] });
    }
  });

  test(`takes only phone keys, at most twelve, and says how far it came when the call ends in the middle (${STORY})`, () => {
    for (const keys of ["", ",", "2a", "End", "1234567890123"]) expect(pressKeys(keys)).toMatchObject({ answer: { ok: false, error: "no_phone_keys", pressed: "" }, touched: [] });
    const endsAfterTheFirst = withKeypad();
    const keys = LETTERS.map((label): Element => button(label, label.startsWith("1") ? "nothing" : undefined));
    const closing = callWindow([button("Back"), title(SHOWN), button("End"), { role: "AXGroup", children: keys }]);
    expect(pressKeys("12", [closing], { call: [endsAfterTheFirst] })).toMatchObject({ answer: { ok: false, error: "keypad_went_away", pressed: "1" }, touched: [LETTERS[0]] });
  });

  test(`hanging up works while the keypad is open, and never takes a key or Back for End (${STORY})`, () => {
    expect(ask([withKeypad()], {}, "press", "--action", "end")).toMatchObject({ answer: { ok: true, pressed: { description: "End" } }, touched: ["End"] });
  });
});
