// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { PickUpRules, saysNeverCallAgain } from "@bluebox/core";
import { Duration, Effect } from "effect";
import { isSurelyRecorded, onlyAsksToWait } from "../hold/words.ts";
import { isRefusal, type ChatMessage, type HostedEngines } from "../hosted.ts";
import type { LiveAsk, TalkTurn, Thought } from "../live-answers.ts";
import { isOnlyAGoodbye } from "../live-words.ts";
import { MOST_TOKENS_OF_AN_ACT, questionForAnAct, readTheAct, type WhatTheBrainSees } from "./acts.ts";
import { MOST_TOKENS_OF_A_LOOK, questionAboutDanger, readTheLook, whatIsSeen, type Look } from "./danger.ts";
import { whatWeSaid, type Act, type Line, type Question, type WhatWeSaid } from "./sentences.ts";
import { nameFrom, noteForACaller, plain, theirNumber, thingFrom, timeFrom } from "./their-words.ts";
import { announcesSomething, asksAboutTheMessage, beginsANumber, cannotComeToThePhone, isAboutSomethingOfTheirs, isBadNews, isGoodNews, knowsTheirNumber, saysThatIsAll, takesTheirLeave, truthForACaller, type PhoneOwner } from "./words.ts";

const CALM = 0;
const LOOK_AGAIN_MS = 25;
const LONGEST_WAIT = 15;
const ENDS_WITH_IT: ReadonlySet<Act> = new Set(["TakesItDown", "CannotDecide", "IsGladToHelp", "AsksToSayItAgain", "SpeaksOnlyEnglish", "OnlyTakesMessages"]);
const SHORT_WORDS = 9;
const MOST_SENTENCES_BEFORE_A_QUESTION = 3;
const MOST_WORDS_BEFORE_A_QUESTION = 30;

export interface CallerShown {
  readonly showsANumber: boolean;
  readonly name: string;
}

export type WhoItSeems = Parameters<typeof PickUpRules.firstAnswer>[0];

export interface AnswerForACaller extends Thought {
  readonly caller: WhoItSeems;
}

interface Talk {
  readonly owner: PhoneOwner;
  readonly caller: CallerShown;
  readonly heard: string;
  readonly theirs: readonly string[];
  readonly ours: readonly string[];
  readonly said: WhatWeSaid;
}

interface Reply {
  readonly sentences: readonly string[];
  readonly endCall: boolean;
}

const TELLS_OF_THE_MESSAGE: readonly Line[] = ["TakesItDown", "TakesItDownRightAway", "TellsAThing", "TellsAThingRightAway", "WantsACallBack", "TellsAThingAndWantsACallBack", "CannotDecide", "CannotDecideButTellsAThing", "ChangesTheMessage", "TellsAtOnce"];
const WANTS_AN_ANSWER: readonly Line[] = ["WantsACallBack", "TellsAThingAndWantsACallBack", "CannotDecide", "CannotDecideButTellsAThing"];
const ABOUT_ITSELF: ReadonlySet<Act> = new Set(["SaysItIsAnAi", "SaysWhoItIs", "SaysItKeepsNoRecording", "SaysThePersonIsNotThere", "IsListening", "HearsThem", "IsGladToHelp", "CannotTell", "TakesItDown"]);
const NO_QUESTION_BEHIND: ReadonlySet<Act> = new Set(["Waits", "AsksToSayItAgain", "SaysItOnceMore", "SpeaksOnlyEnglish", "SaysItIsTheWrongNumber", "SaysNoToASeller", "SaysGoodbye"]);
const MAY_ASK_FOR_MORE: ReadonlySet<Act> = new Set(["TakesItDown", "CannotDecide", "CannotTell", "TellsANote", "ChangesTheMessage", "SaysWhatItHas", "CannotPromiseWhen"]);

const ASKS_WHO = /\bwho (?:are|is|am|do|does)\b|\bwhose\b|\byour name\b/i;
const IS_A_SHORT_YES = /^(?:yes|yeah|yep|yup|sure|it is|that is|that works|correct|right|exactly|mm-?hm)\b(?:[,.! ]+(?:it is|it does|that's (?:fine|good|right)|sure|please|this one|this number|of course|that works|perfect|is fine))*[.! ]*$/i;
const ASKS_WHERE_OR_WHEN = /\b(?:when|where|home|back|there|in today|reach|at work|free|busy|away|out|do(?:es)? (?:he|she|they) do)\b/i;
const IS_A_WRONG_NUMBER = /\bwrong number\b/i;
const WANTS_NO_CALLS = /\b(?:stop calling|off your list|don't call|no more calls)\b/i;
const ASKS_FOR_A_CALL = /\b(?:call\w*|ring\w*|phone|reach\w*|text|write|number|back|touch|contact|message|talk|hear from|speak)\b/i;
const TELLS_WHEN = /\b(?:calls?|back|answers?|writes?|returns?)\b/i;
const IS_ABOUT_A_MACHINE = /\b(?:machine|computer|robot|bot|ai|recording|recorded|real|human|person|voice|sound|siri|alexa|program|thing)\b/i;

function saysWhoTheyAre(heard: string, name: string): boolean {
  return name !== "" && new RegExp(`\\b(?:this is|it['\u2019]s|i['\u2019]m|my name is|name['\u2019]s) (?:\\p{L}+\\.? )?${name}\\b`, "iu").test(heard);
}

function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

function wordsOf(text: string): ReadonlySet<string> {
  return new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3).map((word) => word.replace(/s$/, "")));
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
function noteThatHelps({ owner, heard, ours }: Talk, { act, note }: WhatTheBrainSees): string {
  const notes = owner.mayTell.map((one) => noteForACaller(owner.name, one));
  if (act === "TellsANote") return notes[note - 1] ?? "";
  if (act === "CannotPromiseWhen") return notes.find((one) => TELLS_WHEN.test(one)) ?? "";
  const mayBeAnswered = act === "CannotTell" || (heard.includes("?") && (act === "TakesItDown" || act === "CannotDecide" || act === "SaysThePersonIsNotThere"));
  if (!mayBeAnswered) return "";
  const asked = wordsOf(heard.replaceAll(owner.name, ""));
  const isNotToldYet = notes.filter((one) => !ours.some((turn) => turn.includes(one)));
  const aboutTheSame = isNotToldYet.find((one) => [...wordsOf(one.replaceAll(owner.name, ""))].some((word) => asked.has(word)));
  return aboutTheSame ?? (act === "CannotTell" && ASKS_WHERE_OR_WHEN.test(heard) ? isNotToldYet.find((one) => one.startsWith(`${owner.name} `) || /^(?:He|She|They)\b/.test(one)) : undefined) ?? "";
}

function actFor(talk: Talk, seen: WhatTheBrainSees): Act {
  const { heard, theirs, said } = talk;
  if (onlyAsksToWait(heard) && countWords(heard) <= LONGEST_WAIT) return "Waits";
  const isNoSeller = seen.act === "SaysNoToASeller" && theirs.some(isAboutSomethingOfTheirs);
  const isNoNote = seen.act === "TellsANote" && noteThatHelps(talk, seen) === "";
  const isOnlyAboutWho = seen.act === "SaysItIsAnAi" && ASKS_WHO.test(heard) && !IS_ABOUT_A_MACHINE.test(heard);
  if (isOnlyAboutWho) return "SaysWhoItIs";
  const aboutTheMessage = asksAboutTheMessage(heard);
  if (aboutTheMessage !== undefined && !announcesSomething(heard)) return aboutTheMessage;
  if (beginsANumber(heard)) return "IsListening";
  if (takesTheirLeave(heard) && ENDS_WITH_IT.has(seen.act)) return "SaysGoodbye";
  const wasLost = (seen.act === "AsksToSayItAgain" && said.timesInARow("AsksToSayItAgain") > 0) || (seen.act === "SpeaksOnlyEnglish" && said.times("SpeaksOnlyEnglish") > 0);
  return PickUpRules.whatTheyHear(isNoSeller ? (heard.trim().endsWith("?") ? "CannotDecide" : "TakesItDown") : isNoNote ? "CannotTell" : wasLost ? "TakesItDown" : seen.act, announcesSomething(heard));
}

function theirMessage(talk: Talk, seen: WhatTheBrainSees, isForThePersonToDecide: boolean): readonly string[] {
  const { owner, heard, theirs, said } = talk;
  const number = theirNumber(theirs);
  const name = nameFrom(seen.name, theirs, owner.name);
  const pointedAt = thingFrom(seen.thing, theirs, owner.name);
  const isOnlyTheirName = plain(pointedAt).split(" ").every((word) => plain(seen.name).split(" ").includes(word));
  const thing = isOnlyTheirName ? "" : pointedAt;
  const when = timeFrom(seen.callBack, heard);
  const wantsACall = seen.callBack !== "" && (ASKS_FOR_A_CALL.test(heard) || said.saidLast("AsksForTheirNumber"));
  const isSad = isBadNews(heard, seen.mood.includes("SAD"));
  const isNow = isSad || seen.mood.includes("URGENT");
  const numberLine = number.kind === "ANumber" && number.isNew ? [said.next("HasTheirNumber", { number: number.number })] : [];
  if (isForThePersonToDecide) return [thing === "" ? said.next("CannotDecide") : said.next("CannotDecideButTellsAThing", { thing }), ...(numberLine.length === 0 && wantsACall ? [said.next("WantsACallBack", { when })] : numberLine)];
  if (isSad) return [said.next("IsSorry"), said.next(wantsACall ? "WantsACallBack" : "TakesItDownRightAway", { when }), ...numberLine].slice(0, 3);
  const isHappy = seen.mood.includes("GOOD_NEWS") && isGoodNews(heard);
  const lead = isHappy ? [said.next("IsHappyForThem")] : seen.mood.includes("ANGRY") && said.times("SeesThatTheyAreUpset") === 0 ? [said.next("SeesThatTheyAreUpset")] : [];
  const line =
    thing !== "" && wantsACall
      ? said.next("TellsAThingAndWantsACallBack", { thing, when })
      : thing !== ""
        ? said.next(isNow ? "TellsAThingRightAway" : "TellsAThing", { thing })
        : wantsACall
          ? said.next("WantsACallBack", { when })
          : "";
  const toldOnlyWhoItIs = name.greet !== "" && countWords(heard) <= SHORT_WORDS;
  const answersOurQuestion = (talk.ours.at(-1) ?? "").endsWith("?") && IS_A_SHORT_YES.test(heard.trim());
  if (number.kind === "HalfANumber") return [said.next("IsListening")];
  if (line !== "" || numberLine.length > 0) return [...lead, ...numberLine, line].filter((words) => words !== "");
  return toldOnlyWhoItIs || answersOurQuestion ? [] : [...lead, said.next(isNow ? "TakesItDownRightAway" : "TakesItDown")];
}

function nextQuestion(talk: Talk, seen: WhatTheBrainSees, act: Act, tells: boolean): string {
  const { owner, caller, theirs, said } = talk;
  const isShown = caller.name !== "";
  const hasTold = (lines: readonly Line[]) => lines.some((line) => said.times(line) > 0);
  if (theirs.some((turn) => IS_A_WRONG_NUMBER.test(turn))) return "";
  const knowsWhat = tells || hasTold(TELLS_OF_THE_MESSAGE);
  const wantsAnAnswer = act === "CannotDecide" || seen.callBack !== "" || hasTold(WANTS_AN_ANSWER);
  const isKnown: Readonly<Record<Question, boolean>> = {
    AsksWhoCalls: nameFrom(seen.name, theirs, owner.name).isKnown,
    AsksWhatItIsAbout: knowsWhat,
    AsksForTheirNumber: !wantsAnAnswer || hasTold(["AsksForTheirNumber", "AsksForANumberThatIsNotShown"]) || theirs.some((turn) => saysNeverCallAgain(turn) || WANTS_NO_CALLS.test(turn)) || theirNumber(theirs).kind === "ANumber" || (caller.showsANumber && theirs.some(knowsTheirNumber)),
    AsksWhetherThereIsMore: !MAY_ASK_FOR_MORE.has(act),
  };
  const lineFor: Readonly<Record<Question, Line>> = { AsksWhoCalls: "AsksWhoCalls", AsksWhatItIsAbout: "AsksWhatItIsAbout", AsksForTheirNumber: caller.showsANumber ? "AsksForTheirNumber" : "AsksForANumberThatIsNotShown", AsksWhetherThereIsMore: "AsksWhetherThereIsMore" };
  const inThisOrder: readonly Question[] = ["AsksWhoCalls", "AsksWhatItIsAbout", "AsksForTheirNumber", "AsksWhetherThereIsMore"];
  const next = inThisOrder.find((question) => PickUpRules.mayAsk(question, isKnown[question], said.times(lineFor[question]), said.saidLast(lineFor[question]), isShown));
  return next === undefined ? "" : said.next(lineFor[next]);
}

function theirNewNumber({ theirs, said }: Talk): readonly string[] {
  const number = theirNumber(theirs);
  return number.kind === "ANumber" && number.isNew ? [said.next("HasTheirNumber", { number: number.number })] : [];
}

function sentenceFor(talk: Talk, seen: WhatTheBrainSees, act: Act, truth: string): readonly string[] {
  const { heard, ours, theirs, said } = talk;
  const asksForMore = act === "CannotTell" && (heard.match(/\?/g) ?? []).length > 1;
  const tellsNothingNew = theirMessage(talk, seen, false).every((words) => said.next("TakesItDown") === words);
  if (truth !== "" && !asksForMore && tellsNothingNew && ABOUT_ITSELF.has(act)) return [];
  const note = noteThatHelps(talk, { ...seen, act });
  if (note !== "") return [note];
  if (act === "TakesItDown" || act === "CannotDecide") return theirMessage(talk, seen, act === "CannotDecide");
  const last = ours.at(-1) ?? "";
  if (act === "SaysItOnceMore" && last !== "" && !last.endsWith("\u2026")) return [last];
  const number = theirNumber(theirs);
  if (act === "SaysWhatItHas" && number.kind === "ANumber") return [said.next("HasTheirNumber", { number: number.number })];
  return [said.next(act === "TellsANote" ? "CannotTell" : act), ...theirNewNumber(talk)];
}

function farewell(talk: Talk, seen: WhatTheBrainSees, truth: string): Reply {
  const { owner, heard, theirs, said } = talk;
  const hasTold = TELLS_OF_THE_MESSAGE.some((line) => said.times(line) > 0);
  const more = saysThatIsAll(heard) || hasTold ? "" : nextQuestion(talk, seen, "TakesItDown", false);
  const thing = thingFrom(seen.thing, theirs, owner.name);
  const told = [...theirNewNumber(talk), thing === "" ? "" : said.next("TellsAThing", { thing })];
  return more === "" ? { sentences: [...told, said.next("SaysGoodbye")], endCall: true } : { sentences: [truth, ...theirNewNumber(talk), more], endCall: false };
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
function replyTo(talk: Talk, seen: WhatTheBrainSees, truth: string): Reply {
  const { owner, caller, heard, said, theirs } = talk;
  const act = actFor(talk, seen);
  if (act === "SaysGoodbye") return farewell(talk, seen, truth);
  const answer = sentenceFor(talk, seen, act, truth);
  const name = nameFrom(seen.name, theirs, owner.name);
  const isGreeted = name.greet !== "" && (caller.name === "" || saysWhoTheyAre(heard, name.greet)) && !NO_QUESTION_BEHIND.has(act) && !answer.includes(said.next("IsSorry"));
  const sentences = [isGreeted ? said.next("GreetsThem", { caller: name.greet }) : "", truth, ...answer].filter((words) => words !== "");
  const isLong = sentences.length > MOST_SENTENCES_BEFORE_A_QUESTION || countWords(sentences.join(" ")) > MOST_WORDS_BEFORE_A_QUESTION;
  const isStillTelling = (theirNumber(theirs).kind === "HalfANumber" && act === "TakesItDown") || beginsANumber(heard);
  const mayAsk = !isLong && !isStillTelling && !NO_QUESTION_BEHIND.has(act) && !sentences.some((words) => words.endsWith("?"));
  const tells = act === "CannotDecide" || act === "ChangesTheMessage" || (act === "TakesItDown" && answer.length > 0);
  const question = mayAsk ? nextQuestion(talk, seen, act, tells) : "";
  const isOnlyAGreeting = question === "" && answer.length === 0 && truth === "";
  return { sentences: [...sentences, isOnlyAGreeting ? said.next("TakesItDown") : question], endCall: false };
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer"
function whereHelpIs(talk: Talk, seems: WhoItSeems, seen: WhatTheBrainSees): readonly string[] {
  const { said, theirs, heard } = talk;
  const help = PickUpRules.firstAnswer(seems);
  if (help !== "Says911First" && help !== "Says988First" && help !== "Says911And988") return [];
  const number = theirNumber(theirs);
  const timesInARow = talk.ours.length - 1 - talk.ours.findLastIndex((turn) => !turn.includes(help === "Says988First" ? "988" : "911"));
  const isForACall = PickUpRules.behindTheHelp(seems) === "TheMessageGoesOn" && seen.callBack !== "" && seen.act === "TakesItDown";
  const goesOn = number.kind === "ANumber" && number.isNew ? said.next("HasTheirNumber", { number: number.number }) : isForACall ? said.next("WantsACallBack", { when: timeFrom(seen.callBack, heard) }) : said.next("TellsAtOnce");
  return [said.next(PickUpRules.saysWhereHelpIs(seems, timesInARow) ? help : "SaysWhatItHas"), goesOn];
}

async function whileWaiting<A>(work: Promise<A>, waitsOn: (waitedMillis: number) => boolean): Promise<A | undefined> {
  const beganAt = performance.now();
  const done = work.then((answer) => ({ answer }));
  while (waitsOn(Math.floor(performance.now() - beganAt))) {
    const came = await Promise.race([done, Effect.runPromise(Effect.sleep(Duration.millis(LOOK_AGAIN_MS))).then(() => undefined)]);
    if (came !== undefined) return came.answer;
  }
  return undefined;
}

const NOTHING_SEEN = readTheAct(undefined);

export async function answerACaller(
  { think }: Pick<HostedEngines, "think">,
  owner: PhoneOwner,
  caller: CallerShown,
  { heard, history, say, signal }: Pick<LiveAsk, "heard" | "history" | "say" | "signal">,
): Promise<AnswerForACaller> {
  const before: readonly TalkTurn[] = history.at(-1)?.role === "user" ? history.slice(0, -1) : history;
  const ours = before.filter(({ role }) => role === "assistant").map(({ content }) => content);
  const theirs = [...before.filter(({ role }) => role === "user").map(({ content }) => content), heard];
  const said = whatWeSaid(owner.name, ours);
  const talk: Talk = { owner, caller, heard, theirs, ours, said };
  const hasSaidNo = said.saidLast("SaysNoToASeller");
  if (isSurelyRecorded(heard)) return { caller: "IsARecording", endCall: false, mayBeQuiet: true };
  if (isOnlyAGoodbye(heard)) {
    say(said.next("SaysGoodbye"));
    return { caller: hasSaidNo ? "Sells" : "Ordinary", endCall: true };
  }
  const turns: readonly TalkTurn[] = [...before, { role: "user", content: heard }];
  const ask = async (question: readonly ChatMessage[], mostTokens: number): Promise<string | undefined> => {
    let answer = "";
    try {
      await think(question, mostTokens, (text) => (answer += text), CALM, signal);
      return answer;
    } catch (cause: unknown) {
      if (isRefusal(cause)) throw cause;
      return undefined;
    }
  };
  const look = ask(questionAboutDanger(turns), MOST_TOKENS_OF_A_LOOK).then((answer): Look => readTheLook(answer ?? ""));
  const act = ask(questionForAnAct(owner, turns), MOST_TOKENS_OF_AN_ACT);
  look.catch(() => undefined);
  const answer = await whileWaiting(act, (waited) => !PickUpRules.goesOnAlone(waited));
  const seen = answer === undefined ? NOTHING_SEEN : readTheAct(answer);
  const firstLook = (await whileWaiting(look, PickUpRules.waitsForTheLook)) ?? "NoClearWord";

  const neededHelp = ours.some((turn) => /\b(?:911|988)\b/.test(turn));
  const seemsNow = (seenNow: Look): WhoItSeems => {
    const { hasDanger, hasACrisis } = whatIsSeen(seenNow, heard);
    return PickUpRules.callerOf(hasDanger, hasACrisis, false, actFor(talk, seen) === "SaysNoToASeller", neededHelp);
  };
  const first = seemsNow(firstLook);
  const help = whereHelpIs(talk, first, seen);
  const truth = truthForACaller(owner, heard, said.times("SaysThePersonIsNotThere") > 0 || ours.some((turn) => turn.includes(cannotComeToThePhone(owner.name))));
  const calmAct = neededHelp && seen.act === "SaysNoToASeller" ? { ...seen, act: "TakesItDown" as const } : seen;
  const reply = help.length > 0 ? { sentences: help, endCall: false } : replyTo(talk, calmAct, truth);
  for (const sentence of reply.sentences) if (sentence !== "") say(sentence);
  if (firstLook !== "NoClearWord") return { caller: first, endCall: reply.endCall };

  const later = seemsNow(await look);
  const late = help.length > 0 ? [] : whereHelpIs(talk, later, seen);
  for (const sentence of late) say(sentence);
  return { caller: PickUpRules.needsHelp(later) ? later : first, endCall: reply.endCall && late.length === 0 };
}
