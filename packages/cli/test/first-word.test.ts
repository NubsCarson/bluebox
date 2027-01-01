// spec/call/hold.md, "Story: Wait on hold and get through a menu / Whoever talks while Bluebox speaks is heard from the first word"
import { describe, expect, test } from "vitest";
import { RATE, TALKERS, join, madeSpeech, quiet } from "./hold-sounds.ts";
import { wordsHeard } from "./pretend-ears.ts";
import { slowCall, voiceFor } from "./slow-line.ts";

const STORY = 'spec/call/hold.md, "Story: Wait on hold and get through a menu"';
const LONG = 120_000;
const HELLO = "Luigi's, this is Anna. How can I help you?";
const OFFER = "Seven is full, but I have a table at seven thirty.";
const BOOKED = "Okay, a table for four on Friday at seven thirty. See you then.";
const PIECES_OF_ALL = ["Luigi's, this is Anna.", "How can I help you?", OFFER, "Okay, a table for four on Friday at seven thirty.", "See you then."];
const PHASES = [0, 20, 40, 60, 80] as const;
const atHello = { atMs: 500, words: HELLO };

describe("nobody loses the first word", () => {
  test.each([20, 120])(`who goes on after a short pause is not talked over, when the ears need %i ms (${STORY})`, async (earsMs) => {
    for (const phase of PHASES) {
      for (const looksAfterMs of PHASES) {
        const { said } = await slowCall({ they: [{ ...atHello, atMs: 500 + phase }], lastsMs: 5500, earsMs, looksAfterMs });
        expect(said("greet"), `${String(phase)} ms later, looked at after ${String(looksAfterMs)} ms`).toEqual([HELLO]);
      }
    }
  }, LONG);

  test.each([true, false])(`who answers before Bluebox has finished is heard from the first word, on the Mac: %s (${STORY})`, async (isOnTheMac) => {
    for (const earlyMs of [-200, 200, 400, 600, 900, 1500, 2500]) {
      const { said } = await slowCall({ they: [atHello, { atMs: 9000 - earlyMs, words: OFFER }], we: [{ fromMs: 5200, toMs: 9000 }], lastsMs: 14_500, isOnTheMac });
      expect(said("answer"), `${String(earlyMs)} ms too early`).toEqual([OFFER]);
    }
  }, LONG);

  test.each([60, 150, 300, 600, 1500])(`who began %i ms before Bluebox did is heard from the first word (${STORY})`, async (beforeMs) => {
    for (const phase of PHASES) {
      const { said } = await slowCall({ they: [atHello, { atMs: 6000 - beforeMs + phase, words: OFFER }], we: [{ fromMs: 6000, toMs: 8000 }], lastsMs: 12_500 });
      expect(said("answer")).toEqual([OFFER]);
    }
  }, LONG);

  test(`who began before Bluebox and went on behind it is no crowd, so what they say later is not cut inside a word (${STORY})`, async () => {
    for (const earsMs of [20, 120, 300]) {
      for (const phase of PHASES) {
        const { pieces } = await slowCall({
          they: [{ ...atHello, atMs: 500 + phase }, { atMs: 8000 + phase, words: OFFER }, { atMs: 15_000 + phase, words: BOOKED }],
          we: [{ fromMs: 4660, toMs: 6400 }, { fromMs: 11_700, toMs: 13_700 }],
          lastsMs: 21_000,
          earsMs,
        });
        expect(pieces).toEqual(PIECES_OF_ALL);
      }
    }
  }, LONG);

  test.each([6, 14])(`after %i seconds of hold music that is over nothing they say is cut inside a word (${STORY})`, async (seconds) => {
    for (const quietMs of [200, 800]) {
      for (const phase of PHASES) {
        const first = 1000 + seconds * 1000 + quietMs + phase;
        const { pieces } = await slowCall({
          they: [{ atMs: first, words: HELLO }, { atMs: first + 8500, words: OFFER }, { atMs: first + 15_500, words: BOOKED }],
          music: { fromMs: 1000, seconds },
          we: [{ fromMs: first + 4500, toMs: first + 7600 }, { fromMs: first + 13_100, toMs: first + 14_600 }],
          lastsMs: first + 21_500,
        });
        expect(pieces.filter(Boolean)).toEqual(PIECES_OF_ALL);
      }
    }
  }, LONG);

  test(`a whole sentence under the voice of Bluebox gets its answer when Bluebox has finished, and a mhm is only a nod (${STORY})`, async () => {
    const under = (words: string) => slowCall({ they: [atHello, { atMs: 5600, words }], we: [{ fromMs: 5000, toMs: 10_000 }], lastsMs: 12_000 });
    const closed = await under("Sorry, we are closed today.");
    expect(closed.said("answer")).toEqual(["Sorry, we are closed today."]);
    expect(closed.did.at(-1)?.atMs).toBeGreaterThan(10_000);
    const nod = await under("Mhm.");
    expect(nod.pieces.at(-1)).toBe("Mhm.");
    expect(nod.said("answer")).toEqual([]);
  }, LONG);

  test(`on the Mac the talk gets such words at once, so that they can stop Bluebox (${STORY})`, async () => {
    const overUs: string[] = [];
    const { said } = await slowCall({
      they: [atHello, { atMs: 5600, words: "Sorry, we are closed today." }],
      we: [{ fromMs: 5000, toMs: 10_000 }],
      lastsMs: 9000,
      host: { theyTalkedOverUs: (words) => overUs.push(words) },
    });
    expect(overUs).toEqual(["Sorry, we are closed today."]);
    expect(said("answer")).toEqual([]);
  }, LONG);

  test(`somebody else in their room who talks under the voice of Bluebox is not them (${STORY})`, async () => {
    const under = (decibels?: number) => slowCall({ they: [atHello, { atMs: 5600, words: "Sorry, we are closed today.", ...(decibels === undefined ? {} : { decibels }) }], we: [{ fromMs: 5000, toMs: 10_000 }], lastsMs: 12_000 });
    expect((await under()).pieces).toContain("Sorry, we are closed today.");
    expect((await under(-32)).pieces).not.toContain("Sorry, we are closed today.");
  }, LONG);

  test(`the own last words that come back from the line are nobody (${STORY})`, async () => {
    const { pieces, said } = await slowCall({
      they: [atHello, { atMs: 8000, words: "four on Friday at seven" }],
      we: [{ fromMs: 5200, toMs: 9200 }],
      lastsMs: 12_000,
      host: { isOurEcho: (words) => "Do you have a table for four on Friday at seven?".includes(words) },
    });
    expect(pieces.at(-1)).toBe("four on Friday at seven");
    expect(said("answer")).toEqual([]);
  }, LONG);
});

describe("the live ears and the sound of the line", () => {
  const theyAreThere = [
    { atMs: 800, heard: { kind: "began" } },
    { atMs: 4700, heard: { kind: "said", words: HELLO } },
  ] as const;

  test(`live ears get every bit of the line once, also while Bluebox speaks (${STORY})`, async () => {
    const { line, playedLive, pieces } = await slowCall({ they: [atHello, { atMs: 8400, words: OFFER }], we: [{ fromMs: 5200, toMs: 9000 }], lastsMs: 14_000, liveEarsTell: theyAreThere });
    expect(playedLive.length).toBeGreaterThan(line.length - 16_000);
    expect(playedLive).toEqual(line.slice(line.length - playedLive.length));
    expect(pieces).toEqual([]);
  }, LONG);

  test(`what was said under the voice of Bluebox is not lost when the live ears go away (${STORY})`, async () => {
    const { pieces, said } = await slowCall({
      they: [atHello, { atMs: 6000, words: "Sorry, we are closed today." }],
      we: [{ fromMs: 5200, toMs: 9500 }],
      lastsMs: 12_000,
      liveEarsTell: [...theyAreThere, { atMs: 9000, heard: { kind: "gone", cause: new Error("The line broke off.") } }],
    });
    expect(pieces).toEqual(["Sorry, we are closed today."]);
    expect(said("answer")).toEqual(["Sorry, we are closed today."]);
  }, LONG);

  test(`words that the live ears have given do not come a second time when they go away right after (${STORY})`, async () => {
    const [began] = theyAreThere;
    const { pieces, said } = await slowCall({
      they: [atHello],
      lastsMs: 8000,
      liveEarsTell: [began, { atMs: 4200, heard: { kind: "said", words: HELLO } }, { atMs: 5500, heard: { kind: "gone", cause: new Error("The line broke off.") } }],
    });
    expect(pieces).toEqual([]);
    expect(said("greet")).toEqual([HELLO]);
  }, LONG);

  test.each([
    [300, true],
    [600, true],
    [900, true],
    [350, false],
  ] as const)(`sound that comes %i ms late and then all at once is no silence, on the Mac: %s (${STORY})`, async (lateMs, isOnTheMac) => {
    for (const phase of [0, 100, 200, 300, 400, 500]) {
      const from = 1000 + phase;
      const { pieces } = await slowCall({ they: [{ atMs: 500, words: BOOKED }], lastsMs: 8000, isOnTheMac, lateBy: (atMs) => (atMs > from && atMs <= from + lateMs ? from + lateMs - atMs : 0) });
      expect(pieces).toEqual(PIECES_OF_ALL.slice(-2));
    }
  }, LONG);
});

describe("the pretend ears", () => {
  test(`the pretend ears hear a first word that stands alone, so a red test means a lost word (${STORY})`, () => {
    const okay = madeSpeech(BOOKED, TALKERS.desk.made).slice(0, 0.24 * RATE);
    expect(wordsHeard(join(quiet(180), okay), RATE, [voiceFor(BOOKED)])).toBe("Okay,");
  });
});
