// spec/call/quick.md, "Story: Answer at once, and only when they are done / After they got through it answers them and goes on from where it was, and never begins the same sentence again"
import { QuickRules } from "@bluebox/core";
import { isSame } from "./live-words.ts";

const CUT = "…";
const SAYS_WHERE_HELP_IS = /\b(?:911|988)\b/;
const ENDS_IN_THE_MIDDLE = /(?:^|\s)(?:and|or|but|so|because|if|like|the|a|an|for|at|on|to|with|of|in|is|are|my|your|our|um|uh|it's|i|we|then)$/i;
const ENDS_WITH_DIGITS = /(?:(?:\b\d|\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))\b[\s,-]*){3,}[.]?$|(?<![$:\d.,]|\b(?:at|until|till|before|after|costs?|is|for) )\b\d{3,4}[.]?$/i;
const ENDS_A_PART = /[,;:–—]$/;
const SMALL_WORD = /^(?:on|at|for|in|to|the|a|an|of|with|from|by|and|or|until|between|about)$/i;
const ASKS_FOR_IT_AGAIN =
  /^(?:(?:oh|uh|um|wait|okay|yeah|no|hey|sorry|so) )*(?:what|huh|hm+|eh|sorry|pardon|excuse me|come again|hello|say what|what was that|what(?: what)+|what did you (?:say|ask)|what (?:are|were) you (?:saying|asking)|who what)(?: (?:sorry|again|now|please))?$|\b(?:say (?:that|it) (?:again|once more)|(?:can|could|would) you (?:please )?repeat|repeat that|(?:did not|didn t|couldn t|could not|can t|cannot|can not) (?:\w+ )?(?:hear|catch|get|understand|make out)|what did you (?:just )?(?:say|ask)|what was (?:that|the question|your question)|you(?: re| are)? (?:broke|breaking|cutting|cut) (?:up|out)|(?:start|begin) (?:over|again)|come again|one more time|say again)\b/;

export interface BrokenOff {
  readonly heard: readonly string[];
  readonly rest: string;
}

function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function counted(words: string): readonly string[] {
  return words.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
}

function begun(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

export function soundsDone(words: string): boolean {
  const said = words.trim();
  return /[.?!]["')]*$/.test(said) && !ENDS_WITH_DIGITS.test(said) && !ENDS_IN_THE_MIDDLE.test(said.replace(/[.?!"')]+$/, ""));
}

export function mayBecomeAMhm(words: string): boolean {
  return /^(?:all|got|i|sounds|that|that s|thank|m+|u+|o|ok|you|no problem)$/.test(plain(words));
}

export function asksForItAgain(heard: string): boolean {
  return ASKS_FOR_IT_AGAIN.test(plain(heard)) || heard.split(/(?<=[.?!])\s+/).some((part) => ASKS_FOR_IT_AGAIN.test(plain(part)));
}

function whereTheRestBegins(words: string, heardWords: number): string {
  const all = words.split(/\s+/);
  let from = heardWords;
  while (from > 1 && SMALL_WORD.test(all[from - 1] ?? "")) from -= 1;
  return all.slice(from).join(" ");
}

export function restOf(words: string, partHeard: string): string {
  return partHeard === "" ? words : whereTheRestBegins(words, counted(partHeard).length);
}

export function brokenOffAgain(before: BrokenOff | undefined, heard: string, rest: string): BrokenOff | undefined {
  if (heard === "") return before;
  return { heard: [...(before?.heard ?? []), heard], rest: rest || (before?.rest ?? "") };
}

function wordsHeardOf(sentence: string, heard: string): number {
  const parts = heard.split(/(?<=[.!?…])\s+/);
  const wanted = counted(sentence).map(plain);
  const shares = parts.map((part) => {
    const words = counted(part.replace(CUT, "")).map(plain);
    if (isSame(part, sentence) || wanted.every((word, at) => word === words[at])) return wanted.length;
    if (!part.endsWith(CUT)) return 0;
    const alike = words.findIndex((word, at) => word !== wanted[at]);
    return alike < 0 ? words.length : ENDS_A_PART.test(counted(sentence)[alike - 1] ?? "") ? alike : 0;
  });
  const last = parts.at(-1) ?? "";
  const clauses = last.endsWith(CUT) ? last.replace(CUT, "").split(/[,;:]\s+/).slice(1) : [];
  return Math.max(0, ...shares, ...clauses.map((clause) => (plain(sentence).startsWith(`${plain(clause)} `) ? counted(clause).length : 0)));
}

export function onlyTheRest(broken: BrokenOff, theyAskForIt: boolean, sentence: string): string {
  if (SAYS_WHERE_HELP_IS.test(sentence)) return sentence;
  const whole = counted(sentence).length;
  const heardWords = Math.max(0, ...broken.heard.map((heard) => wordsHeardOf(sentence, heard)));
  const next = QuickRules.nextSentence(QuickRules.heardOfIt(heardWords, whole), theyAskForIt);
  if (next === "SayIt") return sentence;
  return next === "LeaveItOut" ? "" : begun(whereTheRestBegins(sentence, heardWords));
}

export function afterBeingCutOff(broken: BrokenOff | undefined, heardNow: string): string {
  if (broken === undefined) return "";
  const heard = broken.heard.map((words) => `"${words}"`).join(" and then ");
  const missed = broken.rest === "" ? "" : ` They did not hear: "${broken.rest}"`;
  const then = asksForItAgain(heardNow)
    ? "They ask for it again: say it once more, whole and shorter."
    : broken.rest === ""
      ? "They were not done, so forget what you wanted to say. Answer everything that they have said now, and do not begin with the words that they have heard."
      : "First answer what they say now. When their words already answer what you wanted to ask, do not ask it any more, and do not say again what you don't have. Otherwise go on with what they did not hear, in a few new words. Never begin with the words that they have heard, and never start from the beginning.";
  return `\nThey talked while you were talking, so you stopped. They heard only: ${heard}${missed}\n${then}`;
}
