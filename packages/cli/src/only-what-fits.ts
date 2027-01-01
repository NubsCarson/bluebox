// spec/call/quick.md, "Story: Answer at once, and only when they are done"
import { forWhomAndWhat, questionOf, type FirstWords } from "./first-words.ts";
import { onlyTrueWords, theTruthFor, withoutBringingItUp, withoutSayingItAgain } from "./the-truth.ts";

const OFFERS_HELP = /\bhow (?:can|may|could) i (?:help|assist|be of)\b|\bwhat can i do for (?:you|them|him|her)\b/;
const PROMISES_NO_MORE_CALLS = /\b(?:won t|will not|not going to|never) (?:\w+ )?(?:call|bother|disturb|contact|ring)(?: (?:you|this number|here|there))?(?: ever)? (?:again|any ?more)\b|\bno more calls from\b/;
const WANT_NO_MORE_CALLS =
  /\b(?:stop|quit|don t|do not|never|no more|not (?:to )?(?:call|interested)|remove|take (?:me|us|this number|my number) off|leave (?:me|us) alone|lose (?:this|my) number|unsubscribe|block|harass\w*|police|lawyer|enough|sick of|tired of|busy|how did you get|scam|spam)\b/;
const ENDS_WITH_A_GOODBYE = /\b(?:good ?bye|bye(?:[ -]bye)?)[.!]*$/i;

function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function asksWhatTheCallerNeeds({ callerName }: FirstWords, words: string): boolean {
  if (callerName === "") return false;
  const needs = new RegExp(`\\bwhat (?:else )?(?:does|would|did|do|is|can) (?:${plain(callerName)}|they|he|she) (?:\\w+ )?(?:needs?|wants?|like|looking for|after)\\b`, "u");
  return OFFERS_HELP.test(words) || needs.test(words);
}

export function onlyWhatFits(first: FirstWords, heard: string): (sentence: string) => string {
  let hasAskedAgain = false;
  return (sentence) => {
    const words = plain(sentence);
    if (asksWhatTheCallerNeeds(first, words)) {
      const question = hasAskedAgain ? "" : questionOf(first);
      hasAskedAgain = true;
      return question;
    }
    if (PROMISES_NO_MORE_CALLS.test(words) && !WANT_NO_MORE_CALLS.test(plain(heard))) return ENDS_WITH_A_GOODBYE.test(sentence) ? "Goodbye." : "";
    return withoutBringingItUp(first, heard, onlyTrueWords(first, sentence));
  };
}

export function onlyFittingText(first: FirstWords, heard: string, text: string, otherwise: string): string {
  const fits = onlyWhatFits(first, heard);
  const sentences = text.split(/(?<=[.!?…])\s+/);
  const kept = sentences.map(fits);
  if (kept.every((sentence, at) => sentence === sentences[at])) return text;
  return kept.filter((sentence) => sentence !== "").join(" ") || whenNothingFits(first, otherwise);
}

export function whenNothingFits(first: FirstWords, otherwise: string): string {
  return forWhomAndWhat(first) || otherwise;
}

export function theTruthFirst(first: FirstWords, { heard, hello }: { readonly heard: string; readonly hello: string }, say: (sentence: string) => void) {
  const said = theTruthFor(first, heard) || hello;
  let hasMore = false;
  if (said !== "") say(said);
  const rest = (sentence: string) => (said === "" ? sentence : withoutSayingItAgain(first, said, sentence));
  return {
    said,
    rest,
    hasMore: () => hasMore,
    say: (sentence: string) => {
      const words = rest(sentence);
      if (words === "") return;
      hasMore = true;
      say(words);
    },
    finish: (hasFailed = false) => {
      if ((hello !== "" || (hasFailed && said !== "")) && !hasMore) say(questionOf(first) || whenNothingFits(first, ""));
    },
  };
}
