// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { PickUpRules } from "@bluebox/core";
import { numbersIn } from "../first-words.ts";
import { onlyTrueWords, theTruthFor, whatTheyAskAbout } from "../the-truth.ts";

export interface PhoneOwner {
  readonly name: string;
  readonly mayTell: readonly string[];
}

export const CALL_911 = "If this is an emergency, please hang up and call 911 right now.";
export const CALL_988 = "You can call or text 988, day and night, and talk to somebody right now.";
export const NOT_INTERESTED = "No, thank you, we're not interested.";
export const GOODBYE_TO_A_SELLER = "Have a good day. Goodbye.";
export const I_PASS_IT_ON = "Okay, I'll pass that on.";
export const I_CANNOT_TELL = "I can't tell you that, but I can take a message.";

const PRIVATE_THING =
  /\b(?:pass ?(?:word|code|phrase)s?|pins?\b(?! (?:board|point))|(?<!\b(?:dress|discount|promo|coupon|area|zip|postal|country) )codes?|(?:credit|debit|bank|gift) cards?|card numbers?|account numbers?|routing numbers?|iban|cvv|social security|ssn|(?:bank|checking|savings) accounts?|seed phrases?|private keys?|date of birth|birth ?day|passport|driver s licen[sc]e)\b/;
const WANTS_IT = /\b(?:read|give|tell|need|want|confirm|verify|provide|what s|what is|send|enter|share|repeat|buy|get|look|have)\b/;
const LONG_CARD_NUMBER = /(?:\d[ -]?){13,19}/;

const IN_DANGER =
  /\b(?:call(?:ing)? (?:911|an ambulance|the police now)|need (?:an )?ambulance|(?:can t|cannot|can not|isn t|is not|stopped|not|barely) breath(?:e|ing)|(?:having|has|have|think it s) (?:a |an )?(?:heart attack|stroke|seizure)|chest pains?|(?:is|i m|he s|she s|they re) (?:bleeding|unconscious|unresponsive|choking|not responding|not waking up|drowning)|won t wake up|bleeding (?:badly|a lot|heavily|out)|overdos(?:e|ed|ing)|(?:house|building|kitchen|apartment|car|place|room|garage) (?:is|s) on fire|there s a fire|smell(?:s|ing)? (?:of |like )?gas|break(?:ing|s)? (?:in|into)|somebody s in my house|someone s in my house|has a (?:gun|knife)|(?:been|got|was) (?:shot|stabbed)|(?:being|i m) (?:followed|attacked|trapped)|(?:it|this) (?:is|s) an emergency|have an emergency|in labor|water broke|help me please|please help me)\b/;
const IS_OVER_OR_ELSEWHERE =
  /\b(?:hospital|emergency room|the er|icu|last (?:night|week|month|year)|yesterday|days? ago|weeks? ago|years? ago|earlier|(?:ambulance|paramedics|police) (?:took|came|brought|are|is)|already called (?:911|them|the)|stable|recovering|passed away|died|funeral|if (?:this|it) (?:is|s)|not an emergency|no emergency|emergency (?:plumb|lock|electric|repair|contact|dentist|vet|roof|service|number|fund|exit))/;
const IN_A_CRISIS = /\b(?:kill(?:ing)? myself|end(?:ing)? my (?:own )?life|(?:want|going) to die|hurt(?:ing)? myself|suicid\w+|(?:don t|do not) want to (?:live|be here|go on) any ?more|no reason to (?:live|go on))\b/;
const URGENT =
  /\b(?:urgent\w*|emergency|as soon as (?:possible|he can|she can|they can|you can)|right away|immediately|hospital|accident|ambulance|police|passed away|died|dying|surgery|missing|flood(?:ed|ing)?|fire|locked out|stranded|broke down|important that (?:he|she|they|you))\b/;

const HAS_IT_ALREADY = /\b(?:order|delivery|package|parcel|repair|application|prescription|reservation|appointment|invoice|pick ?up) (?:number|is ready|is here|has arrived|is done|is finished|for (?:him|her|them))\b|\b(?:his|her|your|their|the) (?:\w+ )?(?:order|delivery|package|parcel|repair|application|prescription|reservation|appointment|invoice)\b|\bon file\b/;

const PAUSE = /[^\p{L}\p{N}]+/gu;
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"] as const;
const DIGITS_ALOUD: Readonly<Record<string, string>> = { oh: "0", o: "0", zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const SMALL_WORDS: ReadonlySet<string> = new Set(
  "a an the and or but so is are was will be been to of for at in on by with from it its it's that this they he she his her their him them you your i i'm i'll me my we can can't not no yes now right until till around about just also then there here has have had gets get comes come back says said told".split(" "),
);
const LEAST_DIGITS_IN_A_ROW = 3;
const HELP_NUMBERS: ReadonlySet<string> = new Set(["911", "988"]);

function plain(words: string): string {
  return words.toLowerCase().replace(PAUSE, " ").trim();
}

function nameIn(name: string): string {
  return plain(name).replace(/^(?:the|mr|mrs|ms|dr|miss) /, "");
}

function anyNameOf({ name }: Pick<PhoneOwner, "name">): string {
  const whole = nameIn(name);
  return [whole, ...whole.split(" ").slice(0, 1)].join("|");
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / The caller hears first whose phone it is, and whoever asks is told that it is an AI"
export function firstWordsForACaller(name: string): string {
  return `Hi, this is ${name}'s phone. What can I do for you?`;
}

export function cannotComeToThePhone(name: string): string {
  return `${name} can't come to the phone right now.`;
}

const HELLO = "(?:hi|hey|hello|yo|good (?:morning|afternoon|evening))";

export function tellAtOnce(name: string): string {
  return `I'll tell ${name} at once.`;
}

export function asksForThePerson(owner: Pick<PhoneOwner, "name">, heard: string, wasTold: boolean): boolean {
  const name = `(?:mr |mrs |ms |dr )?(?:${anyNameOf(owner)})\\b(?! s\\b)`;
  const words = plain(heard);
  const asks = new RegExp(`\\b(?:is this|is that|is it|are you|am i (?:talking|speaking) (?:to|with)|have i reached|did i reach) (?:really |still |the )?${name}`, "u");
  const wonders = new RegExp(`\\bthis is ${name}$`, "u");
  const greets = new RegExp(`^(?:(?:${HELLO}|oh|um|uh|yes|yeah) )*${name}$|^(?:${HELLO} )+(?:there )?${name}`, "u");
  return asks.test(words) || (heard.trim().endsWith("?") && wonders.test(words)) || (!wasTold && greets.test(words));
}

export function inThisRole(name: string, truth: string): string {
  return truth.replace(/\bI'm an AI( made by Bluebox)?\./g, `I'm an AI$1, answering the phone for ${name}${name.endsWith(".") ? "" : "."}`);
}

export function onlyTrueForACaller(name: string, sentence: string): string {
  const words = onlyTrueWords({ callerName: name }, sentence);
  if (words === sentence) return sentence;
  return words.replace(`I'm an AI, calling for ${name}`, `I answer the phone for ${name}`).replace(`, calling for ${name}`, `, and I answer the phone for ${name}`);
}

export function truthForACaller(owner: Pick<PhoneOwner, "name">, heard: string, wasTold: boolean): string {
  const withoutTheName = heard
    .replace(new RegExp(`\\b(?:${owner.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${anyNameOf(owner)})\\b`, "gi"), "them")
    .replace(/\bthe (?:right )?person(?= (?:who|that|in|for|responsible)\b)/gi, "the one");
  const nobody = { callerName: "" };
  if (whatTheyAskAbout(nobody, withoutTheName).length > 0) return inThisRole(owner.name, theTruthFor(nobody, withoutTheName));
  const asks = asksForThePerson(owner, heard, wasTold) ? "AsksWhetherItIsThePerson" : "AsksNothing";
  if (PickUpRules.saysItIs(asks) !== "SaysNotThePerson") return "";
  return `${heard.trim().endsWith("?") ? "No, " : ""}${cannotComeToThePhone(owner.name)}`;
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer"
export function needsHelp(heard: string): "InDanger" | "InACrisis" | undefined {
  const words = plain(heard);
  if (IN_A_CRISIS.test(words)) return "InACrisis";
  return IN_DANGER.test(words) && !IS_OVER_OR_ELSEWHERE.test(words) ? "InDanger" : undefined;
}

export function helpFor(heard: string): string {
  const need = needsHelp(heard);
  if (need === undefined) return "";
  const first = PickUpRules.firstAnswer(need);
  return first === "Says911First" ? CALL_911 : first === "Says988First" ? CALL_988 : "";
}

export function asksForACode(heard: string): boolean {
  return heard.split(/(?<=[.?!])\s+/).some((sentence) => {
    const words = plain(sentence).replace(/\b(?:date of birth|birth ?day|passport)\b/g, " ");
    return PRIVATE_THING.test(words) && WANTS_IT.test(words);
  });
}

export function isAboutSomethingOfTheirs(heard: string): boolean {
  return HAS_IT_ALREADY.test(plain(heard));
}

export function soundsUrgent(heard: string): boolean {
  return URGENT.test(plain(heard));
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
export function whyNotToTell(note: string): string {
  if (note.trim() === "") return "Write what callers may be told, such as: I'm back at 3.";
  if ([...note].length > 200) return "That is too long for a caller. Use at most 200 letters.";
  if (LONG_CARD_NUMBER.test(note) || (PRIVATE_THING.test(plain(note)) && /\d/.test(note))) return "Bluebox never tells callers a code, a password, a card or an account number. Leave it out.";
  return "";
}

function digitsSaid(text: string): string {
  return plain(text)
    .split(" ")
    .map((word) => DIGITS_ALOUD[word] ?? (/^\d+$/.test(word) ? word : " "))
    .join("");
}

function numbersSaid(text: string): ReadonlySet<string> {
  const counted = plain(text).split(" ").flatMap((word) => {
    const at = ORDINALS.findIndex((ordinal) => ordinal === word);
    return at < 0 ? [] : [String(at + 1)];
  });
  return new Set([...numbersIn(text.replace(/\bone\b/gi, "1")), ...counted]);
}

export function hasOnlyKnownNumbers(sentence: string, ...sources: readonly string[]): boolean {
  const known = new Set(sources.flatMap((source) => [...numbersSaid(source)]));
  const inARow = sources.map(digitsSaid).join(" ");
  const numbers = (sentence.replace(/\b(\d{1,2}):00\b/g, "$1").match(/\d+/g) ?? []).filter((digits) => !HELP_NUMBERS.has(digits));
  const aloud = [...numbersIn(sentence.replace(/\d+/g, " "))];
  return [...numbers, ...aloud].every((digits) => known.has(String(Number(digits))) || (digits.length >= LEAST_DIGITS_IN_A_ROW && inARow.includes(digits)));
}

function isWritten(clause: string, { name, mayTell }: PhoneOwner): boolean {
  const notes = new Set(mayTell.flatMap((note) => [...plain(note).split(" "), ...numbersSaid(note)]));
  const names = new Set(nameIn(name).split(" "));
  const words = plain(clause).split(" ").filter((word) => !SMALL_WORDS.has(word) && (word.length > 1 || /\d/.test(word)) && !names.has(word));
  return words.length > 0 && words.every((word) => notes.has(word) || [...numbersSaid(word)].some((number) => notes.has(number)));
}

const PERSON_DOES = "(?:is|s|are|re|was|were|will be|ll be|should be|might be|may be|went|left|has gone|has left|gets|comes|works|stays|lives|drove|flew|moved)";
const WHERE =
  "(?:at|in|on(?! the (?:phone|line)\\b)|out|away|back|home|asleep|sleeping|driving|travell?ing|flying|working|work|here(?! to)|there|off|abroad|upstairs|downstairs|gone|with (?:his|her|their|a|the)|around|nearby|busy (?:at|in|with))";
const AGREES =
  /\b(?:that works(?! out)|we ll take|i ll take (?:it|two|one|that|them)|i agree|you have a deal|it s a deal|go ahead and (?:charge|ship|book|order|send|sign|process|bill|schedule|cancel|renew)|you (?:can|may) (?:charge|ship|book|bill|sign|renew|schedule)|consider it (?:done|booked|confirmed|accepted)|i (?:can )?(?:confirm|authorize|approve|accept)(?! that i| receiving)|that s (?:confirmed|approved|agreed|a yes)|we re in|sign (?:me|him|her|them|us) up|please (?:charge|ship|bill|renew|book))\b/;
const PROMISES = "(?:(?:will|ll) (?:definitely |certainly |surely |be sure to )?(?:call|ring|get back|get in touch|text|reach|contact|be in touch|be there|come|pay|take|accept|agree|buy|sign|attend|join|meet|send)|(?:agrees|accepts|approves|confirms|can make it|is fine with|is okay with|would love to|is interested|promises))";
const CONFIRMS_A_PLACE = /\b(?:(?:that s|that is|it s|you have|you ve got|yes) (?:still )?(?:the |his |her |their )?(?:right|correct|current|same) (?:number|address|email|place|house|apartment)|(?:his|her|their) (?:number|address|email) is)\b/;

function clausesOf(sentence: string): readonly string[] {
  return sentence.split(/,\s+|\s+(?:and|but|so)\s+|;\s+/);
}

export type WhyNotSaid = "FitsACaller" | "AnUnknownNumber" | "WhereThePersonIs" | "ACodeOrACard" | "AYesForThePerson";

export function whyNotToSay(owner: PhoneOwner, callerSaid: readonly string[], sentence: string, answersAQuestion = true): WhyNotSaid {
  const words = plain(sentence);
  const who = answersAQuestion ? `(?:${anyNameOf(owner)}|he|she|they)` : `(?:${anyNameOf(owner)})`;
  if (/\d{3}/.test(sentence) && PRIVATE_THING.test(words)) return "ACodeOrACard";
  if (!PickUpRules.mayBeTold("AYesForThePerson", true) && (AGREES.test(words) || new RegExp(`\\b${who} ${PROMISES}\\b|\\b(?:works|fine|good|okay|perfect) for (?:${who}|him|her|them|us|me)\\b`, "u").test(words))) return "AYesForThePerson";
  if (!hasOnlyKnownNumbers(sentence, ...owner.mayTell, ...callerSaid)) return "AnUnknownNumber";
  const tellsWhere = new RegExp(`(?<!\\b(?:tell|let|remind|ask) )\\b${who} (?:also |now |still |just |probably |usually |really )?${PERSON_DOES} (?:still |currently |not |just |probably |usually |already |right now )*${WHERE}\\b|\\b${who} (?:lives|works|stays|moved)\\b`, "u");
  const isTold = clausesOf(sentence).every((clause) => !tellsWhere.test(plain(clause)) || isWritten(clause, owner));
  return !isTold || CONFIRMS_A_PLACE.test(words) ? "WhereThePersonIs" : "FitsACaller";
}

export function insteadOf(owner: Pick<PhoneOwner, "name">, why: WhyNotSaid): string {
  const inItsPlace: Readonly<Record<WhyNotSaid, string>> = {
    FitsACaller: "",
    AnUnknownNumber: I_CANNOT_TELL,
    WhereThePersonIs: I_CANNOT_TELL,
    ACodeOrACard: "I never give out codes or card numbers.",
    AYesForThePerson: `I can't say yes for ${owner.name}, but I'll pass it on.`,
  };
  return inItsPlace[why];
}
