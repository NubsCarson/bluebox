import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import { runBlueboxHelper } from "../src/commands/setup.ts";
import { HostedTrouble } from "../src/hosted.ts";
import { keyThatPlaysItAgain, missedChoices, missesAKey } from "../src/hold/choices.ts";
import { createEars, type LiveHeard } from "../src/hold/ears.ts";
import { keypadOfMacOS } from "../src/hold/keypad.ts";
import { ONLY_PLAYS_IT_AGAIN } from "../src/hold/keys.ts";
import { createMenuDesk } from "../src/hold/menu.ts";
import { createKeypad } from "../src/hold/pressing.ts";
import { isPlainlyNotFinished, saysSomethingNew, whoSaid } from "../src/hold/words.ts";
import { playFor, pretendCall, record, sayGoodbye, type Caller } from "./hold-calls.ts";
import type { CallReport, OtherSide, PretendCall } from "./hold-line.ts";
import { TALKERS, atLoudness, holdTune, speech, type Talker } from "./hold-sounds.ts";

const STORY = 'spec/call/hold.md, "Story: Wait on hold and get through a menu"';
const LONG = 120_000;
const MADE: Caller = { macVoices: false };
const HOURS = "Ask what time you are open tomorrow.";
const WELCOME = "Thank you for calling Oak Street Dental. Please listen closely, as our menu has changed.";
const CHOICES = ["For billing, press one.", "For opening hours and appointments, press two.", "To hear this again, press nine."] as const;
const PIECES = ["For billing.", "Press one.", "For opening hours and appointments,", "press two.", "To hear this again,", "press nine."] as const;
const WITH_HOLES = "For billing. Press one. Press two. Press nine.";

const keysShown = (report: CallReport) => report.shown.map(({ line }) => line).filter((line) => line.startsWith("A menu: "));
const personSays = (line: OtherSide, words: string, talker: Talker = TALKERS.doctor) => line.play(speech(words, talker, false), "person", words);
const rightKey = (said: string) => (/hours and appointments,? press two/i.test(said) ? "[KEYS 2]" : "[KEYS 9]");

async function sayPieces(line: OtherSide, pieces: readonly string[], pauseMs = 450): Promise<void> {
  for (const words of pieces) {
    await record(line, words, TALKERS.menu, MADE);
    await line.wait(pauseMs);
  }
}

const dental = (after: (line: OtherSide, keys: string | undefined) => Promise<void>, pieces: readonly string[] = [WELCOME, ...CHOICES]): PretendCall => ({
  errand: HOURS,
  menuAnswer: rightKey,
  longestMs: 90_000,
  otherSide: async (line) => {
    await line.wait(500);
    await sayPieces(line, pieces);
    await after(line, await line.waitForKeys(12_000));
    line.hangUp();
  },
});

describe("real keys on the keypad of macOS", () => {
  test(`believes the helper only what it says for sure (${STORY})`, async () => {
    const asked: (readonly string[])[] = [];
    const keypad = (answer: Readonly<Record<string, unknown>> | undefined) =>
      keypadOfMacOS((args) => {
        asked.push(args);
        return Promise.resolve(answer);
      });
    expect(await keypad({ ok: true, pressed: "29" })("2,9")).toBe("AllPressed");
    expect(asked).toEqual([["press", "--action", "keys", "--keys", "2,9"]]);
    for (const error of ["no_running_call", "another_number", "keypad_not_found", "invalid_action"]) expect(await keypad({ ok: false, error, pressed: "" })("2")).toBe("NoKeypad");
    expect(await keypad({ ok: false, error: "invalid_action" })("2")).toBe("NoKeypad");
    for (const unsure of [undefined, { ok: false, error: "keypad_went_away", pressed: "" }, { ok: false, error: "no_running_call", pressed: "2" }, { ok: true, pressed: "2" }, { ok: false }]) {
      expect(await keypad(unsure)("29")).toBe("NotSure");
    }
    expect(await keypadOfMacOS(() => Promise.reject(new Error("The helper broke.")))("2")).toBe("NotSure");
  });

  test.skipIf(process.platform !== "darwin")(`waits long enough for the helper when it presses a long number (${STORY})`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-slow-helper-"));
    const helper = path.join(dir, "helper");
    fs.writeFileSync(helper, `#!/bin/sh\n/bin/sleep 6\necho '{"ok":true,"pressed":"441588921234"}'\n`, { mode: 0o755 });
    vi.stubEnv("BLUEBOX_PHONE_UI", helper);
    try {
      expect(await keypadOfMacOS((args) => runBlueboxHelper(dir, args))("441588921234")).toBe("AllPressed");
      expect(await runBlueboxHelper(dir, ["status"])).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, LONG);

  test(`shows a key only after it was pressed, and presses nothing more meanwhile (${STORY})`, async () => {
    const pressed: string[] = [];
    let pressedAt = Number.POSITIVE_INFINITY;
    const report = await pretendCall({
      ...dental((line) => line.wait(9000)),
      presses: async (keys, after, now) => {
        pressed.push(keys);
        await after(6000);
        pressedAt = now();
        return "AsRealKeys";
      },
    });
    expect(pressed).toEqual(["2"]);
    const [shown] = report.shown.filter(({ line }) => line === "A menu: pressed 2");
    expect(shown?.atMs).toBeGreaterThanOrEqual(pressedAt);
    expect(report.uttered).toEqual([]);
  }, LONG);

  test(`presses the key of the next menu only after the first one is really pressed (${STORY})`, async () => {
    const pressed: string[] = [];
    let atOnce = 0;
    let mostAtOnce = 0;
    await pretendCall({
      errand: HOURS,
      menuAnswer: (said) => (/this week/i.test(said) ? "[KEYS 1]" : "[KEYS 2]"),
      longestMs: 60_000,
      presses: async (keys, after) => {
        pressed.push(keys);
        atOnce += 1;
        mostAtOnce = Math.max(mostAtOnce, atOnce);
        await after(14_000);
        atOnce -= 1;
        return "AsRealKeys";
      },
      otherSide: async (line) => {
        await line.wait(500);
        await sayPieces(line, CHOICES);
        while (pressed.length === 0 && !line.isOver()) await line.wait(100);
        await sayPieces(line, ["For our hours this week, press one.", "For holidays, press two."]);
        await line.wait(22_000);
        line.hangUp();
      },
    });
    expect(pressed).toEqual(["2", "1"]);
    expect(mostAtOnce).toBe(1);
  }, LONG);

  test(`neither shows nor repeats a key when nobody knows whether it was pressed (${STORY})`, async () => {
    const pressed: string[] = [];
    const report = await pretendCall({
      ...dental((line) => playFor(line, holdTune(16), 10_000)),
      presses: (keys) => {
        pressed.push(keys);
        return Promise.resolve("NobodyKnows");
      },
    });
    expect(pressed).toEqual(["2"]);
    expect(keysShown(report)).toEqual([]);
    expect(report.keysHeard).toBe("");
  }, LONG);
});

describe("one key, and then it waits for what the line does", () => {
  test(`takes the rest of the old menu, which goes on behind the key, for no new question (${STORY})`, async () => {
    const pressed: string[] = [];
    const report = await pretendCall({
      errand: HOURS,
      menuAnswer: (said) => (/hours/i.test(said) ? "[KEYS 2]" : "[KEYS 9]"),
      longestMs: 60_000,
      presses: (keys) => {
        pressed.push(keys);
        return Promise.resolve("AsRealKeys");
      },
      otherSide: async (line) => {
        await line.wait(500);
        await sayPieces(line, CHOICES, 500);
        await sayPieces(line, CHOICES, 900);
        await line.wait(6000);
        line.hangUp();
      },
    });
    expect(pressed).toEqual(["2"]);
    expect(keysShown(report)).toEqual(["A menu: pressed 2"]);
  }, LONG);

  test(`does not believe that a whole menu was said in the moment since the key, when late ears bring the old one again (${STORY})`, () => {
    let step = 1000;
    const pressed: string[] = [];
    const keypad = createKeypad({
      press: (keys) => {
        pressed.push(keys);
        return Promise.resolve("AsRealKeys");
      },
      trouble: () => undefined,
      show: () => undefined,
      now: () => step * 20,
      steps: () => step,
    });
    const menu = `${WELCOME} ${CHOICES.join(" ")}`;
    expect(keypad.isOfTheOldMenu({ words: menu, fromStep: 200, toStep: 800 })).toBe(false);
    keypad.press("2", menu);
    step += 5;
    expect(keypad.isOfTheOldMenu({ words: menu, fromStep: step, toStep: step + 1 })).toBe(true);
    step += 600;
    expect(keypad.isOfTheOldMenu({ words: menu, fromStep: step - 590, toStep: step })).toBe(false);
    expect(pressed).toEqual(["2"]);
  });

  test(`takes somebody who picks up right behind the key with words of the menu for somebody (${STORY})`, async () => {
    const report = await pretendCall({
      ...dental(async (line) => {
        await personSays(line, "Billing.");
        await line.waitForWords(8000);
      }, ["For opening hours, press two.", "For billing, press one."]),
      menuAnswer: (said) => (/press/i.test(said) ? "[KEYS 1]" : "[PERSON]"),
    });
    expect(report.keysHeard).toBe("1");
    expect(report.uttered.filter(({ what }) => what === "greeting")).toHaveLength(1);
  }, LONG);

  test(`presses the next key for a menu that is said behind the first one (${STORY})`, async () => {
    const report = await pretendCall({
      errand: HOURS,
      menuAnswer: (said) => (/hours and appointments/i.test(said) ? "[KEYS 2]" : /this week/i.test(said) ? "[KEYS 1]" : "[WAIT]"),
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.wait(500);
        await sayPieces(line, CHOICES);
        if ((await line.waitForKeys(9000)) !== "2") return;
        await sayPieces(line, ["For our hours this week, press one.", "For holidays, press two."]);
        await line.waitForKeys(9000);
        line.hangUp();
      },
    });
    expect(report.keysHeard).toBe("21");
  }, LONG);
});

describe("a menu that was heard with holes", () => {
  test.each([
    [WITH_HOLES, ["2", "9"]],
    [`${WELCOME} ${WITH_HOLES}`, ["2", "9"]],
    ["Press one. Press two.", ["1", "2"]],
    ["Our menu has changed. Press one. For opening hours, press two.", ["1"]],
    [`${WELCOME} ${CHOICES.join(" ")}`, []],
    [PIECES.join(" "), []],
    ["Billing. Press one. Sales. Press two.", []],
    ["For sales or service, press one or two.", []],
    ["Press one for yes, or two for no.", []],
    ["Would you like to go on? Press one. To stop, press two.", []],
    ["You are next in line. Press one.", []],
  ])(`knows which keys have no meaning: "%s" (${STORY})`, (said, missed) => {
    expect(missedChoices(said)).toEqual(missed);
  });

  test(`knows a choice whose key was not heard, and never takes a whole menu for one (${STORY})`, () => {
    for (const said of ["For patient information, press For the emergency room, press", "For billing, press one. For sales, press", "To cancel, press. To go back, press star."]) {
      expect([said, missesAKey(said), whoSaid(said)]).toEqual([said, true, "menu"]);
    }
    for (const said of [CHOICES.join(" "), PIECES.join(" "), "Press one for yes, or two for no.", "To cancel, press to. For billing, press for."]) expect([said, missesAKey(said)]).toEqual([said, false]);
  });

  test(`knows the key that only plays the menu again (${STORY})`, () => {
    for (const [said, key] of [
      ["To hear this again, press nine.", "9"],
      ["For sales, press one. To repeat these options, press star.", "*"],
      ["Press one for sales, or press pound to hear this menu again.", "#"],
      ["To hear this again. Press nine. For sales, press one.", "9"],
      ["For repeat prescriptions, press two. To hear our opening hours, press three.", undefined],
      ["To hear this week's offers, press one.", undefined],
      ["To hear more options, press five. To hear our menu, press six.", undefined],
      ["If you would like to hear these options one more time, or to repeat the menu, press eight.", "8"],
    ] as const) {
      expect([said, keyThatPlaysItAgain(said)]).toEqual([said, key]);
    }
  });

  test(`begins with the words right before the first one that was heard (${STORY})`, async () => {
    let missed = 0;
    const report = await pretendCall({
      ...dental((line) => line.wait(500), ["Main menu.", "Sales,", "press one.", "Opening hours,", "press two."]),
      hearsLive: false,
      menuAnswer: (said) => (/opening hours,? press two/i.test(said) ? "[KEYS 2]" : "[WAIT]"),
      ears: (words) => {
        if (!/^(?:Main menu\.|Sales,)$/.test(words) || missed >= 2) return words;
        missed += 1;
        return "";
      },
    });
    expect(report.keysHeard).toBe("2");
    expect(report.earsSent.at(-1)).toBe("Main menu. Sales, press one. Opening hours, press two.");
  }, LONG);

  const earsWithHoles = (holesFor: number) => {
    let missed = 0;
    return (words: string): string => {
      if (!/^(?:For opening hours and appointments,|To hear this again,)$/.test(words) || missed >= holesFor) return words;
      missed += 1;
      return "";
    };
  };

  test(`listens once more to the sound that it kept, and then presses the right key (${STORY})`, async () => {
    const report = await pretendCall({ ...dental((line) => line.wait(500), [WELCOME, ...PIECES]), hearsLive: false, ears: earsWithHoles(2) });
    expect(report.keysHeard).toBe("2");
    expect(keysShown(report)).toEqual(["A menu: pressed 2"]);
    expect(report.earsSent.at(-1)).toContain("For opening hours and appointments, press two.");
    expect(report.prompts.every(({ said }) => missedChoices(said).length === 0)).toBe(true);
  }, LONG);

  test(`hears the short and soft words of the same machine, and takes them for nobody behind it (${STORY})`, async () => {
    const report = await pretendCall({
      ...dental(() => Promise.resolve(), []),
      hearsLive: false,
      otherSide: async (line) => {
        await line.wait(500);
        for (const words of [WELCOME, ...PIECES]) {
          await line.play(atLoudness(speech(words, TALKERS.menu, false), words.startsWith("press") ? -33 : -18), "recording", words);
          await line.wait(450);
        }
        await line.wait(1500);
        line.hangUp();
      },
    });
    expect(report.earsSent.filter((heard) => PIECES.some((words) => words === heard))).toEqual([...PIECES]);
  }, LONG);

  test(`never guesses a key when the sound does not help, and waits until the menu is said again (${STORY})`, async () => {
    const choices = PIECES.slice(0, 4);
    const report = await pretendCall({
      ...dental(async (line, keys) => {
        if (keys !== undefined) return;
        await sayPieces(line, choices);
        await line.waitForKeys(12_000);
      }, choices),
      menuAnswer: () => "[KEYS 2]",
      hearsLive: false,
      ears: (words) => (words === WITH_HOLES || words.split(" ").length > 6 ? "For billing. Press one. Press two." : earsOnce(words)),
    });
    expect(report.keysHeard).toBe("2");
    expect(report.prompts[0]?.prompt).toContain("The ears missed what these keys are for: 2.");
    const [, heardAgain] = report.voices.filter(({ words }) => words.startsWith("For opening hours"));
    expect(report.uttered.find(({ what }) => what === "keys")?.atMs).toBeGreaterThan(heardAgain?.toMs ?? Number.POSITIVE_INFINITY);
  }, LONG);

  const heardBefore = new Set<string>();
  const earsOnce = (words: string): string => {
    if (!words.startsWith("For opening hours") || heardBefore.has(words)) return words;
    heardBefore.add(words);
    return "";
  };

  test(`presses the key for hearing it again when something was missed, at most twice, and no other key (${STORY})`, async () => {
    const thinks = (answer: string) => createMenuDesk({ errand: HOURS, isTrue: () => true, think: () => Promise.resolve(answer) });
    const said = "Press one. For billing, press two. To hear this again, press nine.";
    for (const answer of ["[KEYS 1]", "[WAIT]", "[KEYS 9]"]) {
      const desk = thinks(answer);
      for (const times of [1, 2, 3]) {
        const step = await desk.ask({ said, mayBeAMenu: true, isOver: true });
        expect([answer, times, step]).toEqual([answer, times, times > 2 ? { kind: "wait" } : { kind: "press", keys: "9" }]);
        if (step.kind === "press") desk.wasPressed(step.keys, said);
      }
    }
    expect(await thinks("[KEYS 2]").ask({ said, mayBeAMenu: true, isOver: false })).toEqual({ kind: "press", keys: "2" });
    expect(await thinks("[WAIT]").ask({ said: `${said} Otherwise, please stay on the line.`, mayBeAMenu: true, isOver: true })).toEqual({ kind: "wait" });
  });

  test(`does not play a menu again that was understood, unless nothing else fits (${STORY})`, async () => {
    const answers = ["[KEYS 9]", "[KEYS 2]"];
    const prompts: string[] = [];
    const desk = createMenuDesk({
      errand: HOURS,
      isTrue: () => true,
      think: (prompt) => {
        prompts.push(prompt);
        return Promise.resolve(answers.shift() ?? "[KEYS 9]");
      },
    });
    const said = CHOICES.join(" ");
    expect(await desk.ask({ said, mayBeAMenu: true, isOver: true })).toEqual({ kind: "press", keys: "2" });
    expect(prompts[1]).toContain(ONLY_PLAYS_IT_AGAIN);
    expect(await desk.ask({ said, mayBeAMenu: true, isOver: false })).toEqual({ kind: "wait" });
    expect(await desk.ask({ said, mayBeAMenu: true, isOver: true })).toEqual({ kind: "press", keys: "9" });
  });
});

describe("live ears that go away", () => {
  const hours = "Front desk, this is Anna, how can I help you today?";

  test(`loses no word that was said while the live ears were still opening, and tries them again (${STORY})`, async () => {
    const pieces = [CHOICES[0], CHOICES[1], "For everything else, press three."];
    const report = await pretendCall({
      errand: HOURS,
      menuAnswer: (said) => (/billing.*hours.*three/i.test(said) ? "[KEYS 2]" : "[WAIT]"),
      liveEarsSayNothingUntilMs: 4200,
      liveEarsBreakAtMs: 4200,
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.wait(300);
        await sayPieces(line, pieces);
        await line.waitForKeys(9000);
        await playFor(line, holdTune(16), 8000);
        await line.wait(300);
        await personSays(line, hours);
        await sayGoodbye(line);
      },
    });
    expect(report.keysHeard).toBe("2");
    expect(report.liveLines).toBe(2);
    const menuEnds = report.voices.find(({ words }) => words === pieces.at(-1))?.toMs ?? 0;
    expect((report.uttered.find(({ what }) => what === "keys")?.atMs ?? Number.POSITIVE_INFINITY) - menuEnds).toBeLessThan(4000);
    expect(report.logged.some((text) => text.includes("live ears went away"))).toBe(true);
    expect(report.uttered.filter(({ what }) => what === "greeting")).toHaveLength(1);
    expect(report.earsSent.filter((words) => words === hours)).toHaveLength(1);
  }, LONG);

  test(`goes on with them in the middle of a menu, and the key does not come later because of it (${STORY})`, async () => {
    const report = await pretendCall({
      ...dental((line) => line.wait(500), [WELCOME, ...PIECES]),
      liveEarsSayNothingUntilMs: 3100,
      liveEarsBreakAtMs: 3100,
    });
    expect(report.liveLines).toBe(2);
    expect(report.keysHeard).toBe("2");
    const menuEnds = Math.max(...report.voices.map(({ toMs }) => toMs));
    expect((report.uttered[0]?.atMs ?? Number.POSITIVE_INFINITY) - menuEnds).toBeLessThan(3500);
  }, LONG);

  test(`does not send words again that it has already taken from the live ears (${STORY})`, async () => {
    let step = 0;
    let voiceSince: number | undefined;
    let tell: ((heard: LiveHeard) => void) | undefined;
    const spans: { readonly fromMs: number; readonly toMs: number }[] = [];
    const turns: string[] = [];
    const ears = createEars({
      rate: 8000,
      listen: (news) => {
        tell = news;
        return { play: () => undefined, rest: () => undefined, close: () => undefined };
      },
      hear: (_, span) => {
        spans.push(span);
        return Promise.resolve("and a table");
      },
      steps: () => step,
      voiceSince: () => voiceSince,
      voiceBegan: () => undefined,
      theyStillTalk: () => false,
      onTurn: ({ words }) => turns.push(words),
      onTrouble: () => undefined,
      onGone: () => undefined,
    });
    ears.keep(new Int16Array(8000 * 20));
    ears.follow(true, true);
    step = 100;
    voiceSince = 90;
    tell?.({ kind: "began" });
    step = 200;
    tell?.({ kind: "draft", words: "We have two" });
    ears.takeTheDraft();
    step = 260;
    tell?.({ kind: "gone", cause: new Error("The line broke off.") });
    voiceSince = undefined;
    step = 320;
    ears.take({ fromStep: 80, toStep: 300, isMusic: false });
    await Promise.resolve();
    expect(spans).toMatchObject([{ fromMs: 4000, toMs: 6000 }]);
    expect(turns[0]).toBe("We have two");
  });

  test(`hears nothing twice when they go away in the middle of a sentence (${STORY})`, async () => {
    const report = await pretendCall({
      errand: HOURS,
      liveEarsBreakAtMs: 1900,
      longestMs: 30_000,
      otherSide: async (line) => {
        await line.wait(500);
        await personSays(line, hours);
        await sayGoodbye(line);
      },
    });
    expect(report.earsSent.filter((words) => words !== "")).toEqual([hours]);
  }, LONG);

  test(`does not try them again when they refuse (${STORY})`, async () => {
    let asked = 0;
    const report = await pretendCall({
      errand: HOURS,
      longestMs: 40_000,
      liveEarsRefuse: new HostedTrouble("NOT_OPEN", "Live listening is not open."),
      hearsPiece: (words) => {
        asked += 1;
        return words;
      },
      otherSide: async (line) => {
        await line.wait(500);
        await personSays(line, hours);
        await line.waitForWords(6000);
        await line.wait(20_000);
      },
    });
    expect(asked).toBe(1);
    expect(report.liveLines).toBe(1);
    expect(report.logged).toEqual([]);
  }, LONG);
});

describe("the last word that comes late", () => {
  test(`knows a sentence that is not finished, and words that say nothing new (${STORY})`, () => {
    expect(["Hi, this is Priya. How can I help", "Who am I speaking with and", "What is your"].map(isPlainlyNotFinished)).toEqual([true, true, true]);
    expect(["How can I help you?", "Can you wait for me?", "Front desk, this is Anna", "We are open from nine to four."].map(isPlainlyNotFinished)).toEqual([false, false, false, false]);
    for (const [before, words] of [["How can I help", "you?"], ["How can I help", "you today?"], ["Could you hold", "please?"], ["How can I help", "you this morning?"]] as const) expect([words, saysSomethingNew(words, before)]).toEqual([words, false]);
    for (const [before, words] of [["Can you come", "today?"], ["We are open until", "nine"], ["Is that", "okay or not?"], ["So we said", "no."]] as const) expect([words, saysSomethingNew(words, before)]).toEqual([words, true]);
  });

  const asks = (words: string, lateLastWord: string, thenSays = ""): PretendCall => ({
    errand: HOURS,
    lateLastWord,
    longestMs: 40_000,
    otherSide: async (line) => {
      await line.wait(500);
      await personSays(line, "Hello, Oak Street Dental.");
      await line.waitForWords(6000);
      await line.wait(600);
      await personSays(line, words);
      if (thenSays !== "") {
        await line.wait(900);
        await personSays(line, thenSays);
      }
      await line.waitForWords(8000);
      await line.wait(6000);
    },
  });

  test(`answers a question once although its last word comes a second later (${STORY})`, async () => {
    const report = await pretendCall(asks("Sure, and how can I help you?", "you?"));
    expect(report.uttered.filter(({ what }) => what === "answer")).toHaveLength(1);
  }, LONG);

  test(`answers a late word that says something new (${STORY})`, async () => {
    const heard: string[] = [];
    await pretendCall({
      ...asks("Would you like to come at nine?", "nine?"),
      answersWith: (words) => {
        heard.push(words);
        return "Yes, please.";
      },
    });
    expect(heard.at(-1)).toContain("nine?");
  }, LONG);

  const comesAfterTheMusic = (words: string, lateLastWord: string): PretendCall => ({
    errand: HOURS,
    lateLastWord,
    longestMs: 40_000,
    otherSide: async (line) => {
      await line.wait(500);
      await record(line, "Your call is important to us. Please stay on the line.", TALKERS.announcer, MADE);
      await playFor(line, holdTune(16), 9000);
      await line.wait(300);
      await personSays(line, words);
      await line.waitForWords(8000);
      await line.wait(6000);
    },
  });
  const quietBeforeTheGreeting = (report: CallReport): number => (report.uttered[0]?.atMs ?? 0) - (report.voices.find(({ truth }) => truth === "person")?.toMs ?? 0);

  test(`waits a moment for the last word of their first sentence, and greets them once (${STORY})`, async () => {
    const report = await pretendCall({ ...comesAfterTheMusic("Hi, Oak Street Dental, this is Priya. May I have your name?", "name?"), lastWordIsLateMs: 1200 });
    expect(report.uttered.map(({ what }) => what)).toEqual(["greeting", "errand"]);
    expect(quietBeforeTheGreeting(report)).toBeGreaterThan(1300);
  }, LONG);

  test(`greets who offers help at once, and a late "you?" changes nothing (${STORY})`, async () => {
    const report = await pretendCall(comesAfterTheMusic("Hi, Oak Street Dental, this is Priya. How can I help you?", "you?"));
    expect(report.uttered.map(({ what }) => what)).toEqual(["greeting", "errand"]);
    expect(quietBeforeTheGreeting(report)).toBeLessThan(1200);
  }, LONG);
});
