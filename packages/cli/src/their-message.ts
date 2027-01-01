// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / The first words come after a hello or two quiet seconds, once and in one breath"
import { numbersIn, readQuestion } from "./first-words.ts";

const MOST_WORDS_KEPT = 24;
const PASS_IT_ON =
  /(?:^|[.!?]\s+|\band )(?:please )?(?:(?:tell|inform|remind) (?!(?:me|us|myself)\b)(?:[\p{L}.'-]+ ){1,4}?|let (?!(?:me|us)\b)(?:[\p{L}.'-]+ ){1,4}?know |say (?:to (?:[\p{L}.'-]+ ){1,4}?)?(?=that ))(?:that (.+?)|((?:I|I'm|im|I'll|I've|I'd|my)\b.+?))(?=\s*(?:[.!?;](?:\s|$)|,? and (?:ask|see if|find out|check|tell|let|say)\b|$))/iu;
const CALLS_SOMEBODY = /^(?:please )?(?:call|phone|ring) (?:[\p{L}.'-]+ ){1,5}$/iu;
const SAYS_IT_TO_THEM = /^and (?:please )?\w+ (?:him|her|them)\b/i;
const MEANS_NOTHING_ALONE = new Set(
  "a an the and or but so that this these those to of in on at for with from by as than then too also just please i i'm im i'll i've i'd me my mine myself we we're we'll we've us our ours you you're your yours he he's she she's they they're them him her his hers their theirs it it's its there there's here one am is are was were be been being has have had do does did will would can could shall should may might must need needs want wants like".split(" "),
);
const SAYS_NOT = /\b(?:not|no|never|cannot|nothing|nobody|none|unable|\w+n't)\b/;
const SAYS_WHY_IT_CALLS = /^(?:I'm|im|I am) (?:just )?(?:calling|phoning)\b/i;
const SPEAKS_OF_OTHERS = /\b(?:he|she|they|them|him|her|his|hers|their|theirs|we|us|our|ours|you|your|yours|myself|(?:he|she|they|we|you)'(?:s|re|ll|ve|d))\b/i;
const SAID_OF_SOMEBODY: readonly (readonly [RegExp, string])[] = [
  [/\bI(?:'m| am)\b|\bim\b/gi, "is"],
  [/\bI(?:'ll| will)\b/gi, "will"],
  [/\bI(?:'ve| have)\b/gi, "has"],
  [/\bI haven't\b/gi, "hasn't"],
  [/\bI don't\b/gi, "doesn't"],
  [/\bI do not\b/gi, "does not"],
  [/\bI (?=(?:can|can't|cannot|could|couldn't|won't|would|wouldn't|should|shouldn't|may|might|must|was|wasn't|had|hadn't|did|didn't)\b)/gi, ""],
];

interface Message {
  readonly words: string;
  readonly isAll: boolean;
}

function straight(text: string): string {
  return text.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

function messageIn(task: string): Message | undefined {
  const text = straight(task);
  const found = PASS_IT_ON.exec(text);
  const words = (found?.[1] ?? found?.[2] ?? "").trim();
  if (found === null || words === "" || SAYS_WHY_IT_CALLS.test(words) || words.split(" ").length > MOST_WORDS_KEPT) return undefined;
  const before = text.slice(0, found.index);
  const isAlone = before === "" || (CALLS_SOMEBODY.test(before) && SAYS_IT_TO_THEM.test(found[0]));
  return { words, isAll: isAlone && /^[.!?]*$/.test(text.slice(found.index + found[0].length)) };
}

function wordsOf(text: string): readonly string[] {
  return straight(text).toLowerCase().match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu) ?? [];
}

function formsOf(word: string): readonly string[] {
  const alone = word.replace(/'s$/, "");
  return [alone, `${alone}s`, `${alone}es`, `${alone}'s`, alone.replace(/y$/, "ies"), alone.replace(/s$/, "")];
}

export function lostFrom(sentence: string, task: string): readonly string[] {
  const message = messageIn(task)?.words.toLowerCase() ?? "";
  const said = new Set(wordsOf(sentence));
  const numbers = numbersIn(sentence);
  const lost = wordsOf(message).filter((word) => {
    const inDigits = [...numbersIn(word)];
    if (inDigits.length > 0) return false;
    return !MEANS_NOTHING_ALONE.has(word) && !SAYS_NOT.test(word) && !formsOf(word).some((form) => said.has(form));
  });
  const lostNumbers = [...numbersIn(message)].filter((number) => !numbers.has(number));
  const lostNot = SAYS_NOT.test(message) && !SAYS_NOT.test(straight(sentence).toLowerCase()) ? ["not"] : [];
  return [...new Set([...lost, ...lostNumbers, ...lostNot])];
}

function turnedRound(callerName: string, task: string): string {
  const message = messageIn(task);
  if (message?.isAll !== true || SPEAKS_OF_OTHERS.test(message.words)) return "";
  const turned = SAID_OF_SOMEBODY.reduce((words, [theirs, ours]) => words.replace(theirs, `${callerName} ${ours}`), message.words)
    .replace(/\b(?:my|mine)\b/gi, `${callerName}'s`)
    .replace(/\bme\b/gi, callerName);
  return /\bI\b|\bI'/.test(turned) ? "" : `${turned.charAt(0).toUpperCase()}${turned.slice(1)}.`;
}

export function inTheirOwnWords(callerName: string, task: string): string {
  return readQuestion({ callerName }, turnedRound(callerName, task), task);
}
