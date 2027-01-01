// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / An iPhone that the Mac cannot reach is named, and never counts as somebody who did not pick up"
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { HELPER_VERSION, IPHONE_WORDS, hangUpMacLine, isIPhoneTrouble, lookForMacCall, whyTheMacCannotCall, type PhoneUi } from "../src/index.vibe";

const doctor =
  (more: Readonly<Record<string, unknown>>, asked: string[] = []): PhoneUi =>
  (args) => {
    asked.push(args.join(" "));
    return Promise.resolve({ ok: true, version: HELPER_VERSION, trusted: true, ...more });
  };
const why = (phoneUi: PhoneUi | undefined) => Effect.runPromise(whyTheMacCannotCall(phoneUi));

function screenWith(alert: string | undefined, canBeClosed = true) {
  const asked: string[] = [];
  let shown = alert;
  const phoneUi: PhoneUi = (args) => {
    const ask = args.join(" ");
    asked.push(ask);
    const trouble = shown === undefined ? {} : { trouble: shown };
    if (ask === "status") return Promise.resolve({ ok: true, buttons: [{ title: "Cancel" }, { title: "Learn More" }], popUps: [], ...trouble });
    if (ask !== "press --action dismiss --only failed" || shown === undefined) return Promise.resolve({ ok: false, trusted: true, error: "button_not_found", visibleButtons: [], ...trouble });
    if (canBeClosed) shown = undefined;
    return Promise.resolve({ ok: canBeClosed, trusted: true });
  };
  return { phoneUi, asked, shown: () => shown };
}

describe('an iPhone that the Mac cannot reach (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  test('before a call only what macOS surely says stops it, and one question is enough (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    const fine = { wifiIsOn: true, callsFromIPhoneAreOn: true, callsWithoutIPhone: false };
    const asked: string[] = [];
    expect(await why(doctor({ line: fine }, asked))).toBeUndefined();
    expect(asked).toEqual(["doctor --line"]);
    for (const line of [undefined, null, {}, "no", { wifiIsOn: null }, { ...fine, wifiIsOn: false, callsWithoutIPhone: true }]) expect(await why(doctor({ line }))).toBeUndefined();
    expect(await why(doctor({ line: { ...fine, wifiIsOn: false } }))).toEqual({ reason: "wifi_off", message: `${IPHONE_WORDS.TurnWifiOn} Nobody was called.` });
    expect(await why(doctor({ line: { ...fine, callsFromIPhoneAreOn: false } }))).toEqual({ reason: "calls_from_iphone_off", message: `${IPHONE_WORDS.AllowCallsFromIPhone} Nobody was called.` });
  });

  test('a helper that cannot hang up is still named first (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    const wifiIsOff = { line: { wifiIsOn: false } };
    for (const phoneUi of [undefined, doctor({ ...wifiIsOff, trusted: false }), doctor({ ...wifiIsOff, version: HELPER_VERSION - 1 }), () => Promise.reject(new Error("gone"))]) {
      expect(await why(phoneUi)).toMatchObject({ reason: "cannot_hang_up" });
    }
  });

  test('every reason has its own plain sentence, which is also how the call is remembered (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
    const words = Object.values(IPHONE_WORDS);
    expect(new Set(words).size).toBe(words.length);
    for (const sentence of words) {
      expect(isIPhoneTrouble(sentence)).toBe(true);
      expect(sentence).toMatch(/^[^.]+\. [A-Z].*\.$/);
      expect(sentence.toLowerCase()).not.toContain("picked up");
    }
    expect(IPHONE_WORDS.NotReached).toBe("Your Mac can't reach your iPhone. Bring it close, and put both on the same Wi-Fi.");
    expect(["", "nobody picked up", "completed"].map(isIPhoneTrouble)).toEqual([false, false, false]);
  });

  test('an alert is no Call window and no End, and a word that Bluebox does not know is no reason (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    expect(await Effect.runPromise(lookForMacCall(screenWith("OnAnotherCall").phoneUi))).toEqual({ sign: "nothing", trouble: "OnAnotherCall", showsWhom: false, showsNobodyAnyMore: false });
    expect(await Effect.runPromise(lookForMacCall(screenWith("SomethingNewer").phoneUi))).toMatchObject({ sign: "nothing", trouble: "NoTrouble" });
  });

  test('hanging up takes an alert away, and only for the own call it proves that the line is closed (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    const mine = screenWith("NotReached");
    expect(await Effect.runPromise(hangUpMacLine(mine.phoneUi, { endSeen: false, justDialed: false }))).toBe("gone");
    expect(mine.shown()).toBeUndefined();
    const notMine = screenWith("NotReached");
    expect(await Effect.runPromise(hangUpMacLine(notMine.phoneUi))).toBe("cannot-see");
    expect(notMine.shown()).toBeUndefined();
    const stays = screenWith("NotReached", false);
    expect(await Effect.runPromise(hangUpMacLine(stays.phoneUi, { endSeen: false, justDialed: false }))).toBe("cannot-see");
  }, 20_000);
});
