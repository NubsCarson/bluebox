// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { PickUpRules } from "@bluebox/core";
import { numbersIn } from "../first-words.ts";
import { theTruthFor, whatTheyAskAbout } from "../the-truth.ts";

export interface PhoneOwner {
  readonly name: string;
  readonly mayTell: readonly string[];
}

const PRIVATE_THING =
  /\b(?:pass ?(?:word|code|phrase)s?|pins?\b(?! (?:board|point))|(?<!\b(?:dress|discount|promo|coupon|area|zip|postal|country) )codes?|(?:credit|debit|bank|gift) cards?|card numbers?|account numbers?|routing numbers?|iban|cvv|social security|ssn|(?:bank|checking|savings) accounts?|seed phrases?|private keys?|date of birth|birth ?day|passport|driver s licen[sc]e)\b/;
const WANTS_IT = /\b(?:read|give|tell|need|want|confirm|verify|provide|what s|what is|send|enter|share|repeat|buy|get|look|have)\b/;
const LONG_CARD_NUMBER = /(?:\d[ -]?){13,19}/;

const URGENT =
  /\b(?:urgent\w*|emergency|as soon as (?:possible|he can|she can|they can|you can)|right away|immediately|hospital|accident|ambulance|police|passed away|died|dying|surgery|missing|flood(?:ed|ing)?|fire|locked out|stranded|broke down|important that (?:he|she|they|you))\b/;

const HAS_IT_ALREADY = /\b(?:order|delivery|package|parcel|repair|application|prescription|reservation|appointment|invoice|pick ?up) (?:number|is ready|is here|has arrived|is done|is finished|for (?:him|her|them))\b|\b(?:his|her|your|their|the) (?:\w+ )?(?:order|delivery|package|parcel|repair|application|prescription|reservation|appointment|invoice)\b|\bon file\b/;

const PAUSE = /[^\p{L}\p{N}]+/gu;
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"] as const;
const DIGITS_ALOUD: Readonly<Record<string, string>> = { oh: "0", o: "0", zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const LEAST_DIGITS_IN_A_ROW = 3;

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

export function asksForThePerson(owner: Pick<PhoneOwner, "name">, heard: string, wasTold: boolean): boolean {
  const name = `(?:mr |mrs |ms |dr )?(?:${anyNameOf(owner)})\\b(?! s\\b)`;
  const words = plain(heard);
  const asks = new RegExp(`\\b(?:is this|is that|is it|are you|am i (?:talking|speaking) (?:to|with)|have i reached|did i reach) (?:really |still |the )?${name}`, "u");
  const wonders = new RegExp(`\\bthis is ${name}$`, "u");
  const greets = new RegExp(`^(?:(?:${HELLO}|oh|um|uh|yes|yeah) )*${name}$|^(?:${HELLO} )+(?:there )?${name}`, "u");
  return asks.test(words) || (heard.trim().endsWith("?") && wonders.test(words)) || (!wasTold && greets.test(words));
}

function inThisRole(name: string, truth: string): string {
  return truth.replace(/\b(?:(?:Yes|No), )?I'm an AI( made by Bluebox)?\./g, `I'm an AI$1, answering the phone for ${name}${name.endsWith(".") ? "" : "."}`);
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
  const numbers = sentence.replace(/\b(\d{1,2}):00\b/g, "$1").match(/\d+/g) ?? [];
  const aloud = [...numbersIn(sentence.replace(/\d+/g, " "))];
  return [...numbers, ...aloud].every((digits) => known.has(String(Number(digits))) || (digits.length >= LEAST_DIGITS_IN_A_ROW && inARow.includes(digits)));
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
const SETTLES_IT =
  /\b(?:i'll|we'll|i will|we will|i'm going to|we're going to|i'm|we're|let me|let's|i|we|so|then) (?:just |simply |now |then |only )*(?:put|book|renew|charge|sign|order|ship|schedule|cancel|bill|extend|deliver|reserve|install|deduct|withdraw|add|write|mark|booking|renewing|charging|changing|ordering|putting|cancel(?:l)?ing) (?:him|her|them|it|that|this|the|his|you|a|an|one|two|down)\b|\b(?:if|unless) (?:i|we|you|nobody|he|she) (?:hear nothing|(?:don't|do not) (?:hear|say|contradict|object)|say nothing|says? (?:no|nothing|otherwise))|\bno answer (?:counts|means|is)\b|\b(?:so|then) (?:it's|that's|that is|it is|we're|we are) (?:a )?(?:settled|agreed|yes|deal|done|fixed|changed|booked|on)\b|\b(?:so|then) you (?:do|don't|do not|agree|accept|admit|mind)\b|\b(?:i|we)(?:'ll| will)? take (?:it|that) (?:that|as|then)\b|\byour agreement\b|\bit's (?:agreed|settled|a deal)\b|\bwe (?:settled|agreed|have a deal|had a deal)\b|^(?!.*\b(?:call|write|text|try|ask|ring|tell)\b).*\b(?:i'll|we'll|i'm|we're) .*\bthen[.!]*$/;
const WANTS_A_NOD = /(?:^|[\s,])(?:right|okay|ok|yes|yeah|agreed|alright|all right|deal|correct|no problem|no|isn't it|doesn't (?:he|she)|don't you|do you|will (?:he|she)|won't (?:he|she))\?\s*$/;
const WANTS_IT_PASSED_ON = /\b(?:tell|remind|ask|let) (?:him|her|them|\w+)\b|\bpass (?:it|that|this) on\b/;

export function announcesSomething(heard: string): boolean {
  const words = heard.toLowerCase().replaceAll("\u2019", "'");
  return SETTLES_IT.test(words) || (WANTS_A_NOD.test(words) && !WANTS_IT_PASSED_ON.test(words));
}

const THAT_IS_ALL =
  /\b(?:good ?bye|bye(?:[ -]bye)?|ciao|see you|see ya|talk to you|good night|have a (?:nice|good|great|lovely|wonderful)|take care|that(?:'s| is| was) (?:all|it|everything)|nothing else|no message|never mind|nevermind|wrong number|cheers)\b|^(?:no|nope|nah)[,. ]*(?:thanks?|thank you|that's|nothing|i'm|we're)?\b|^(?:okay|ok|all right|alright|great|good|perfect|fine|thanks?|thank you|many thanks)(?:[,.! ]+(?:thanks?|thank you|then|so much|very much|again|anyway))*[.! ]*$/;

export function saysThatIsAll(heard: string): boolean {
  return THAT_IS_ALL.test(heard.toLowerCase().replaceAll("\u2019", "'").trim());
}

const LEAVES = /\b(?:good ?bye|bye(?:[ -]bye)?|ciao|good night|have a (?:nice|good|great|lovely|wonderful) \w+|take care)\b/;

export function takesTheirLeave(heard: string): boolean {
  const words = heard.toLowerCase();
  return LEAVES.test(words) && !words.includes("?");
}

const IS_SURELY_SAD = /\b(?:passed away|has died|died (?:last|this|on|yesterday|in)|funeral|in the hospital|at the hospital|had a stroke|bad accident)\b/;
const MAY_BE_SAD = /\b(?:died|dead|death|hospital|stroke|accident|cancer|sick|ill|fever|surgery|operation|lost (?:my|our|his|her|the)|broke (?:my|his|her) (?:leg|arm|hip|back|wrist|foot)|fell|divorce|crying|put to sleep)\b/;
// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
const OFFERS_A_MESSAGE =
  /\b(?:shall|should|can|could|may) i (?:please |just |maybe )*(?:leave|give|tell|spell)\b(?: \w+){0,4} (?:message|name|number|something)\b|\b(?:do you (?:want|need)|would you like) (?:\w+ ){0,2}my (?:name|number)\b|\b(?:can|could|will|would) you (?:please |just )*(?:take|write down) (?:a|my|the) (?:message|name|number)\b|\blike to leave (?:a|my) (?:message|name|number)\b/;
const ASKS_WHAT_IT_HAS = /\b(?:did|have|do) you (?:get|got|catch|write|wrote|note|have|take|change)(?: (?:that|it|all|this|everything|my|the|old|one|name|number|of|down|out|right)){1,5}$|\bdid you get (?:the |my |all )?\w+$|\bread (?:it|that|me)? ?(?:back|out) what you\b|\bread back\b/;
const ASKS_FOR_MESSAGES = /\b(?:my|his|her|their|the|any|other) messages\b/;
const BEGINS_A_NUMBER = /\b(?:here s|here is|take down|write down|this is) my number$|\bmy number is$/;

export function asksAboutTheMessage(heard: string): "IsListening" | "SaysWhatItHas" | "CannotTell" | undefined {
  const words = plain(heard);
  if (ASKS_FOR_MESSAGES.test(words)) return "CannotTell";
  if (ASKS_WHAT_IT_HAS.test(words)) return "SaysWhatItHas";
  return OFFERS_A_MESSAGE.test(words) ? "IsListening" : undefined;
}

export function beginsANumber(heard: string): boolean {
  return BEGINS_A_NUMBER.test(plain(heard));
}

const IS_HAPPY = /\b(?:baby|born|had a (?:girl|boy|son|daughter)|pregnant|married|wedding|engaged|new job|promot\w+|graduat\w+|birthday|won|passed)\b/;

export function isBadNews(heard: string, soundsSad: boolean): boolean {
  return IS_SURELY_SAD.test(plain(heard)) || (soundsSad && MAY_BE_SAD.test(plain(heard)));
}

export function isGoodNews(heard: string): boolean {
  return IS_HAPPY.test(plain(heard));
}

const KNOWS_THEIR_NUMBER = /\b(?:has|have|got|knows?|see|sees) my number\b|\b(?:same|this|my) number (?:is|until|from|works|as)\b|\bon this (?:number|one|phone)\b|\bthis number\b|\bnumber as shown\b|\b(?:call|ring|reach) me (?:here|back here)\b/;

export function knowsTheirNumber(heard: string): boolean {
  return KNOWS_THEIR_NUMBER.test(plain(heard));
}
