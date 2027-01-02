// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
import type { PickUpRules } from "@bluebox/core";
import { SAY_AGAIN } from "../hosted-call.ts";
import { KEEPS_NO_RECORDING } from "../the-truth.ts";

export type Act = Parameters<typeof PickUpRules.meaningOf>[0];
export type Question = Parameters<typeof PickUpRules.mayAsk>[0];
type Help = Exclude<ReturnType<typeof PickUpRules.firstAnswer>, "TalksWithThem" | "SaysNoToThem" | "SaysNothing">;
type WithAPart =
  | "GreetsThem"
  | "TellsAThing"
  | "TellsAThingRightAway"
  | "WantsACallBack"
  | "TellsAThingAndWantsACallBack"
  | "CannotDecideButTellsAThing"
  | "HasTheirNumber";
type Alone = "TakesItDownRightAway" | "TellsAtOnce" | "IsSorry" | "SeesThatTheyAreUpset" | "IsHappyForThem" | "NumberIsNotWhole" | "AsksForANumberThatIsNotShown";
export type Line = Exclude<Act, "TellsANote"> | Question | Help | WithAPart | Alone;
type Part = "thing" | "when" | "number" | "caller";

export const EVERY_SENTENCE: Readonly<Record<Line, readonly [string, ...string[]]>> = {
  TakesItDown: ["I'll pass that on.", "I'll let {n} know.", "I'll put that in my message, too.", "{n} gets every word of that."],
  TakesItDownRightAway: ["I'll tell {n} right away."],
  TellsAThing: ["I'll tell {n} about {thing}.", "I'll let {n} know about {thing}."],
  TellsAThingRightAway: ["I'll tell {n} right away about {thing}."],
  WantsACallBack: ["I'll tell {n} you'd like a call back{when}.", "I'll let {n} know you'd like a call back{when}."],
  TellsAThingAndWantsACallBack: ["I'll tell {n} about {thing}, and that you'd like a call back{when}."],
  HasTheirNumber: ["I have {number} as your number.", "I wrote down your number: {number}."],
  NumberIsNotWhole: ["I didn't get the whole number. Could you say it once more, slowly?"],
  CannotDecide: ["I can't decide that, but I'll pass it on.", "That's up to {n}, and I'll pass it on.", "I can't say either way, but I'll pass it on."],
  CannotDecideButTellsAThing: ["I can't decide that, but I'll tell {n} about {thing}.", "That's up to {n}. I'll pass on that it's about {thing}."],
  CannotTell: ["I can't tell you that, but I can take a message.", "That's something I can't tell you.", "I really can't tell you that."],
  CannotPromiseWhen: ["I can't promise when, but I'll pass on every word.", "I don't know when, but {n} gets your message."],
  GivesNoCodes: ["I never give out codes, cards or account numbers, and I don't take them down.", "There are no codes and no card numbers on this phone, whoever asks."],
  SaysThePersonIsNotThere: ["{n} can't come to the phone right now.", "{n} still can't come to the phone."],
  SaysWhoItIs: ["This is Bluebox. I answer the phone for {n}.", "I'm Bluebox, and I take messages for {n}."],
  SaysItIsAnAi: ["I'm an AI, answering the phone for {n}."],
  SaysItKeepsNoRecording: [KEEPS_NO_RECORDING],
  HearsThem: ["I can hear you.", "I hear you well."],
  IsListening: ["I'm listening.", "I'm still here."],
  Waits: ["I'll wait.", "Take your time."],
  SaysItOnceMore: ["I answer the phone for {n}, and I can take a message."],
  SaysWhatItHas: ["I wrote down every word you said.", "Every word you said is in my message."],
  ChangesTheMessage: ["I changed that in my message.", "I wrote it down the new way."],
  AsksToSayItAgain: [SAY_AGAIN, "Sorry, the line isn't so good. Could you say that once more?"],
  SpeaksOnlyEnglish: ["I speak only English. You can leave a name and a number."],
  OnlyTakesMessages: ["I only take messages for {n}.", "All I can do is take a message."],
  IsGladToHelp: ["I'm just taking the messages here."],
  IsFine: ["I'm doing well, and I hope you are, too."],
  SaysItIsTheWrongNumber: ["This is {n}'s phone, so you may have the wrong number.", "This is only {n}'s phone."],
  SaysNoToASeller: ["No, thank you, we're not interested.", "I'm afraid we're really not interested."],
  SaysGoodbye: ["Thanks for calling. Goodbye."],
  GreetsThem: ["Hi, {caller}."],
  IsSorry: ["I'm so sorry to hear that."],
  SeesThatTheyAreUpset: ["I understand that you're upset."],
  IsHappyForThem: ["Congratulations!"],
  AsksWhoCalls: ["Who's calling, please?", "May I have your name?"],
  AsksWhatItIsAbout: ["What can I pass on?", "What is it about?"],
  AsksForTheirNumber: ["Is the number you're calling from a good one to reach you?"],
  AsksForANumberThatIsNotShown: ["What number can I write down for you?"],
  AsksWhetherThereIsMore: ["Is there anything else?", "Anything else?"],
  Says911First: ["If this is an emergency, please hang up and call 911 right now.", "Please hang up and call 911 now, they'll tell you what to do.", "Please call 911 first."],
  Says988First: ["I'm so sorry. You can call or text 988, day and night, and talk to somebody right now.", "I'm still here. You can call or text 988 at any time, day and night.", "988 is there for you right now, by phone or by text."],
  Says911And988: ["Please hang up and call 911 right now. You can also call or text 988, day and night.", "Please call 911 now. 988 is there, too, day and night, by phone or by text."],
  TellsAtOnce: ["I'll tell {n} at once."],
};
const HAS_A_PART = /\{(?:thing|when|number|caller)\}/;

function named(sentence: string, name: string): string {
  return sentence.replaceAll("{n}.", name.endsWith(".") ? name : `${name}.`).replaceAll("{n}", name);
}

export function sentencesOf(line: Line, name: string): readonly string[] {
  return EVERY_SENTENCE[line].map((sentence) => named(sentence, name));
}

export function everySentenceThatIsWhole(name: string): readonly string[] {
  return (Object.keys(EVERY_SENTENCE) as readonly Line[]).flatMap((line) => sentencesOf(line, name)).filter((sentence) => !HAS_A_PART.test(sentence));
}

function looksLike(sentence: string): RegExp {
  return new RegExp(sentence.split(HAS_A_PART).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*?"), "g");
}

export interface WhatWeSaid {
  readonly times: (line: Line) => number;
  readonly saidLast: (line: Line) => boolean;
  readonly timesInARow: (line: Line) => number;
  readonly next: (line: Line, parts?: Readonly<Partial<Record<Part, string>>>) => string;
}

export function whatWeSaid(name: string, ours: readonly string[]): WhatWeSaid {
  const howOften = (sentence: string, turns: readonly string[]) => turns.reduce((sum, turn) => sum + (turn.match(looksLike(sentence)) ?? []).length, 0);
  const isIn = (line: Line, turn: string) => sentencesOf(line, name).some((sentence) => howOften(sentence, [turn]) > 0);
  return {
    times: (line) => sentencesOf(line, name).reduce((sum, sentence) => sum + howOften(sentence, ours), 0),
    saidLast: (line) => isIn(line, ours.at(-1) ?? ""),
    timesInARow: (line) => ours.length - 1 - ours.findLastIndex((turn) => !isIn(line, turn)),
    next: (line, parts = {}) => {
      const [first = "", ...others] = sentencesOf(line, name);
      const fewest = others.reduce((best, sentence) => (howOften(sentence, ours) < howOften(best, ours) ? sentence : best), first);
      return fewest.replace(/\{(thing|when|number|caller)\}/g, (_, part: Part) => parts[part] ?? "");
    },
  };
}
