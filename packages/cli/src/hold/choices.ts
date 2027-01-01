// spec/call/hold.md, "Story: Wait on hold and get through a menu / A menu is heard to its end before a key is pressed"
import { choiceOf, inPhoneKeys, keysNamed } from "./keys.ts";

const WORDS_AROUND_A_KEY =
  /\b(?:press|pressing|prep|dial|push|enter|choose|select|hit|say|key|button|number|option|the|please|now|or|and|then|simply|just|marque|oprima|pulse|el|la|n[uú]mero|tecla)\b|[0-9*#]/g;
const SAYS_WHAT_FOR = /^(?:and |or |otherwise )?(?:for|to|if|when|in order|para|si)\b|\?$/;
const MOST_WORDS_OF_A_NAME = 3;
const PRESSES_NOTHING = /\b(?:press|oprima)[.,;]?(?= *(?:for|to|if|para|si)\b(?! *[.,;?!])| *$)/;
const THE_ANNOUNCEMENT = "(?:menu|options|choices|message|announcement|list)";
const PLAYS_IT_AGAIN = new RegExp(
  [
    `\\b(?:repeat|replay)(?: \\S+){0,4} ${THE_ANNOUNCEMENT}\\b`,
    `\\b(?:hear|listen to) (?:this|these|those)(?: \\S+)? ${THE_ANNOUNCEMENT}\\b`,
    "\\b(?:hear|repeat|replay|listen to) (?:this|these|that|it)(?= *(?:[.,;?!]|$))",
    "\\b(?:hear|repeat|replay|listen)(?: \\S+){0,6} (?:again|once more)\\b",
  ].join("|"),
);

const sentencesOf = (said: string): readonly string[] => inPhoneKeys(said).split(/(?<=[.;?!]) /).map((sentence) => sentence.trim());
const isOnlyAKey = (sentence: string): boolean => !/\p{L}/u.test(sentence.replace(WORDS_AROUND_A_KEY, " "));

function saysWhatFor(sentence: string | undefined): boolean {
  if (sentence === undefined || keysNamed(sentence).size > 0) return false;
  const words = sentence.replace(/[^\p{L}\p{N} ]+/gu, " ").split(" ").filter(Boolean);
  return SAYS_WHAT_FOR.test(sentence) || (words.length > 0 && words.length <= MOST_WORDS_OF_A_NAME);
}

export function missedChoices(said: string): readonly string[] {
  if (keysNamed(said).size < 2) return [];
  const sentences = sentencesOf(said);
  const missed = sentences.flatMap((sentence, at) => (isOnlyAKey(sentence) && !saysWhatFor(sentences[at - 1]) ? [...keysNamed(sentence)] : []));
  const heard = new Set(sentences.filter((sentence, at) => !isOnlyAKey(sentence) || saysWhatFor(sentences[at - 1])).flatMap((sentence) => [...keysNamed(sentence)]));
  return [...new Set(missed)].filter((key) => !heard.has(key));
}

export function missesAKey(said: string): boolean {
  return PRESSES_NOTHING.test(inPhoneKeys(said));
}

export function keyThatPlaysItAgain(said: string): string | undefined {
  const sentences = sentencesOf(said);
  return [...keysNamed(said)].find((key) =>
    sentences.some((sentence, at) => PLAYS_IT_AGAIN.test(choiceOf(key, sentence)) || (isOnlyAKey(sentence) && keysNamed(sentence).has(key) && PLAYS_IT_AGAIN.test(sentences[at - 1] ?? ""))),
  );
}
