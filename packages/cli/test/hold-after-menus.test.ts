import { describe, expect, test } from "vitest";
import { RINGING, playFor, pretendCall, record, sayGoodbye, type Caller } from "./hold-calls.ts";
import { FIRST_WORDS, type CallReport, type OtherSide } from "./hold-line.ts";
import { TALKERS, atLoudness, holdTune, lineTone, quiet, speech, sungTune, type Talker } from "./hold-sounds.ts";

const STORY = 'spec/call/hold.md, "Story: Wait on hold and get through a menu"';
const LONG = 120_000;
const MADE: Caller = { macVoices: false };
const STAY = "Thanks for calling Hollis Furniture. For Spanish, press two. Otherwise, please stay on the line, and somebody will help you.";
const BLENDER = "Can I return a blender without the receipt?";

const said = (report: CallReport) => report.uttered.map(({ what, text }) => [what, text]);
const linesOf = (report: CallReport) => report.shown.map(({ line }) => line);
const personSays = (line: OtherSide, words: string, talker: Talker = TALKERS.doctor) => line.play(speech(words, talker, false), "person", words);
const ring = (line: OtherSide, times: number, pauseMs = 1500) => line.play(lineTone(RINGING, 2000, pauseMs, times), "ringing");

describe("a person right behind a menu", () => {
  const nothing = () => Promise.resolve();
  test.each([
    ["at once", (line: OtherSide) => line.wait(1200), "Customer care, this is Priya, who am I speaking with?"],
    ["after four quiet seconds", (line: OtherSide) => line.wait(4000), "Deliveries, this is Lucia, can I have your order number or last name?"],
    ["after one ring", (line: OtherSide) => line.wait(4000).then(() => ring(line, 1)), "Customer care, this is Priya, who am I speaking with?"],
    ["after one ring right behind the menu", (line: OtherSide) => line.wait(500).then(() => ring(line, 1, 400)), "Customer care, this is Priya, who am I speaking with?"],
    ["after two whole rings", (line: OtherSide) => line.wait(3000).then(() => ring(line, 2, 4000)), "Customer care, this is Priya, who am I speaking with?"],
    ["with two words behind a ring", (line: OtherSide) => line.wait(500).then(() => ring(line, 1)), "Customer care?"],
    ["with two words and no ring", (line: OtherSide) => line.wait(1600), "Customer care?"],
    ["after music", (line: OtherSide) => playFor(line, holdTune(16), 20_000).then(nothing), "Hi, thanks for holding, this is Priya."],
  ])(`hears first for whom Bluebox calls, and never what belongs to a machine: %s (${STORY})`, async (_when, before, words) => {
    const report = await pretendCall({
      errand: BLENDER,
      menuAnswer: (heard) => (/priya|lucia|customer care\?$/i.test(heard) && /press/i.test(heard) ? "John" : "[WAIT]"),
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.wait(500);
        await record(line, STAY, TALKERS.menu, MADE);
        await before(line);
        await personSays(line, words);
        await sayGoodbye(line);
      },
    });
    expect(said(report)).toEqual([
      ["greeting", FIRST_WORDS],
      ["errand", BLENDER],
    ]);
    expect(linesOf(report)).toContain("Somebody is there");
  }, LONG);

  test(`is heard behind a short ring although the menu only named keys and no long pause came (${STORY})`, async () => {
    const report = await pretendCall({
      errand: BLENDER,
      menuAnswer: (heard) => (/front desk/i.test(heard) && !/press/i.test(heard) ? "[PERSON]" : "[WAIT]"),
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.wait(500);
        await record(line, "For Spanish, press two. For opening hours, press one.", TALKERS.menu, MADE);
        await line.wait(300);
        await line.play(lineTone(RINGING, 900, 300, 1), "ringing");
        await personSays(line, "Front desk.");
        await sayGoodbye(line);
      },
    });
    expect(said(report).map(([what]) => what)).toEqual(["greeting", "errand"]);
    expect(report.prompts.filter(({ said: heard }) => /press/i.test(heard) && /front desk/i.test(heard))).toEqual([]);
  }, LONG);

  test(`gets no key into their ear when the ringing came before the key (${STORY})`, async () => {
    const report = await pretendCall({
      errand: BLENDER,
      menuAnswer: (heard) => (/press/i.test(heard) ? "[KEYS 2]" : "[WAIT]"),
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.wait(500);
        await record(line, STAY, TALKERS.menu, MADE);
        await line.wait(1500);
        await ring(line, 1, 3600);
        await personSays(line, "Customer care, this is Priya, who am I speaking with?");
        await sayGoodbye(line);
      },
    });
    expect(said(report).map(([what]) => what)).toEqual(["greeting", "errand"]);
  }, LONG);

  test(`is not taken for one while a menu only pauses long between two choices (${STORY})`, async () => {
    const asked: string[] = [];
    const report = await pretendCall({
      errand: BLENDER,
      menuAnswer: (heard) => {
        asked.push(heard);
        return /returns, press three/i.test(heard) ? "[KEYS 3]" : "[WAIT]";
      },
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.wait(500);
        await record(line, "For opening hours, press one.", TALKERS.menu, MADE);
        await line.wait(3200);
        await record(line, "And for everybody who has questions about returns,", TALKERS.menu, MADE);
        await line.wait(500);
        await record(line, "press three.", TALKERS.menu, MADE);
        await line.waitForKeys(8000);
        line.hangUp();
      },
    });
    expect(report.keysHeard).toBe("3");
    expect(said(report).map(([what]) => what)).toEqual(["keys"]);
    expect(asked.at(-1)).toContain("For opening hours, press one.");
  }, LONG);
});

describe("waiting behind a menu", () => {
  test.each([-20, -26])(`shows that it is on hold when music follows a menu that asked to stay on the line, at %i decibels (${STORY})`, async (loudness) => {
    const tune = atLoudness(holdTune(16), loudness);
    const report = await pretendCall({
      errand: BLENDER,
      longestMs: 90_000,
      otherSide: async (line) => {
        await line.wait(500);
        await record(line, STAY, TALKERS.menu, MADE);
        await line.wait(200);
        await playFor(line, tune, 70_000);
        line.hangUp();
      },
    });
    expect(linesOf(report)).toEqual(["A menu is talking", "On hold", "On hold for 1 minute"]);
    expect(report.uttered).toEqual([]);
  }, LONG);
});

describe("music after somebody has put the call on hold", () => {
  const SONGS = { "a tune": holdTune(16), "a song with a singer": sungTune(16, 5) } as const;
  const RINGS = { "no ring": quiet(0), "one ring": lineTone(RINGING, 2000, 1000, 1) } as const;
  test.each(
    (["a tune", "a song with a singer"] as const).flatMap((song) =>
      (["no ring", "one ring"] as const).flatMap((ringing) => [-22, -28, -36].map((loudness) => [song, ringing, loudness] as const)),
    ),
  )(`is hold music, and whoever comes back hears again for whom Bluebox calls: %s behind %s, at %i decibels (${STORY})`, async (song, ringing, loudness) => {
    const report = await pretendCall({
      errand: "Is the prescription for Rosa Delgado ready to pick up?",
      longestMs: 90_000,
      otherSide: async (line) => {
        await line.wait(400);
        await line.play(RINGS[ringing], "ringing");
        await personSays(line, "Pharmacy, can you hold for just a second?");
        await line.waitForWords(8000);
        await line.wait(300);
        await playFor(line, atLoudness(SONGS[song], loudness), 9000);
        await line.wait(400);
        await personSays(line, "Hi, thanks for holding. What can I do for you?");
        await sayGoodbye(line);
      },
    });
    expect(said(report).map(([what]) => what)).toEqual(["greeting", "errand", "greeting", "errand"]);
    expect(linesOf(report)).toContain("On hold");
  }, LONG);

  test.each([-22, -28])(`is hold music also when it rang before and nobody said a word about waiting, at %i decibels (${STORY})`, async (loudness) => {
    const report = await pretendCall({
      errand: "Is the prescription for Rosa Delgado ready to pick up?",
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.wait(400);
        await line.play(RINGS["one ring"], "ringing");
        await personSays(line, "Pharmacy, this is Priya, how can I help you?");
        await line.waitForWords(8000);
        await line.wait(300);
        await playFor(line, atLoudness(SONGS["a tune"], loudness), 9000);
        await line.wait(400);
        await personSays(line, "Hi, this is Tom, what can I do for you?");
        await sayGoodbye(line);
      },
    });
    expect(said(report).map(([what]) => what)).toEqual(["greeting", "errand", "greeting", "errand"]);
  }, LONG);

  test(`stays the radio of a shop while nobody has asked to wait (${STORY})`, async () => {
    const report = await pretendCall({
      errand: "Is the blue lamp in stock?",
      longestMs: 60_000,
      otherSide: async (line) => {
        await line.play(RINGS["one ring"], "ringing");
        const radio = line.loop(atLoudness(holdTune(16), -36), "person");
        await personSays(line, "Lamp shop, this is Priya, how can I help you?");
        await line.waitForWords(8000);
        await line.wait(2500);
        await personSays(line, "Yes, we have two of them here.");
        await sayGoodbye(line);
        radio();
      },
    });
    expect(said(report).map(([what]) => what)).toEqual(["greeting", "errand", "answer"]);
  }, LONG);
});

describe("the question before its keys", () => {
  test.each([
    ["a survey", ["Before we connect you, would you be willing to stay on the line after your call for a short survey?", "Press one for yes, or two for no."], "survey", "2"],
    ["a fee", ["There is a fee of thirty five dollars when you speak to somebody tonight.", "Press one to accept, or two to leave a message."], "fee", "2"],
    ["a call back", ["The next available agent will be with you in forty minutes. We can call you back instead.", "Press one for a call back, or two to keep your place in line."], "forty minutes", "2"],
  ])(`reaches the brain together with them: %s (${STORY})`, async (_what, [question = "", keys = ""], word, key) => {
    const report = await pretendCall({
      errand: BLENDER,
      menuAnswer: (heard) => (heard.includes(word) && /press/i.test(heard) ? `[KEYS ${key}]` : "[WAIT]"),
      longestMs: 40_000,
      otherSide: async (line) => {
        await line.wait(500);
        await record(line, question, TALKERS.menu, MADE);
        await line.wait(700);
        await record(line, keys, TALKERS.menu, MADE);
        await line.waitForKeys(9000);
        line.hangUp();
      },
    });
    const atTheKeys = report.prompts.filter(({ said: heard }) => heard.includes("ress one"));
    expect(atTheKeys.length).toBeGreaterThan(0);
    expect(atTheKeys.filter(({ said: heard }) => !heard.includes(word))).toEqual([]);
    expect(report.keysHeard).toBe(key);
    expect(new Set(report.recorded).size).toBe(report.recorded.length);
    expect(report.recorded.filter((words) => words.includes(word))).toHaveLength(1);
  }, LONG);
});
