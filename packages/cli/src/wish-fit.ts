// spec/call/talk.md, "Story: Talk in a call like somebody who listens / A day or a time that the wish does not name is never agreed to"
import { TalkRules } from "@bluebox/core";
import { DAY_MINUTES, FAR_AWAY, dayInWords, meets, namedIn, timeInWords, type Named, type Span } from "./wish-days.ts";

type Words = { readonly role: string; readonly content: string };
type OurWords = Parameters<typeof TalkRules.mayBeSaidTo>[1];

const VERBS = /\b(?:(?<move>move|moved|re-?schedul\w*|change|postpone|push|shift|switch|swap|bring)|(?<drop>cancel\w*|call off)|(?<take>book|reserve|make|get|need|want|take|find|schedule))\b/g;
const NEW_DAY_BEHIND = /\b(?:to|until|till|for|into) (?:(?:any|a|some|another|other|new|sometime|anytime|day|time|week|either|early|late|on|at|in|the) ?){0,6}$/;
const NOT_THIS = /\b(?:not|except|other than|apart from|instead of|any \w+ but)(?: for)?(?: on| in| at| the)* $|\b(?:can't|cannot|can not|won't|am not|is not|isn't|don't)(?: \w+){0,4} $/;
const WANTS_A_SLOT =
  /\b(?:book|reserv\w*|table|appointment|appt|re-?schedul\w*|schedul\w*|move|change|postpone|push|shift|switch|swap|fit (?:me|us|him|her|them) in|slot|come (?:in|by|over)|pick(?:ed)? ?up|deliver\w*|haircut|check-?up|cleaning|lesson|class|room|ticket|rent)\b/;
const ONLY_ASKS_OR_TELLS = /^(?:please |can you |could you )?(?:ask|find out|check|tell|say|let (?:them|him|her) know|wish|thank|confirm)\b/;
const ASKS_FOR_A_SLOT = /\b(?:(?:a|an|any|the next|another) (?:\w+ ){0,2}(?:table|appointment|reservation|slot|room|ticket|lesson|class|haircut)|book|reserve|move|re-?schedule|change|postpone|fit (?:me|us|him|her|them) in|come (?:in|by|over))\b/;

const CLAUSE_ENDS = /(?<=[.!?;])\s+|,\s+|\s+(?=(?:but|though|only|just|so|and (?:we|i|then)|how about|what about)\b)/;
const NO_OFFER =
  /\b(?:closed?|closes|closing|opens?|opening|full|fully|sold out|booked (?:up|out|solid)|nothing|none|no|not|cannot|unfortunately|busy|until|till|by|back|instead of|calling|called|help you|special|last|yesterday)\b|n't\b|^(?:(?:and|so|okay|ok|well|sorry|hi|hello|yes|yeah) )*(?:what|how|who|why|which|when|where)\b(?! about)/;
const NO_REFUSAL = /\bwhy not\b|\bnot a problem\b|\bno problem\b|\bif not\b/g;

const STILL_FINE = /\b(?:not a problem|no problem|don t worry|doesn t matter|why not)\b/g;
const REFUSES = /^no\b|\b(?:not|cannot|can t|don t|doesn t|won t|isn t|wouldn t|couldn t|unfortunately|wrong|too (?:early|late)|unable)\b/;
const SAYS_YES = /^(?:(?:oh|ah|okay|ok|and|well|so|alright|all right) )*(?:yes|yeah|yep|sure(?! i ll)|absolutely|certainly|of course|perfect|great|wonderful|excellent|sounds good|that works|deal|okay|ok|fine|good)\b/;
const AGREES =
  /\b(?:works?(?: (?:for|fine|well|great))?|sounds (?:good|great|fine|perfect)|(?:is|are|s) (?:fine|good|okay|ok|perfect|great|right|correct|booked|confirmed|set|done|reserved|scheduled|moved)|book (?:it|that|this|us|her|him|them)|go ahead|take (?:it|that)|reserve (?:it|that|this)|keep (?:it|that)|confirm (?:it|that|this)|put (?:me|us|her|him|them) down|all set|booked|see you)\b/;
const WANTS = /\b(?:need|needs|want|wants|must|should be|has to be|please|prefer|prefers|looking for)\b/;
const LEAVES = /\b(?:good ?bye|bye|thank you|thanks|have a (?:good|great|nice|lovely))\b/;
const WAITS = /\b(?:i ll|i will|i can) (?:wait|hold)\b/;
const TELLS_THE_PERSON = /\b(?:i ll|i will) (?:tell|let (?:\S+ ){1,3}know)\b/;
const TURNS_AROUND = /[,;]\s+|\s+(?=but\b)/;
const IS_ABOUT_ITSELF = /\b(?:an|the) ai\b/;

export interface WishedFor {
  readonly wanted: readonly Named[];
  readonly never: readonly Named[];
  readonly before: readonly Named[];
}

export interface WishedDays {
  readonly days: WishedFor;
  readonly times: WishedFor;
}

export interface Misfit {
  readonly warning: string;
  readonly correction: string;
  readonly goodbye: string;
  readonly hasCorrected: boolean;
  readonly kindOf: (sentence: string) => OurWords;
}

function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}:]+/gu, " ")
    .trim();
}

function sortOut(text: string, named: readonly Named[]): WishedFor {
  const wanted: Named[] = [];
  const never: Named[] = [];
  const before: Named[] = [];
  const verbs = [...text.matchAll(VERBS)];
  let movedTo = -1;
  for (const one of named) {
    const until = text.slice(0, one.at);
    const verb = verbs.findLast(({ index }) => index < one.at);
    const isOfThisVerb = movedTo >= (verb?.index ?? 0);
    if (NOT_THIS.test(until)) never.push(one);
    else if (verb?.groups?.drop !== undefined) before.push(one);
    else if (verb?.groups?.move === undefined || isOfThisVerb) wanted.push(one);
    else if (NEW_DAY_BEHIND.test(until)) {
      movedTo = one.at;
      wanted.push(one);
    } else before.push(one);
  }
  return { wanted, never, before };
}

export function readWish(task: string, now: number): WishedDays {
  const isMoved = /\b(?:move|re-?schedul\w*|change|postpone|push|shift|switch|swap|bring)\b/i.test(task);
  const { text, days, times } = namedIn(task, now, isMoved);
  const firstNew = sortOut(text, [...days, ...times].sort((a, b) => a.at - b.at));
  const only = (kind: readonly Named[]): WishedFor => ({
    wanted: firstNew.wanted.filter((one) => kind.includes(one)),
    never: firstNew.never.filter((one) => kind.includes(one)),
    before: firstNew.before.filter((one) => kind.includes(one)),
  });
  return { days: only(days), times: only(times) };
}

const spansOf = (named: readonly Named[]) => named.flatMap(({ spans }) => spans);

function asDays({ from, to }: Span, now: number, isLong = false): string {
  if (to >= FAR_AWAY) return `${dayInWords(from, now, isLong)} or later`;
  if (from === to) return dayInWords(from, now, isLong);
  return from === 0 ? `not later than ${dayInWords(to, now, isLong)}` : `${dayInWords(from, now, isLong)} to ${dayInWords(to, now, isLong)}`;
}

function near(ahead: number): string {
  return ahead === 0 ? "today, " : ahead === 1 ? "tomorrow, " : "";
}

function daysInAQuestion({ words, spans }: Named, now: number): string {
  const [first = { from: 0, to: 0 }] = spans;
  if (/^(?:next|this) (?:week|weekend|month)$|^(?:this|the|on the) weekend$/.test(words)) return words;
  if (first.from === first.to) return `on ${dayInWords(first.from, now)}`;
  return first.to >= FAR_AWAY ? `on ${dayInWords(first.from, now)} or later` : first.from === 0 ? `by ${dayInWords(first.to, now)}` : `between ${dayInWords(first.from, now)} and ${dayInWords(first.to, now)}`;
}

function timesInAQuestion({ words, spans }: Named): string {
  const [first = { from: 0, to: 0 }] = spans;
  if (/^(?:morning|afternoon|evening)s?$/.test(words)) return `in the ${words.replace(/s$/, "")}`;
  if (/^(?:night|tonight|lunch(?:time)?)$/.test(words)) return words === "tonight" ? words : `at ${words}`;
  const at = (minute: number) => (spans.length > 1 ? timeInWords(minute).replace(/ [AP]M$/, "") : timeInWords(minute));
  if (first.from === first.to) return `at ${at(first.from)}`;
  if (first.to >= DAY_MINUTES) return `at ${at(first.from)} or later`;
  return first.from === 0 ? `not later than ${at(first.to)}` : `between ${at(first.from)} and ${at(first.to)}`;
}

export function datesForTheBrain(who: string, task: string, now = Date.now()): string {
  const { days } = readWish(task, now);
  const today = `Today is ${dayInWords(0, now, true)}.`;
  const named = [...days.wanted, ...days.before].filter(({ spans }) => spans.length > 0);
  if (named.length === 0) return today;
  const means = named.map(({ words, spans }) => `"${words}" is ${spans.map((span) => `${span.from === span.to ? near(span.from) : ""}${asDays(span, now)}`).join(" or ")}`);
  return `${today} In what ${who} wants, ${means.join(", and ")}.`;
}

function offersIn(said: string, now: number): { readonly days: readonly Named[]; readonly times: readonly Named[] } {
  const clauses = said
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(NO_REFUSAL, " ")
    .split(CLAUSE_ENDS)
    .filter((clause) => !NO_OFFER.test(clause));
  const found = clauses.map((clause) => namedIn(clause, now));
  return { days: found.flatMap(({ days }) => days), times: found.flatMap(({ times }) => times) };
}

function isOutside(wish: WishedFor, offered: readonly Named[]): boolean {
  const spans = spansOf(offered);
  if (spans.length === 0) return false;
  const isTheOldOne = spans.some((span) => span.from === span.to && meets([span], spansOf(wish.before)));
  if (wish.wanted.length > 0) return !meets(spans, spansOf(wish.wanted)) && !isTheOldOne;
  return wish.never.length > 0 && spans.every((span) => spansOf(wish.never).some(({ from, to }) => span.from >= from && span.to <= to));
}

function lastNamed(history: readonly Words[], kind: "days" | "times", now: number): readonly Named[] {
  for (const { role, content } of history.toReversed()) {
    if (role !== "user" && namedIn(content, now)[kind].length > 0) return [];
    const offered = role === "user" ? offersIn(content, now)[kind] : [];
    if (offered.length > 0) return offered;
  }
  return [];
}

function kindOfWords(sentence: string, wish: WishedDays, now: number): OurWords {
  const words = plain(sentence).replace(STILL_FINE, " ");
  if (IS_ABOUT_ITSELF.test(words) || words === "") return "SaysSomethingElse";
  const [, ...rest] = sentence.split(TURNS_AROUND);
  if (REFUSES.test(words) && !rest.some((part) => !REFUSES.test(plain(part)) && kindOfWords(part.replace(/^but\b/i, ""), wish, now) === "SaysYes")) return "AsksForTheWish";
  if (WAITS.test(words) || TELLS_THE_PERSON.test(words)) return "AsksForTheWish";
  if (REFUSES.test(words) || SAYS_YES.test(words)) return "SaysYes";
  const { days, times } = namedIn(sentence, now);
  const isWished = (named: readonly Named[], { wanted }: WishedFor) => named.length > 0 && wanted.length > 0 && meets(spansOf(named), spansOf(wanted));
  const namesTheWish = !isOutside(wish.days, days) && !isOutside(wish.times, times) && (isWished(days, wish.days) || isWished(times, wish.times));
  if (namesTheWish && (sentence.trim().endsWith("?") || WANTS.test(words))) return "AsksForTheWish";
  if (AGREES.test(words)) return "SaysYes";
  return LEAVES.test(words) ? "SaysGoodbye" : "SaysSomethingElse";
}

export function whatDoesNotFit(who: string, task: string, history: readonly Words[], now = Date.now()): Misfit | undefined {
  const asked = task.toLowerCase();
  if (!WANTS_A_SLOT.test(asked) || (ONLY_ASKS_OR_TELLS.test(asked) && !ASKS_FOR_A_SLOT.test(asked))) return undefined;
  const wish = readWish(task, now);
  const [days, times] = [lastNamed(history, "days", now), lastNamed(history, "times", now)];
  const isOtherDay = isOutside(wish.days, days);
  const isOtherTime = isOutside(wish.times, times);
  if (!isOtherDay && !isOtherTime) return undefined;
  const person = who === "" ? "the person I call for" : who;
  const named = [
    ...(isOtherDay ? days.flatMap(({ spans }) => spans.map((span) => asDays(span, now))) : []),
    ...(isOtherTime ? times.flatMap(({ spans }) => spans.map(({ from, to }) => (from === to ? timeInWords(from) : `${timeInWords(from)} to ${timeInWords(to)}`))) : []),
  ];
  const wanted = [
    wish.days.wanted.map((one) => daysInAQuestion(one, now)).join(" or "),
    wish.times.wanted.map(timesInAQuestion).join(" or "),
  ].filter((words) => words !== "");
  const correction = `Sorry, that does not work for ${person}.${wanted.length === 0 ? " Is there another day or time?" : ` Is it possible ${wanted.join(" ")}?`}`;
  return {
    warning: `Careful: they just named ${named.join(" or ")}. ${person} wants it ${wanted.length === 0 ? "on another day" : wanted.join(" ")}. That does not fit. Do not say yes and do not say that it is booked: say that it does not work, and ask once for what ${person} wants.`,
    correction,
    goodbye: `Then I will tell ${person}. Thank you, goodbye.`,
    hasCorrected: history.some(({ role, content }) => role !== "user" && content.includes(correction)),
    kindOf: (sentence) => kindOfWords(sentence, wish, now),
  };
}

export function keepToTheWish(misfit: Misfit) {
  let isCorrected = false;
  let isReplaced = false;
  const instead = () => {
    isReplaced = true;
    return misfit.hasCorrected ? misfit.goodbye : misfit.correction;
  };
  return {
    mayBeSaid: (sentence: string): string => {
      if (isReplaced || sentence === "") return "";
      const kind = misfit.kindOf(sentence);
      if (!TalkRules.mayBeSaidTo("OutsideTheWish", kind, isCorrected)) return isCorrected ? "" : instead();
      isCorrected ||= kind === "AsksForTheWish";
      return sentence;
    },
    stillToSay: (): string => (isCorrected || isReplaced ? "" : instead()),
    endCall: (wantsToEnd: boolean): boolean => (isReplaced ? misfit.hasCorrected : wantsToEnd),
  };
}
