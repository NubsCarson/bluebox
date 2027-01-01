// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / The Call window of the Mac is pressed only for the number of this call, and waits no longer than a minute"
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const SOURCE = path.resolve(import.meta.dirname, "../native/bluebox-phone-ui.swift");
const NUMBER = "+14155550142";
const SHOWN = "+1 (415) 555-0142";
const onMac = describe.skipIf(process.platform !== "darwin" || spawnSync("swiftc", ["--version"]).status !== 0);

interface Element {
  readonly role: string;
  readonly title?: string;
  readonly value?: string;
  readonly description?: string;
  readonly identifier?: string;
  readonly subrole?: string;
  readonly isEscape?: boolean;
  readonly actions?: readonly string[];
  readonly children?: readonly Element[];
}

const group = (children: readonly Element[], more: Partial<Element> = {}): Element => ({ role: "AXGroup", ...more, children });
const button = (description: string): Element => ({ role: "AXButton", description });
const text = (value: string): Element => ({ role: "AXStaticText", value });
const wrapped = (number: string) => `\u202D${number}\u202C`;

function windowOfToday(number: string, words = "Click to Call", call = "Call", cancel = "Cancel"): Element {
  return group(
    [group([{ role: "AXImage", description: "Phone", identifier: "AvatarView" }, { role: "AXGroup", description: `${wrapped(number)}, ${words}` }, button(call), button(cancel)])],
    { identifier: "FACETIME_NOTIFICATION" },
  );
}

const windowOfBefore = (number: string): Element =>
  group([text(wrapped(number)), text("Click to Call"), { role: "AXButton", title: "Call" }], { actions: ["AXPress", "Name:Close\nTarget:0x0\nSelector:(null)"] });

const SAME_WIFI = "To make and receive calls, make sure iPhone is nearby and on the same Wi-Fi network as this Mac.";

const windowThatFailed = (words = "Wi-Fi Calling Is Not Available on This Wi-Fi Network."): Element =>
  group(
    [group([{ role: "AXImage", description: "Phone", identifier: "AvatarView" }, { role: "AXGroup", description: `Call Failed, ${words}` }, button("Call"), button("Cancel")])],
    { identifier: "FACETIME_NOTIFICATION" },
  );

const alert = (title: string, words: string, buttons: readonly Element[] = [titled("Cancel"), titled("Learn More")]): Element => ({
  role: "AXWindow",
  subrole: "AXDialog",
  description: "alert",
  children: [{ role: "AXImage", description: "application icon" }, text(title), text(words), ...buttons],
});

const titled = (title: string, more: Partial<Element> = {}): Element => ({ role: "AXButton", title, description: title, ...more });

const messageFrom = (number: string): Element => group([text(number), text("See you at seven"), button("Reply"), button("Mark as Read"), button("Close")]);

onMac('the helper reads the Call window of macOS and presses only the right one (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  let dir = "";

  const notifications = (elements: readonly Element[]) => ({ bundleId: "com.apple.notificationcenterui", root: { role: "AXWindow", children: [{ role: "AXScrollArea", children: elements }] } });
  const ofPhone = (root: Element, bundleId = "com.apple.mobilephone") => ({ bundleId, root });
  const ask = (elements: readonly Element[], ...args: readonly string[]) => askAbout([notifications(elements)], ...args);
  const askAbout = (windows: readonly { readonly bundleId: string; readonly root: Element }[], ...args: readonly string[]) => {
    const file = path.join(dir, "windows.json");
    fs.writeFileSync(file, JSON.stringify({ windows }));
    return JSON.parse(spawnSync(path.join(dir, "helper"), [...args, "--pretend", file], { encoding: "utf8" }).stdout) as {
      readonly ok: boolean;
      readonly error?: string;
      readonly hint?: string;
      readonly pressed?: { readonly title: string; readonly description: string };
      readonly closed?: readonly { readonly title: string; readonly description: string }[];
      readonly popUps?: readonly unknown[];
      readonly buttons?: readonly { readonly description: string; readonly clickToCall: boolean }[];
      readonly trouble?: string;
    };
  };
  const pressCall = (elements: readonly Element[], number = NUMBER) => ask(elements, "press", "--action", "call", "--number", number);
  const takeAway = (elements: readonly Element[], number = NUMBER) => ask(elements, "press", "--action", "dismiss", "--number", number);

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-helper-test-"));
    execFileSync("swiftc", ["-Onone", SOURCE, "-o", path.join(dir, "helper")], { stdio: "inherit" });
  }, 300_000);

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('the window of today, whose words stand in descriptions, is seen, pressed and taken away (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const seen = ask([windowOfToday(SHOWN)], "status", "--number", NUMBER);
    expect(seen.popUps).toEqual([{ showsWhom: true, isForThisCall: true, canBePressed: true }]);
    expect(seen.buttons?.map(({ description, clickToCall }) => [description, clickToCall])).toEqual([["Call", true], ["Cancel", true]]);
    expect(pressCall([windowOfToday(SHOWN)])).toMatchObject({ ok: true, pressed: { description: "Call" } });
    expect(takeAway([windowOfToday(SHOWN)])).toMatchObject({ ok: true, closed: [{ description: "Cancel" }] });
  });

  test('the older window with plain texts and a close action still works (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    expect(pressCall([windowOfBefore("(415) 555-0142")])).toMatchObject({ ok: true, pressed: { title: "Call" } });
    expect(takeAway([windowOfBefore("(415) 555-0142")])).toMatchObject({ ok: true, closed: [{ title: "" }] });
  });

  test('only the digits count: the same number in other clothes is pressed, another one never, and the helper says so (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    for (const [shown, number] of [
      ["415-555-0142", NUMBER],
      ["+1 415 555 0142", NUMBER],
      ["0151 23456789", "+4915123456789"],
      ["+49 151 23456789", "+4915123456789"],
      ["٠١٥١ ٢٣٤٥٦٧٨٩", "+4915123456789"],
    ] as const) {
      expect(pressCall([windowOfToday(shown)], number), shown).toMatchObject({ ok: true });
    }
    for (const shown of ["+1 (415) 555-0143", "(925) 555-0142", "+44 415 555 0142", "555-0142", "+1 (415) 555-01420"]) {
      expect(pressCall([windowOfToday(shown)]), shown).toMatchObject({ ok: false, error: "another_number", hint: expect.stringContaining("another number") as string });
      expect(takeAway([windowOfToday(shown)]), shown).toMatchObject({ ok: false, error: "button_not_found" });
    }
    expect(ask([windowOfToday(SHOWN)], "press", "--action", "call")).toMatchObject({ ok: false, error: "number_needed" });
    expect(pressCall([windowOfToday("Mom")])).toMatchObject({ ok: false, error: "no_number_shown" });
    expect(takeAway([windowOfToday("Mom")])).toMatchObject({ ok: true });
  });

  test('for somebody in the contacts it shows only the name: it is pressed when it is exactly the one that was looked up, and never against a number (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const named = (name: string): Element =>
      group([group([{ role: "AXImage", description: "Phone", identifier: "AvatarView" }, { role: "AXGroup", description: `${name}, Click to Call` }, button("Call"), button("Cancel")])], { identifier: "FACETIME_NOTIFICATION" });
    const pressFor = (elements: readonly Element[], name: string) => ask(elements, "press", "--action", "call", "--name", name, "--number", NUMBER);
    for (const name of ["Ann Miller", "Dr. Lee", "José O’Brien-Smith", "妈妈"]) {
      expect(pressFor([named(name)], name), name).toMatchObject({ ok: true, pressed: { description: "Call" } });
      expect(ask([named(name)], "status", "--name", name, "--number", NUMBER).popUps).toEqual([{ showsWhom: true, isForThisCall: true, canBePressed: true }]);
    }
    const inTwoTexts = group([text("Ann Miller"), text("Click to Call"), { role: "AXButton", title: "Call" }]);
    expect(pressFor([inTwoTexts], "Ann Miller")).toMatchObject({ ok: true });
    for (const [shown, wanted] of [["Ann Miller", "Ann"], ["Ann", "Ann Miller"], ["Joann Miller", "Ann Miller"], ["Ann Miller", ""], ["Ann Miller", "ann miller"]] as const) {
      expect(pressFor([named(shown)], wanted), `${shown} for ${wanted}`).toMatchObject({ ok: false, error: "no_number_shown" });
    }
    for (const word of ["Call", "Phone", "Cancel", "Click to Call"]) expect(pressFor([named("Somebody Else")], word), word).toMatchObject({ ok: false, error: "no_number_shown" });
    expect(pressCall([named("Ann Miller")])).toMatchObject({ ok: false, error: "no_number_shown", hint: expect.stringContaining("no name that Bluebox knows") as string });
    expect(pressFor([windowOfToday("+1 (415) 555-0101, Ann Miller")], "Ann Miller")).toMatchObject({ ok: false, error: "another_number" });
    expect(pressFor([windowThatFailed("Ann Miller")], "Call Failed")).toMatchObject({ ok: true });
    expect(pressFor([windowThatFailed(`Wi-Fi Calling Is Not Available on This Wi-Fi Network., Ann Miller`)], "Ann Miller")).toMatchObject({ ok: false, error: "no_number_shown", trouble: "NoDirectLink" });
  });

  test('it looks into the contacts only when macOS already lets it, and says how many have the number and the name (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const seen = JSON.parse(spawnSync(path.join(dir, "helper"), ["contact", "--number", NUMBER], { encoding: "utf8" }).stdout) as Readonly<Record<string, unknown>>;
    expect(seen).toMatchObject({ ok: true });
    if (seen.mayLook === true) expect(seen).toMatchObject({ withTheNumber: 0, withTheName: 0, name: "" });
    else expect(seen).toEqual({ ok: true, mayLook: false });
  });

  test('of two windows the one with this number is pressed, and a message or a missed call is no Call window (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const both = [windowOfToday("+1 (415) 555-0101"), windowOfToday(SHOWN)];
    expect(pressCall(both)).toMatchObject({ ok: true, pressed: { description: "Call" } });
    expect(ask(both, "status", "--number", NUMBER).buttons?.map(({ clickToCall }) => clickToCall)).toEqual([false, false, true, true]);
    const missed = group([text("Missed Call"), text(SHOWN), button("Call Back")]);
    const shortMessage = group([text(SHOWN), text("See you at seven"), button("Reply"), button("Close")]);
    for (const other of [messageFrom(SHOWN), shortMessage, missed]) {
      expect(pressCall([other])).toMatchObject({ ok: false, error: "button_not_found" });
      expect(pressCall([other, windowOfToday(SHOWN)])).toMatchObject({ ok: true, pressed: { description: "Call" } });
    }
    const silentWindow = group([text(SHOWN), text("Click to Call")]);
    expect(pressCall([silentWindow, group([text("Missed Call"), text("Mom"), button("Call Back")])])).toMatchObject({ ok: false });
    const somebodyCalls = group([group([{ role: "AXGroup", description: wrapped(SHOWN) }, button("Decline"), button("Accept")])], { identifier: "FACETIME_NOTIFICATION" });
    expect(pressCall([somebodyCalls])).toMatchObject({ ok: false, error: "button_not_found" });
  });

  test.each([
    ["Zum Anrufen klicken", "Anrufen", "Abbrechen"],
    ["Cliquez pour appeler", "Appeler", "Annuler"],
    ["Haz clic para llamar", "Llamar", "Cancelar"],
    ["クリックして発信", "発信", "キャンセル"],
  ])('in another language it is known by the mark of macOS, its number and the words on its buttons: %s (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', (words, call, cancel) => {
    expect(pressCall([windowOfToday(SHOWN, words, call, cancel)])).toMatchObject({ ok: true, pressed: { description: call } });
    expect(takeAway([windowOfToday(SHOWN, words, call, cancel)])).toMatchObject({ ok: true, closed: [{ description: cancel }] });
    expect(pressCall([windowOfToday("+1 (415) 555-0101", words, call, cancel)])).toMatchObject({ ok: false, error: "another_number" });
    const [withoutMark = group([])] = windowOfToday(SHOWN, words, call, cancel).children ?? [];
    expect(pressCall([withoutMark])).toMatchObject({ ok: false, error: "button_not_found" });
  });

  test('a Call window whose two buttons have words that Bluebox does not know is not pressed (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const unknown = windowOfToday(SHOWN, "Smelltu til að hringja", "Hringja", "Hætta við");
    expect(pressCall([unknown])).toMatchObject({ ok: false, error: "button_not_found", popUps: [{ showsWhom: true, isForThisCall: true, canBePressed: false }] });
  });

  test('a Call window that says that the call failed is known by the words of macOS, and is taken away like every other one (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    for (const words of [undefined, "WLAN Calling Is Not Available on This WLAN Network.", "Connect to a Wi-Fi network to make phone calls."]) {
      expect(ask([windowThatFailed(words)], "status", "--number", NUMBER)).toMatchObject({ trouble: "NoDirectLink", popUps: [{ showsWhom: false }] });
      expect(ask([windowThatFailed(words)], "press", "--action", "dismiss", "--only", "failed", "--number", NUMBER)).toMatchObject({ ok: true, closed: [{ description: "Cancel" }] });
      expect(pressCall([windowThatFailed(words)])).toMatchObject({ ok: false, error: "no_number_shown", trouble: "NoDirectLink" });
    }
    for (const other of [windowOfToday(SHOWN), windowOfToday("Mom")]) {
      expect(ask([other], "status", "--number", NUMBER)).not.toHaveProperty("trouble");
      expect(ask([other], "press", "--action", "dismiss", "--only", "failed", "--number", NUMBER)).toMatchObject({ ok: false, error: "button_not_found" });
    }
  });

  test.each([
    ["Call Failed", SAME_WIFI, "NotReached"],
    ["iPhone Not Available", "Your iPhone and Mac must be on the same Wi-Fi network.", "NoDirectLink"],
    ["iPhone in Use", "Your iPhone is already on a call.", "OnAnotherCall"],
    ["iPhone Calls Not Available", "Your iPhone must use the same iCloud and FaceTime account.", "OtherAccount"],
    ["iPhone Calls Not Available", "Your iPhone is not configured to allow calls using this Mac.", "NotAllowed"],
    ["Call Failed", "A later macOS says it about your iPhone in other words.", "NotReached"],
  ])('the alert "%s" of the app Phone, "%s", is seen, closed and never taken for a Call window (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', (title, words, trouble) => {
    for (const bundleId of ["com.apple.mobilephone", "com.apple.FaceTime"]) {
      const windows = [ofPhone(alert(title, words), bundleId)];
      const seen = askAbout(windows, "status", "--number", NUMBER);
      expect(seen).toMatchObject({ trouble, popUps: [] });
      expect(seen.buttons?.map(({ description, clickToCall }) => [description, clickToCall])).toEqual([["Cancel", false], ["Learn More", false]]);
      expect(askAbout(windows, "press", "--action", "dismiss", "--number", NUMBER)).toMatchObject({ ok: true, closed: [{ title: "Cancel" }] });
      expect(askAbout(windows, "press", "--action", "dismiss", "--only", "failed", "--number", NUMBER)).toMatchObject({ ok: true, closed: [{ title: "Cancel" }] });
      expect(askAbout(windows, "press", "--action", "call", "--number", NUMBER)).toMatchObject({ ok: false, error: "button_not_found", trouble });
    }
  });

  test('beside an old alert the window of this call is pressed and its End is pressed, and only the alert is closed when only that is asked (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const old = ofPhone(alert("Call Failed", SAME_WIFI));
    const both = [notifications([windowOfToday(SHOWN)]), old];
    expect(askAbout(both, "press", "--action", "call", "--number", NUMBER)).toMatchObject({ ok: true, pressed: { description: "Call" } });
    expect(askAbout(both, "press", "--action", "dismiss", "--only", "failed", "--number", NUMBER).closed).toHaveLength(1);
    expect(askAbout(both, "press", "--action", "dismiss", "--number", NUMBER).closed).toHaveLength(2);
    const onTheLine = group([group([{ role: "AXGroup", description: wrapped(SHOWN) }, button("Keypad"), button("FaceTime Video"), button("Mute"), button("More"), button("End")])], { identifier: "FACETIME_NOTIFICATION" });
    expect(askAbout([notifications([onTheLine]), old], "press", "--action", "end", "--number", NUMBER)).toMatchObject({ ok: true, pressed: { description: "End" } });
    expect(askAbout([notifications([onTheLine]), old], "status", "--number", NUMBER)).toMatchObject({ trouble: "NotReached" });
  });

  test('in another language the alert is known by the words of macOS and closed with the button for Escape, and with one button by that one (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const buttons = [titled("Weitere Infos"), titled("Hætta við", { isEscape: true })];
    const german = ofPhone(alert("iPhone in Verwendung", "Auf deinem iPhone wird gerade telefoniert.", buttons));
    expect(askAbout([german], "status", "--number", NUMBER)).toMatchObject({ trouble: "OnAnotherCall" });
    expect(askAbout([german], "press", "--action", "dismiss", "--number", NUMBER)).toMatchObject({ ok: true, closed: [{ title: "Hætta við" }] });
    expect(askAbout([ofPhone(alert("iPhone in Use", "Your iPhone is already on a call.", [titled("OK")]))], "press", "--action", "dismiss", "--number", NUMBER)).toMatchObject({ ok: true, closed: [{ title: "OK" }] });
  });

  test('other windows of the app Phone stay where they are (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const titleBar = ["AXCloseButton", "AXMinimizeButton", "AXZoomButton"].map((subrole): Element => ({ role: "AXButton", subrole, description: "" }));
    const recents: Element = { role: "AXWindow", children: [...titleBar, text("Recents"), group([text("Ann"), text("iPhone")]), group([text(SHOWN)]), titled("Edit"), titled("New Call")] };
    const others = [
      recents,
      alert("Clear all recents?", "This cannot be undone.", [titled("Cancel"), titled("Clear")]),
      alert(`Block ${SHOWN}?`, "You will not get calls from it on this Mac or your iPhone.", [titled("Cancel"), titled("Block")]),
      alert("Ann", "iPhone", [titled("Decline"), titled("Accept")]),
    ];
    for (const other of others) {
      expect(askAbout([ofPhone(other)], "status", "--number", NUMBER)).not.toHaveProperty("trouble");
      expect(askAbout([ofPhone(other)], "press", "--action", "dismiss", "--number", NUMBER)).toMatchObject({ ok: false, error: "button_not_found" });
    }
    expect(ask([alert("Call Failed", SAME_WIFI)], "press", "--action", "dismiss", "--only", "failed", "--number", NUMBER)).toMatchObject({ ok: false });
  });

  test('before a call the helper says what macOS tells without a question: Wi-Fi, the switch for calls from the iPhone, and whether it can do without the iPhone (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const doctor = (...args: readonly string[]) => JSON.parse(spawnSync(path.join(dir, "helper"), ["doctor", ...args], { encoding: "utf8" }).stdout) as { readonly line?: Readonly<Record<string, unknown>> };
    expect(doctor()).not.toHaveProperty("line");
    const { line = {} } = doctor("--line");
    const { wifi = "en0", iPhone = "iPhone", ...switches } = line;
    expect(Object.keys(switches).every((name) => ["wifiIsOn", "callsFromIPhoneAreOn", "callsWithoutIPhone"].includes(name))).toBe(true);
    expect(Object.values(switches).every((fact) => typeof fact === "boolean")).toBe(true);
    for (const name of [wifi, iPhone]) expect(name).toMatch(/^[A-Za-z0-9][A-Za-z0-9-]*$/);
  });

  test.each([
    ["Ann\u2019s iPhone Microphone", "Anns-iPhone"],
    ["Ann's old iPhone (2) Microphone", "Anns-old-iPhone-2"],
    ["iPhone Microphone", "iPhone"],
    ["Mikrofon von \u201EAnns iPhone\u201C", "Anns-iPhone"],
    ["J\u00FCrgens iPhone Microphone", ""],
    ["Microphone", ""],
    ["Anns iPhone", ""],
  ])('the name of the iPhone in the Wi-Fi comes from its microphone "%s": "%s" (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', (microphone, iPhone) => {
    expect(JSON.parse(spawnSync(path.join(dir, "helper"), ["name-in-wifi", "--microphone", microphone], { encoding: "utf8" }).stdout)).toEqual({ ok: true, iPhone });
  });

  test('End is pressed as before, and a Call window has no End (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', () => {
    expect(ask([group([button("Mute"), button("End")])], "press", "--action", "end", "--number", NUMBER)).toMatchObject({ ok: true, pressed: { description: "End" } });
    expect(ask([windowOfToday(SHOWN)], "press", "--action", "end", "--number", NUMBER)).toMatchObject({ ok: false, error: "button_not_found" });
  });
});
