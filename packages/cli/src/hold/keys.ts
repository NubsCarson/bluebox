// spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { generateDtmfPcm16, pcm16ToBytes } from "@bluebox/voice";
import { Hold } from "./rules.ts";

const KEYS_ANSWER = /^(?:\[KEYS ([0-9*#,]+)\]|([0-9*#]+))$/;
const MARK = /\[[^\]]*\]?/g;
const PAUSE_AFTER_A_TONE_MS = 100;
const QUIET_BEFORE_MS = 200;
const MOST_COMMAS = 6;
const KEYS_SHOWN = 2;
const MOST_WORDS_FOR_A_MACHINE = 16;
export const UNKNOWN_NUMBER = "This number is not in the errand, so it is not given. Choose another way, or wait for a person.";
export const NOT_NAMED = "The words you heard do not name this key, so it was not pressed. Take another key only when its own choice is right for what the caller wants, never because it is the one that is left. Otherwise say in words what is wanted, or answer [WAIT].";
export const AN_OFFER_IS_TAKEN = "This key takes a call back or a survey, and that is never wanted. Press the key for waiting on this line or for no when one is named, otherwise answer [WAIT].";
export const UNKNOWN_NAME = "This name of a person is not in the errand, so it is not given. Say the department or the reason for the call, or answer [WAIT].";
export const NOT_HEARD_WHAT_FOR = "The ears missed what this key is for, so it was not pressed. Never guess it. Take another key only when its own choice was heard and is right, otherwise answer [WAIT].";
export const ONLY_PLAYS_IT_AGAIN = "This key only plays the same announcement again, and you have heard all of it. Take the key whose choice fits best, such as the one for all other questions or for a person. If there is none, answer [WAIT].";
export const NO_MENU = "No menu asked for keys or for a few words. Only [WAIT] or [PERSON] is right here.";
export const TOO_LONG_FOR_A_MACHINE = "Too long. At most 8 words.";
export const NOT_THE_TRUTH = "You are an AI. Never say that you are a person, and never ask to record.";
const DIGIT_WORDS: Readonly<Record<string, string>> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  thirteen: "13",
  fourteen: "14",
  fifteen: "15",
  sixteen: "16",
  seventeen: "17",
  eighteen: "18",
  nineteen: "19",
};
const TENS: Readonly<Record<string, string>> = { twenty: "2", thirty: "3", forty: "4", fifty: "5", sixty: "6", seventy: "7", eighty: "8", ninety: "9" };
const TIMES: Readonly<Record<string, number>> = { double: 2, triple: 3 };

export type MenuAnswer =
  | { readonly kind: "keys"; readonly keys: string }
  | { readonly kind: "words"; readonly words: string }
  | { readonly kind: "wait" }
  | { readonly kind: "person" }
  | { readonly kind: "not-allowed"; readonly why: string };

export function readMenuAnswer(answer: string): MenuAnswer {
  const text = answer.trim();
  if (text === "[WAIT]") return { kind: "wait" };
  if (text === "[PERSON]") return { kind: "person" };
  const [, marked, alone] = KEYS_ANSWER.exec(text) ?? [];
  const keys = marked ?? alone;
  if (keys !== undefined) return { kind: "keys", keys };
  if (text.includes("[")) return { kind: "not-allowed", why: "Keys stand alone, like [KEYS 2], with nothing before or after them." };
  return text === "" ? { kind: "wait" } : { kind: "words", words: text.replace(/\s+/g, " ") };
}

export function withoutMarks(words: string): string {
  return words.replace(MARK, " ").replace(/\s+/g, " ").trim();
}

export function isShortEnoughForAMachine(words: string): boolean {
  return words.split(" ").length <= MOST_WORDS_FOR_A_MACHINE;
}

export function numbersIn(text: string): readonly string[] {
  const asDigits = text
    .toLowerCase()
    .replace(/\b(double|triple)[\s-]+(\p{L}+|\d)\b/gu, (whole, times: string, digit: string) => {
      const one = DIGIT_WORDS[digit] ?? digit;
      return /^\d$/.test(one) ? one.repeat(TIMES[times] ?? 1) : whole;
    })
    .replace(new RegExp(`\\b(${Object.keys(TENS).join("|")})(?:[\\s-]+(one|two|three|four|five|six|seven|eight|nine))?\\b`, "g"), (_, ten: string, one?: string) =>
      `${TENS[ten] ?? ""}${one === undefined ? "0" : (DIGIT_WORDS[one] ?? "0")}`,
    )
    .replace(/\p{L}+/gu, (word) => DIGIT_WORDS[word] ?? word);
  return (asDigits.match(/\d(?:[\s().,/-]*\d)*/g) ?? []).map((number) => number.replace(/\D/g, ""));
}

const KEY_WORDS: Readonly<Record<string, string>> = { star: "*", asterisk: "*", estrella: "*", pound: "#", hash: "#", numeral: "#", uno: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9", cero: "0" };
const KEY = "([0-9*#])(?![0-9])";
const PRESSES = "(?:press|pressing|prep|dial|push|enter|choose|select|hit|marque|oprima|pulse)";
const BETWEEN = "(?: (?:or say|say|the|number|key|button|option|now|el|la|n[uú]mero|tecla))*";
const FOR_WHAT = "(?:for|to(?! [0-9])|if|when|para)";
const WORDS_OF_THE_KEY = "(?: (?:say|press|the|number|key|button|option|el|la|n[uú]mero|tecla))*";
const COUNTS_THINGS = ["of", "at", "in", "on", "than", "over", "under", "from", "until", "till", "by", "between", "with", "within", "every", "next", "last", "about", "only", "all", "any", "another", "after", "before", "for", "to", "age", "ages", "room", "suite", "gate", "line", "[0-9]"];
const NO_COUNT = COUNTS_THINGS.map((word) => `(?<!\\b${word} )`).join("");
const NAMES_A_KEY = [
  new RegExp(`\\b${PRESSES}${BETWEEN} ${KEY}`, "g"),
  new RegExp(`(?:^|[.,;?!] )(?:for|to|if)\\b[^.;?!]{2,80}?[,.;?!]+ (?:it s |that s |is )?${KEY}(?= *(?:[.,;?!]|$))`, "g"),
  new RegExp(`(?:^|[.,;?!] )${KEY},? (?:for|to|if|para)\\b`, "g"),
] as const;
const NAMES_ONE_MORE = [
  new RegExp(`(?:,|(?<!\\bbetween [0-9]+ )\\b(?:or|and))${WORDS_OF_THE_KEY} ${KEY}(?: (?:key|button|now))?,? ${FOR_WHAT}\\b`, "g"),
  new RegExp(`(?<!\\b[0-9]+ )\\bor${WORDS_OF_THE_KEY} ${KEY}(?: (?:key|button|now))?(?= *(?:[.,;?!]|$))`, "g"),
  new RegExp(`${NO_COUNT}(?<![0-9*#])${KEY} ${FOR_WHAT}\\b`, "g"),
] as const;
const A_LIST_OF_KEYS = new RegExp(`\\b${PRESSES}${BETWEEN} ${KEY}(?:(?:,| or| and|, or|, and)${WORDS_OF_THE_KEY} ${KEY})+(?= *(?:[.,;?!]|$)| ${FOR_WHAT}\\b)`, "g");
const A_NAME_AND_ITS_KEY = new RegExp(`(?:^|[.;?!] )[\\p{L} ]{2,60}, ${KEY}(?= *(?:[.;,?!]|$))`, "gu");
const SAYS_PRESS = new RegExp(`\\b${PRESSES}\\b`);

export function inPhoneKeys(said: string): string {
  return said
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/\p{L}+/gu, (word) => DIGIT_WORDS[word] ?? KEY_WORDS[word] ?? word)
    .replace(/\b(press|prep) (?:to|too)(?= *[.,;?!]|$)/g, "press 2")
    .replace(/\b(press|prep) (?:for|fore)(?= *[.,;?!]|$)/g, "press 4")
    .replace(/\b(press|prep) ate\b/g, "press 8")
    .replace(/\b(press|prep) won\b/g, "press 1")
    .replace(/\s+/g, " ");
}

function keysBehindAPress(text: string): readonly string[] {
  return text.split(/(?<=[.;?!]) /).flatMap((sentence) => {
    const at = sentence.search(SAYS_PRESS);
    if (at < 0) return [];
    const rest = sentence.slice(at);
    const inLists = [...rest.matchAll(A_LIST_OF_KEYS)].flatMap(([list]) => list.match(/[0-9*#]/g) ?? []);
    return [...inLists, ...found(NAMES_ONE_MORE, rest)];
  });
}

function found(patterns: readonly RegExp[], text: string): readonly string[] {
  return patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1] ?? "")).filter(Boolean);
}

export function keysNamed(said: string): ReadonlySet<string> {
  const text = inPhoneKeys(said);
  const choices = found([NAMES_A_KEY[1]], text);
  if (!SAYS_PRESS.test(text)) return new Set(choices.length > 1 ? choices : []);
  return new Set([...found([...NAMES_A_KEY, A_NAME_AND_ITS_KEY], text), ...keysBehindAPress(text)]);
}

const AN_OFFER = /\bcall(?:ed|ing)? (?:(?:you|me|us) )?back\b|\bcallback\b|\breturn (?:your|the) call\b|\bsurvey\b/;
const SAYS_YES = /\b(?:yes|accept|agree)\b/;
const TOLD_BEHIND_THE_KEY = /^(?: (?:key|button|now))* (?:for|to|if|when|and)\b/;
const TOLD_BEFORE_THE_KEY = /\b(?:for|to|if)\b/;

export function choiceOf(key: string, sentence: string): string {
  const named = keysNamed(sentence);
  const places = [...sentence.matchAll(/(?<![0-9*#])[0-9*#](?![0-9])/g)].filter(([one]) => named.has(one)).map(({ index }) => index);
  const at = places.findIndex((place) => sentence[place] === key);
  const place = places[at];
  if (place === undefined) return "";
  const before = sentence.slice((places[at - 1] ?? -1) + 1, place);
  const behind = sentence.slice(place + 1, places[at + 1]);
  return TOLD_BEHIND_THE_KEY.test(behind) || !TOLD_BEFORE_THE_KEY.test(before) ? behind : before;
}

export function takesAnOffer(key: string, said: string): boolean {
  const sentences = inPhoneKeys(said).split(/(?<=[.;?!]) /);
  return sentences.some((sentence, at) => {
    const choice = choiceOf(key, sentence);
    return AN_OFFER.test(choice) || (SAYS_YES.test(choice) && AN_OFFER.test(sentences[at - 1] ?? ""));
  });
}

function isKnownNumber(digits: string, errand: string, said: string): boolean {
  const isWritten = numbersIn(errand).some((number) => number.includes(digits));
  return Hold.numberIsKnown(digits.length, isWritten, numbersIn(said).includes(digits));
}

export function saysAnUnknownNumber(words: string, errand: string, said: string): boolean {
  return numbersIn(words).some((digits) => digits.length > 1 && !isKnownNumber(digits, errand, said));
}

export function whyNotPressed(keys: string, menu: { readonly waits: boolean; readonly errand: string; readonly said: string }): string {
  const pressed = keys.replaceAll(",", "");
  const digits = pressed.replace(/\D/g, "");
  const written = numbersIn(menu.errand);
  const isWritten = digits.length === 1 ? written.includes(digits) : digits !== "" && written.some((number) => number.includes(digits));
  const isSaid = numbersIn(menu.said).includes(digits);
  const isNamed = pressed.length === 1 && keysNamed(menu.said).has(pressed);
  const onlyPhoneKeys = /^[0-9*#,]+$/.test(keys) && keys.length - pressed.length <= MOST_COMMAS;
  if (Hold.mayPress(menu.waits, onlyPhoneKeys, pressed.length, isNamed, digits.length, isWritten, isSaid)) return "";
  if (!menu.waits) return "No menu is waiting for keys.";
  if (!onlyPhoneKeys || pressed.length < 1 || pressed.length > Hold.mostKeysAtOnce) {
    return `Only 0 to 9, * and #, at most ${String(Hold.mostKeysAtOnce)} keys at a time.`;
  }
  return digits.length > 1 ? UNKNOWN_NUMBER : NOT_NAMED;
}

export function keyTones(keys: string, rate: number, loudness: number): Int16Array {
  const tones = generateDtmfPcm16(keys, { sampleRate: rate, toneMs: Hold.toneMilliseconds, pauseMs: PAUSE_AFTER_A_TONE_MS, amplitude: loudness });
  const quiet = Math.round((rate * QUIET_BEFORE_MS) / 1000);
  const sound = new Int16Array(quiet + tones.length + quiet);
  sound.set(tones, quiet);
  return sound;
}

export function keysInWords(keys: string): string {
  const pressed = keys.replaceAll(",", "");
  if (pressed.length > KEYS_SHOWN) return `A menu: typed a number with ${String(pressed.length)} keys`;
  return `A menu: pressed ${[...pressed].map((key) => (key === "*" ? "star" : key === "#" ? "pound" : key)).join(" and ")}`;
}

interface Voice {
  readonly say: (text: string, onSound: (pcm: Uint8Array) => void) => Promise<void>;
}

export function withKeyTones<V extends Voice>(voice: V, rate: number, loudness: number): { readonly voice: V; readonly keysLine: (keys: string) => string } {
  const waiting = new Map<string, Uint8Array>();
  return {
    voice: {
      ...voice,
      say: async (text, onSound) => {
        const tones = waiting.get(text);
        if (tones === undefined) {
          await voice.say(text, onSound);
          return;
        }
        waiting.delete(text);
        onSound(tones);
      },
    },
    keysLine: (keys) => {
      const line = `(${keysInWords(keys)})`;
      waiting.set(line, pcm16ToBytes(keyTones(keys, rate, loudness)));
      return line;
    },
  };
}
