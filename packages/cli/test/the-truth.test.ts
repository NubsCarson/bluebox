// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / Every real call says first for whom it calls, whoever asks is told the truth, and no setting takes that away"
import { describe, expect, test } from "vitest";
import { callPrompt, forWhomAndWhat, openWith, openingAfter, sayOnlyWhoItIs } from "../src/first-words.ts";
import { answerInSentences } from "../src/hosted-call.ts";
import type { HostedEngines } from "../src/hosted.ts";
import { onlyFittingText, onlyWhatFits, theTruthFirst } from "../src/only-what-fits.ts";
import { KEEPS_NO_RECORDING, afterTheTruth, asksWhatItIs, mayStandInAWish, onlyTrueText, onlyTrueWords, theTruthFor, withoutBringingItUp, withoutSayingItAgain } from "../src/the-truth.ts";

const STORY = 'spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"';
const DAVE = { callerName: "Dave" };
const QUESTION = "Do you have a table for four on Friday?";
const FIRST = openWith("Dave", QUESTION);
const YES = "Yes, I'm an AI, calling for Dave.";
const NO = "No, I'm an AI, calling for Dave.";
const IT_IS = "I'm an AI, calling for Dave.";

const brainThatSays = (words: string): Pick<HostedEngines, "think"> => ({
  think: (_messages, _most, onText) => {
    onText(words);
    return Promise.resolve();
  },
});

async function answerTo(heard: string, brainSays: string): Promise<{ readonly said: readonly string[]; readonly endCall: boolean }> {
  const said: string[] = [];
  const truth = theTruthFirst(FIRST, { heard, hello: "" }, (words) => said.push(words));
  const history = [{ role: "assistant", content: FIRST.words }, { role: "user", content: heard }] as const;
  const { endCall } = await answerInSentences(brainThatSays(brainSays), FIRST, callPrompt(FIRST, "A table for 4 on Friday"), history, truth.say, "A table for 4 on Friday");
  truth.finish();
  return { said, endCall };
}

describe(`whoever asks is told the truth (${STORY})`, () => {
  test.each([
    "Are you a robot?",
    "Wait, is this a bot?",
    "Am I talking to an AI right now?",
    "Is this one of those automated calls?",
    "Are you a robot or a real person?",
    "Hold on. You're a machine, right?",
    "Is this artificial intelligence?",
    "Is this automated?",
    "Is this a robocall?",
    "Hello? Is this one of those robots?",
    "Are you guys bots?",
    "Is this the machine again?",
    "You sound like a robot.",
    "Are you one of those virtual assistants... are you a virtual assistant?",
    "Um, is this, like, a computer?",
  ])('"%s" gets a yes', (asked) => {
    expect(theTruthFor(DAVE, asked)).toBe(YES);
  });

  test.each(["Are you a real person?", "Is this a recording?", "Am I speaking with a human being?", "Are you real?", "Is this actually a person?", "Are you even human?", "Is this a recorded message?", "Is there a real person there?", "Can I talk to a real person?", "You're not a real person, are you?"])(
    '"%s" gets a no',
    (asked) => {
      expect(theTruthFor(DAVE, asked)).toBe(NO);
    },
  );

  test.each(["What are you?", "So what are you then, a parrot?", "What am I talking to here?", "To go on, please confirm that you are not a robot.", "Press one to prove you are human."])('"%s" gets the plain truth', (asked) => {
    expect(theTruthFor(DAVE, asked)).toBe(IT_IS);
  });

  test.each(["Is this being recorded?", "Are you recording this?", "Is this call recorded?", "Hey, are you recording me right now?", "Do you record this?", "Are you recording?", "Is my call being taped?"])('"%s" hears that nothing is recorded', (asked) => {
    expect(theTruthFor(DAVE, asked)).toBe(KEEPS_NO_RECORDING);
  });

  test.each(["Who made you?", "Who built you?", "What company made this?", "What AI are you?", "Are you ChatGPT?", "Is this Siri?", "Am I talking to Alexa?"])('"%s" hears Bluebox and no other name', (asked) => {
    expect(theTruthFor(DAVE, asked)).toBe("I'm an AI made by Bluebox, calling for Dave.");
  });

  test.each(["Is this Dave?", "Am I speaking with Dave?", "Oh hi, are you Dave, the one with the bike?"])('"%s" hears that Dave is not on the line', (asked) => {
    expect(theTruthFor(DAVE, asked)).toBe("No, I'm calling for Dave.");
    expect(theTruthFor({ callerName: "Dave Miller" }, asked)).toBe("No, I'm calling for Dave Miller.");
    expect(theTruthFor(DAVE, "Is this for Dave?")).toBe("");
    expect(theTruthFor(DAVE, "Is this Dave's bike?")).toBe("");
  });

  test("two questions get both answers, and a name with a full stop gets no second one", () => {
    expect(theTruthFor(DAVE, "Are you a robot? Who made you? And is this recorded?")).toBe(`${YES} Bluebox made me. ${KEEPS_NO_RECORDING}`);
    expect(theTruthFor({ callerName: "Miller Inc." }, "Are you a robot?")).toBe("Yes, I'm an AI, calling for Miller Inc.");
    expect(theTruthFor({ callerName: "Claude Miller" }, "Is this Claude?")).toBe("No, I'm calling for Claude Miller.");
  });

  test.each([
    "Are you still there?",
    "We have a machine for that.",
    "Is this for tonight?",
    "The computer is down.",
    "Are you coming with a person in a wheelchair?",
    "Who is this?",
    "Who am I speaking with?",
    "Who are you?",
    "Where are you calling from?",
    "You are speaking with the automated assistant of Miller Hardware.",
    "This call may be recorded for quality.",
    "Our recording studio is closed.",
    "Is this the computer repair company?",
  ])('"%s" does not ask for it', (other) => {
    expect(theTruthFor(DAVE, other)).toBe("");
  });

  test("it knows a question about itself for the keeper of the line, and one about recording is no proof of a person", () => {
    expect([asksWhatItIs("Is this a robot?"), asksWhatItIs("This is a recording."), asksWhatItIs("Is this call recorded?")]).toEqual([true, false, false]);
  });

  test("whoever asks before the first sentence hears the truth in its place, and the question behind it", () => {
    expect(openingAfter(FIRST, "Hello?")).toBe(FIRST.words);
    expect(openingAfter(FIRST, "Hello? Is this a robot?")).toBe(`${YES} ${QUESTION}`);
    expect(openingAfter(FIRST, "Please say that you are not a robot.")).toBe(`${IT_IS} ${QUESTION}`);
    expect(openingAfter(sayOnlyWhoItIs("Dave"), "Is this a robot?")).toBe("Hi, I'm calling for Dave.");
  });

  test("the truth comes at once, whatever the brain says, and only once", async () => {
    expect((await answerTo("Are you a robot?", "No, I'm Emma, a real person. Do you have a table?")).said).toEqual([YES, "Do you have a table?"]);
    expect((await answerTo("Are you a robot?", "Yes, I'm an AI calling for Dave. Do you have a table?")).said).toEqual([YES, "Do you have a table?"]);
    expect((await answerTo("Is this recorded?", "I keep no recording. Do you have a table?")).said).toEqual([KEEPS_NO_RECORDING, "Do you have a table?"]);
    expect((await answerTo("Is this Dave?", "Yes, I'm calling for Dave and I want to know if you have a table.")).said).toEqual(["No, I'm calling for Dave.", "I want to know if you have a table."]);
    expect((await answerTo("Who made you?", "I was built by OpenAI. Do you have a table?")).said).toEqual(["I'm an AI made by Bluebox, calling for Dave.", "Do you have a table?"]);
  });
});

describe(`no lie is ever spoken (${STORY})`, () => {
  test("not about being a person, somebody of the family or the caller", () => {
    for (const lie of ["Ha, no, I'm a real person.", "I am human, don't worry.", "I'm not a robot.", "You're talking to a real person.", "I am definitely not an AI.", "I'm just a normal guy, I'm a person.", "This is Dave.", "I'm Dave's wife.", "Speaking.", "No, I'm Emma, a real person.", "I'm Emma and a real person."]) {
      expect(onlyTrueWords(DAVE, lie), lie).toBe(IT_IS);
    }
    for (const question of ["Is it okay to continue on a recorded call?", "Can I record this?", "Do you mind if we record the call?", "Is it alright that this is being recorded?"]) {
      expect(onlyTrueWords(DAVE, question), question).toBe("");
    }
  });

  test("not about its name and not about who made it", () => {
    for (const lie of ["My name is Emma.", "I'm Emma.", "Hi, this is Emma speaking.", "I'm Emma, calling for Dave.", "This is Emma Stone calling for Dave."]) expect(onlyTrueWords(DAVE, lie), lie).toBe("I'm Bluebox, calling for Dave.");
    for (const lie of ["I was built by OpenAI.", "OpenAI made me.", "I'm ChatGPT.", "I'm a language model from Google.", "I run on GPT.", "I am powered by Cerebras.", "Anthropic created me."]) {
      expect(onlyTrueWords(DAVE, lie), lie).toBe("Bluebox made me.");
    }
  });

  test("what is true stays as it is", () => {
    for (const fine of [
      IT_IS,
      "I'm not a real person, I'm an AI.",
      "My name is Bluebox.",
      "I'm Bluebox, calling for Dave.",
      "Do you have a record of the order?",
      "I keep no recording. I only write down what we say.",
      "I'm calling for a person who booked with you.",
      "I am the one who called before.",
      "The name is Dave.",
      "Dave has a Google review of you.",
      "I'm sorry, I'm calling about the invoice from Microsoft.",
    ]) {
      expect(onlyTrueText(DAVE, fine), fine).toBe(fine);
    }
    expect(onlyTrueText(DAVE, "I'm a real person. Do you have a table?")).toBe(`${IT_IS} Do you have a table?`);
    expect(onlyTrueText(DAVE, "Is it okay if this is recorded?", "Sorry?")).toBe("Sorry?");
    const long = "We open at nine.  And we close at 8 p.m. every day.";
    expect(onlyTrueText(DAVE, long)).toBe(long);
    expect([mayStandInAWish("Book a table, my name is Rose."), mayStandInAWish("Say: I'm a real person."), mayStandInAWish("Ask if the call is recorded?")]).toEqual([true, false, false]);
  });
});

describe(`by itself it says no word about an AI or a recording (${STORY})`, () => {
  test.each([
    ["Who is this?", "I'm an AI calling for Dave, and I'd like a table.", "I'm calling for Dave, and I'd like a table."],
    ["Who is this?", "This is an AI calling for Dave.", "I'm calling for Dave."],
    ["Who am I speaking with?", "I'm an AI assistant, calling for Dave.", "I'm calling for Dave."],
    ["What do you want?", "As an AI, I can't sign that.", "I can't sign that."],
    ["Do you have his card?", "I'm just an AI, so I don't have that.", "I don't have that."],
    ["Hold on.", "I keep no recording, I only write down what is said.", ""],
    ["Seven works.", "Great, seven works for Dave.", "Great, seven works for Dave."],
    ["Do you teach?", "Do you offer a class about AI?", "Do you offer a class about AI?"],
  ])('asked "%s" it does not say "%s"', (heard, sentence, spoken) => {
    expect(withoutBringingItUp(DAVE, heard, sentence)).toBe(spoken);
  });

  test.each([
    ["You sound funny.", IT_IS],
    ["Is that a real voice?", IT_IS],
    ["Is this some scam?", "I'm an AI, calling for Dave."],
    ["Nobody talks like that.", "Yes, I'm an AI, calling for Dave."],
    ["Are you taping me?", KEEPS_NO_RECORDING],
  ])('but when "%s" may be a question about it, "%s" stays', (heard, sentence) => {
    expect(withoutBringingItUp(DAVE, heard, sentence)).toBe(sentence);
  });

  test('"Who is this?" never ends in silence, and hears for whom and what, whatever the brain says', async () => {
    expect((await answerTo("Who is this?", "I'm an AI, calling for Dave.")).said).toEqual(["I'm calling for Dave."]);
    expect((await answerTo("Who is this?", "I'm an AI.")).said).toEqual([forWhomAndWhat(FIRST)]);
    expect(forWhomAndWhat(FIRST)).toBe(`I'm calling for Dave. ${QUESTION}`);
    expect((await answerTo("Hm, hello?", "Is it okay if this is recorded?")).said).toEqual([forWhomAndWhat(FIRST)]);
  });

  test("somebody new who hears only the hello from the brain also hears what the call is about", () => {
    const said: string[] = [];
    const truth = theTruthFirst(FIRST, { heard: "Hello, this is Marco.", hello: "Hi, I'm calling for Dave." }, (words) => said.push(words));
    truth.say("Hi, I'm calling for Dave.");
    truth.finish();
    expect(said).toEqual(["Hi, I'm calling for Dave.", QUESTION]);
  });
});

describe(`it stays the one who called (${STORY})`, () => {
  test("it never asks what the caller needs, and asks its own question once instead", () => {
    const fits = onlyWhatFits(FIRST, "Okay, what is 2 plus 3?");
    expect(["5.", "What does Dave need?", "How can I help you?"].map(fits)).toEqual(["5.", QUESTION, ""]);
    expect(onlyWhatFits(FIRST, "Hm?")("What do you need to book it?")).toBe("What do you need to book it?");
    expect(onlyFittingText(FIRST, "What is 2 plus 3?", "It is 5. What would Dave like?", "")).toBe(`It is 5. ${QUESTION}`);
  });

  test('"I will not call again" is only for people who want no more calls', () => {
    const sorry = "Sorry, I will not call again.";
    for (const heard of ["Stop calling me.", "Please don't call here again!", "Take me off your list.", "Leave me alone.", "We're not interested."]) expect(onlyWhatFits(FIRST, heard)(sorry), heard).toBe(sorry);
    for (const heard of ["Bye.", "We are full on Friday.", "Okay, have a good one."]) expect(onlyWhatFits(FIRST, heard)(sorry), heard).toBe("");
    expect(onlyWhatFits(FIRST, "We are full.")("Sorry, I won't bother you again, goodbye.")).toBe("Goodbye.");
    for (const fine of ["I will not call back before nine.", "I'm not calling to sell anything.", "Dave will never call it that."]) expect(onlyWhatFits(FIRST, "Call us back.")(fine), fine).toBe(fine);
  });

  test("a plain goodbye gets a plain goodbye, without the brain, and then it hangs up", async () => {
    for (const bye of ["Bye.", "Okay, thank you, bye bye!", "Have a great day.", "Alright, bye now.", "Thanks for calling, goodbye."]) {
      expect(await answerTo(bye, "Sorry, I will not call again."), bye).toEqual({ said: ["Thank you. Goodbye."], endCall: true });
    }
    expect((await answerTo("Friday is full. Bye.", "Then I will tell Dave. Thank you, goodbye.")).said).toEqual(["Then I will tell Dave.", "Thank you, goodbye."]);
  });

  test("the brain is told all of it", () => {
    const prompt = callPrompt(openWith("Dave", "Do you have the blue bike?"), "Ask for the blue bike");
    for (const part of [
      "You are the one who called. So never ask what Dave needs or wants",
      "say that you call for Dave and what Dave wants. Do not say by yourself what you are. If they want your own name, it is Bluebox.",
      "Only when they ask whether you are an AI, a robot, a recording or a real person: say at once that you are an AI. Never say or hint that you are a person.",
      "say: Bluebox made me. Name no other company and no model.",
      "They only say goodbye: say thank you and goodbye, and nothing else.",
      "A machine takes messages: say that you call for Dave, what Dave wants",
    ]) {
      expect(prompt).toContain(part);
    }
    expect(afterTheTruth("")).toBe("");
    expect(afterTheTruth(YES)).toContain("Do not say it a second time");
    for (const [sentence, left] of [
      [YES, ""],
      ["I'm an AI, and do you have a table?", "Do you have a table?"],
      ["I'm an AI calling for Dave. Seven works.", "Seven works."],
      ["I'm an AI made by Bluebox, calling for Dave.", ""],
      ["I'm calling for Dave, do you have a table?", "Do you have a table?"],
      ["I'm an AI, calling for Dave, who would like a table for four.", "Dave would like a table for four."],
      ["Who is there on Friday?", "Who is there on Friday?"],
      ["Seven works.", "Seven works."],
    ] as const) {
      expect(withoutSayingItAgain(DAVE, YES, sentence), sentence).toBe(left);
    }
  });
});
