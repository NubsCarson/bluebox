// spec/call/quick.md, "Story: Answer at once, and only when they are done / After they got through it answers them and goes on from where it was, and never begins the same sentence again"
import { describe, expect, test } from "vitest";
import { afterBeingCutOff, asksForItAgain, brokenOffAgain, mayBecomeAMhm, onlyTheRest, restOf, soundsDone, type BrokenOff } from "../src/live-going-on.ts";
import { FIRST, OPENING, pretendCall, type Reply } from "./live-talk-rig.ts";

const STORY = 'spec/call/quick.md, "Story: Answer at once, and only when they are done"';
const QUESTION = "If she comes on Friday at seven, how long would the whole thing take?";
const broken = (...heard: readonly string[]): BrokenOff => ({ heard, rest: "" });

describe(`what of a sentence is said again (${STORY})`, () => {
  test.each([
    ["I will write down a four…", "I will write down a four and say you were emotional.", "And say you were emotional."],
    ["Do you have a table for four on…", "Do you have a table for four on Friday at seven?", "On Friday at seven?"],
    ["Last question: if I took your job…", "If I took your job tomorrow, how long until somebody noticed?", "Tomorrow, how long until somebody noticed?"],
    ["It is for four people on Friday.", "It is for four people on Friday.", ""],
    ["It is for four people on Friday and they would like…", "It is for four people on Friday.", ""],
    ["I don't have the last name, does it work…", "I don't have the last name, but seven on Friday works.", "But seven on Friday works."],
    ["Would it be possible to come on…", "Would it be possible to get the bike today?", "Would it be possible to get the bike today?"],
    ["I am sorry…", "I am sorry, I will write eleven.", "I am sorry, I will write eleven."],
    ["I…", "I asked how many it is for.", "I asked how many it is for."],
    ["Would Friday at seven…", "Seven works for Rose.", "Seven works for Rose."],
  ])('after "%s" the sentence "%s" is said as "%s"', (heard, sentence, spoken) => {
    expect(onlyTheRest(broken(heard), false, sentence)).toBe(spoken);
    expect(onlyTheRest(broken(heard), true, sentence)).toBe(sentence);
  });

  test("the words of every time they got through count, and what nobody heard is kept", () => {
    const first = brokenOffAgain(undefined, "If I took your job…", "tomorrow, how long until somebody noticed?");
    const second = brokenOffAgain(first, "I will write down eleven for…", "");
    expect(second).toEqual({ heard: ["If I took your job…", "I will write down eleven for…"], rest: "tomorrow, how long until somebody noticed?" });
    expect(brokenOffAgain(second, "", "Something else.")).toBe(second);
    expect(restOf("Do you have a table for four on Friday at seven?", "Do you have a table for four on…")).toBe("on Friday at seven?");
    expect(restOf("Seven works.", "")).toBe("Seven works.");
  });

  test("the brain is told what they heard and what not", () => {
    expect(afterBeingCutOff(undefined, "Hm?")).toBe("");
    const told = afterBeingCutOff({ heard: ["Would Friday…"], rest: "at seven work?" }, "We close at six.");
    expect(told).toContain('They heard only: "Would Friday…" They did not hear: "at seven work?"');
    expect(told).toContain("First answer what they say now.");
    expect(afterBeingCutOff({ heard: ["Would Friday…"], rest: "" }, "Sorry, what was that?")).toContain("say it once more, whole and shorter");
  });

  test("it knows who asks for it again, whose sentence was not finished, and what may still become a mhm", () => {
    for (const again of ["What?", "What what?", "Sorry?", "What did you say?", "Can you repeat that please?", "I didn't catch that.", "Wait, you're breaking up.", "Hello?", "Huh?", "Sorry, say that again."]) expect(asksForItAgain(again), again).toBe(true);
    for (const other of ["What is it about?", "I said eleven.", "Sorry, we are closed on Friday.", "What time?", "For how many people?", "No."]) expect(asksForItAgain(other), other).toBe(false);
    for (const done of ["What is 2 plus 3?", "None.", "We close at 5.", "It costs $120.", "We open at 1030.", "Seven works."]) expect(soundsDone(done), done).toBe(true);
    for (const open of ["The number is five five five", "It is 415, 555.", "We have seven and", "On Friday,", "Let me see, the", "It's 5, 5, 5."]) expect(soundsDone(open), open).toBe(false);
    expect([mayBecomeAMhm("All"), mayBecomeAMhm("Got"), mayBecomeAMhm("No"), mayBecomeAMhm("What")]).toEqual([true, true, false, false]);
  });
});

describe(`they get through, and it goes on from where it was (${STORY})`, () => {
  const reply = (...sentences: readonly string[]): Reply => ({ sentences });
  const sayUntil = async (call: ReturnType<typeof pretendCall>, words: string, playedMs: number) => {
    while (call.wordsHeard().at(-1) !== words) await call.run(10);
    await call.run(playedMs);
  };
  const begins = (call: ReturnType<typeof pretendCall>, words: string) => call.wordsHeard().filter((heard) => heard.startsWith(words)).length;

  test("one real word of the ears stops it, long before the turn is over", async () => {
    const call = pretendCall({ brain: () => reply(QUESTION) });
    await call.openIt();
    call.theySay("What is it about?");
    await sayUntil(call, QUESTION, 1500);
    const begin = call.clock.now();
    call.theySay("No wait, we are closed that day, I am sorry.", { ms: 2600, saysPartAfterMs: 330 });
    await call.run(1000);
    expect((call.heard[1]?.to ?? 0) - begin).toBeLessThanOrEqual(360);
  });

  test.each([
    ["a mhm", "Mhm.", 400],
    ["a cough", "", 300],
  ])("%s in the first second of an answer does not stop it", async (_, words, ms) => {
    const call = pretendCall({ brain: () => reply(QUESTION) });
    await call.openIt();
    call.theySay("What is it about?");
    await sayUntil(call, QUESTION, 300);
    if (words === "") call.makeNoise(ms);
    else call.theySay(words, { ms });
    await call.run(9000);
    expect(call.heard.slice(1)).toEqual([expect.objectContaining({ words: QUESTION, isWhole: true })]);
    expect(call.asks).toHaveLength(1);
  });

  test("a long okay that the ears already know does not stop it", async () => {
    const call = pretendCall({ brain: () => reply(QUESTION) });
    await call.openIt();
    call.theySay("What is it about?");
    await sayUntil(call, QUESTION, 1500);
    call.theySay("Okay, yeah, right.", { ms: 1000, saysPartAfterMs: 420 });
    await call.run(9000);
    expect(call.heard[1]).toMatchObject({ words: QUESTION, isWhole: true });
  });

  test("whoever stops in the middle of a number still goes first at the first sound", async () => {
    const call = pretendCall({ brain: ({ heard }) => reply(`About ${heard}`) });
    await call.openIt();
    call.theySay("It is 415, 555.");
    while (!call.isPlaying()) await call.run(10);
    await call.run(200);
    const begin = call.clock.now();
    call.theySay("01 01.", { ms: 900 });
    await call.run(1000);
    expect((call.heard[1]?.to ?? 0) - begin).toBeLessThanOrEqual(310);
  });

  test("it answers them, says the rest, and never begins the sentence again, also when they get through three times in a row", async () => {
    const stubborn = ["I will write down eleven.", QUESTION];
    const call = pretendCall({ brain: () => reply(...stubborn) });
    await call.openIt();
    call.theySay("Eleven.");
    await sayUntil(call, QUESTION, 2000);
    call.theySay("That is not what I said at all.", { ms: 1500, saysPartAfterMs: 300 });
    await call.run(2400);
    while (!call.isPlaying()) await call.run(10);
    expect(call.heard[3]?.words).toMatch(/whole thing take\?$/);
    await call.run(1300);
    call.theySay("I said seven, not eleven.", { ms: 1400, saysPartAfterMs: 300 });
    await call.run(9000);
    expect(begins(call, "If she comes on Friday")).toBe(1);
    expect(begins(call, "I will write down eleven.")).toBe(1);
    expect(call.heard.map(({ isWhole }) => isWhole)).toEqual([true, true, false, false, true]);
    expect(call.wordsHeard().at(-1)).toMatch(/how long would the whole thing take\?$|whole thing take\?$/);
    expect(call.asks[1]?.ask.brokenOff?.heard[0]).toMatch(/^I will write down eleven\. If she comes on/);
    expect(call.asks[1]?.ask.brokenOff?.rest).toMatch(/whole thing take\?$/);
  });

  test("whoever asks for it again hears it whole, and the answer to a question is said although it was heard before", async () => {
    const call = pretendCall({ brain: () => reply(QUESTION) });
    await call.openIt();
    call.theySay("Yes, she can come.");
    await sayUntil(call, QUESTION, 2000);
    call.theySay("Sorry, what did you say?", { ms: 1000, saysPartAfterMs: 300 });
    await call.run(9000);
    expect(call.wordsHeard().slice(1)).toEqual([QUESTION, QUESTION]);

    const other = pretendCall({ brain: () => reply("It is for four people.", QUESTION) });
    await other.openIt();
    other.theySay("Yes, she can come.");
    await sayUntil(other, QUESTION, 2000);
    other.theySay("And for how many is it?", { ms: 1000, saysPartAfterMs: 300 });
    await other.run(9000);
    expect(other.wordsHeard().filter((words) => words === "It is for four people.")).toHaveLength(2);
    expect(begins(other, "If she comes on Friday")).toBe(1);
  });

  test("once an answer was said to its end, everything may be said again", async () => {
    const call = pretendCall({ brain: () => reply(QUESTION) });
    await call.openIt();
    call.theySay("Yes, she can come.");
    await sayUntil(call, QUESTION, 2000);
    call.theySay("We open at nine.", { ms: 900, saysPartAfterMs: 300 });
    await call.run(7000);
    expect(begins(call, "If she comes on Friday")).toBe(1);
    call.theySay("And now, what was it?");
    await call.run(7000);
    expect(begins(call, "If she comes on Friday")).toBe(2);
  });

  test("nothing is said twice in other words in one answer", async () => {
    const call = pretendCall({ brain: () => reply("I asked how many of your rooms you painted this year without any help.", "How many of your rooms this year did you paint without any help?") });
    await call.openIt();
    call.theySay("What did you say?");
    await call.run(9000);
    expect(call.wordsHeard().slice(1)).toEqual(["I asked how many of your rooms you painted this year without any help."]);
  });

  test("when nothing new is left of an answer they hear the part that they missed, and never silence", async () => {
    const call = pretendCall({ brain: (_, asked) => reply(asked === 1 ? QUESTION : "If she comes on Friday at seven,") });
    await call.openIt();
    call.theySay("Yes, she can come.");
    await sayUntil(call, QUESTION, 2400);
    call.theySay("We open at nine.", { ms: 900, saysPartAfterMs: 300 });
    await call.run(7000);
    expect(call.wordsHeard()).toHaveLength(3);
    expect(call.wordsHeard().at(-1)).toMatch(/whole thing take\?$/);
  });
});

describe(`a real turn never gets silence (${STORY})`, () => {
  test("an answer without a word asks them to say it again, and only made-up words get nothing", async () => {
    const call = pretendCall({ brain: () => ({ sentences: [] }) });
    await call.openIt();
    call.theySay("Who is this?");
    await call.run(4000);
    expect(call.wordsHeard()).toEqual([OPENING, "Sorry, I did not catch that. Could you say it again?"]);
    const quiet = pretendCall({ brain: () => ({ sentences: [], mayBeQuiet: true }) });
    await quiet.openIt();
    quiet.theySay("Thank you for watching.");
    await quiet.run(4000);
    expect(quiet.wordsHeard()).toEqual([OPENING]);
  });

  test("whoever asks before the first sentence whether a robot is there hears the truth in its place, and it is not answered twice", async () => {
    const call = pretendCall();
    call.talk.open("Hello? Is this a robot?");
    await call.run(9000);
    expect(call.wordsHeard()).toEqual([`Yes, I'm an AI, calling for Rose. ${FIRST.words.split(". ").slice(1).join(". ")}`]);
    expect(call.asks).toEqual([]);
  });

  test("whoever asks it in the last moment before the first sentence gets the answer right behind it", async () => {
    const call = pretendCall({ voice: (words) => (words === OPENING ? { afterMs: 900 } : {}), brain: ({ heard }) => reply2(heard) });
    call.talk.open("Hello?");
    call.talk.began();
    call.talk.said("Is this a robot?");
    await call.run(12_000);
    expect(call.wordsHeard().slice(0, 2)).toEqual([OPENING, "About Hello? Is this a robot?"]);
  });

  test("when the sound of the true first words does not come, the prepared ones are said and the question is answered behind them", async () => {
    const call = pretendCall({ voice: (words) => (words.startsWith("Yes, I'm an AI") ? { breaks: new Error("The line to the service broke.") } : {}), brain: ({ heard }) => reply2(heard) });
    call.talk.open("Is this a robot?");
    await call.run(12_000);
    expect(call.wordsHeard().slice(0, 2)).toEqual([OPENING, "About Is this a robot?"]);
    expect(call.hungUpAt()).toBeUndefined();
  });
});

function reply2(heard: string): Reply {
  return { sentences: [`About ${heard}`] };
}
