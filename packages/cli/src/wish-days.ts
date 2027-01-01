// spec/call/talk.md, "Story: Talk in a call like somebody who listens / A day or a time that the wish does not name is never agreed to"
export interface Span {
  readonly from: number;
  readonly to: number;
}

export interface Named {
  readonly at: number;
  readonly end: number;
  readonly words: string;
  readonly spans: readonly Span[];
}

export interface NamedIn {
  readonly text: string;
  readonly days: readonly Named[];
  readonly times: readonly Named[];
}

export const DAY_MINUTES = 1_440;
export const FAR_AWAY = 400;
const DAY_MS = 86_400_000;
const WEEK = 7;
const NOON = 720;
const EARLY = 480;
const PART_IS_CLOSE = 14;
const HOUR = 60;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;
const ONES = ["zero", "", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"] as const;
const TENS = ["", "", "twenty", "thirty", "forty", "fifty"] as const;
const ORDINALS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"] as const;

const DAY = `(?:${WEEKDAYS.join("|")}|mon|tues?|wed|thu(?:rs?)?|fri)`;
const MONTH = `(?:${MONTHS.join("|")}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)`;
const NO_DATE_BEHIND = "(?!\\d|:|,?\\d{3}| ?(?:am|pm|o'clock|people|persons|guests|dollars|minutes|hours|of us)\\b)";
const NOT_A_DATE = "(?! (?:floor|street|avenue|time|person|one|available|table|step|year|grade|class|thing|place|call))";

const DAYS = new RegExp(
  [
    `(?<monthFirst>(?:${DAY}\\.?,? )?(?:the )?${MONTH}\\.? (?:the )?\\d{1,2}(?:st|nd|rd|th)?${NO_DATE_BEHIND}(?:,? \\d{4}\\b)?)`,
    `(?<dayFirst>(?:${DAY}\\.?,? )?(?:the )?\\d{1,2}(?:st|nd|rd|th)? (?:of )?${MONTH}\\b)`,
    `(?<slashed>(?<![\\d/$])\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?(?![\\d/]))`,
    `(?<numbered>(?:${DAY},? (?:the )?|\\bthe )\\d{1,2}(?:st|nd|rd|th)\\b${NOT_A_DATE})`,
    "(?<newYear>\\bnew year'?s day\\b)",
    "(?<oldYear>\\bnew year'?s eve\\b)",
    "(?<christmasEve>\\bchristmas eve\\b)",
    "(?<christmas>\\bchristmas(?: day)?\\b)",
    "(?<afterTomorrow>\\bthe day after tomorrow\\b|\\bday after tomorrow\\b)",
    "(?<tomorrow>\\btomorrow\\b)",
    "(?<today>\\b(?:today|tonight|this (?:morning|afternoon|evening))\\b)",
    `(?<inNextWeek>\\b${DAY} (?:of )?next week\\b|\\bnext week,? (?:on )?${DAY}\\b)`,
    `(?<weekAfter>\\ba week from ${DAY}\\b)`,
    `(?<weekday>\\b(?:(?:this coming|this|coming|next|last|every|each) )?${DAY}\\b\\.?)`,
    "(?<secondWeek>\\b(?:the )?week after next\\b)",
    "(?<nextWeek>\\bnext week\\b(?! ?end))",
    "(?<thisWeek>\\bthis week\\b(?! ?end))",
    "(?<nextWeekend>\\bnext week ?end\\b)",
    "(?<weekend>\\b(?:(?:this|the|on the|over the) )?(?:coming )?week ?end\\b)",
    "(?<nextMonth>\\bnext month\\b)",
    "(?<thisMonth>\\bthis month\\b)",
    `(?<wholeMonth>\\b(?:in|during) ${MONTH}\\b)`,
    "(?<coming>\\b(?:within|in|over) the next (?<count>\\d{1,2}|few|couple of) (?<unit>days|weeks)\\b)",
  ].join("|"),
  "g",
);

const PART = "(?:morning|afternoon|evening|night|tonight)";
const NOT_COUNTED = "(?! ?(?:dollars|euros|bucks|cents|percent|people|persons|guests|minutes|hours|days|weeks|a person|per|each)\\b)";
const HOUR_BEHIND = `(?=\\s*(?:$|[,.;!?)]|-|(?:in the|on|or|and|to|until|till|for|is|are|was|works?|would|will|then|tonight|tomorrow|today|if|that|okay|ok|right|instead|please|with|under|sharp|every|${DAY}|${PART})\\b))`;
const TIMES = new RegExp(
  [
    `(?<clock>(?<![$\\d.:/])(?:[01]?\\d|2[0-4])[:.][0-5]\\d(?![\\d%])${NOT_COUNTED}(?: ?(?:am|pm)\\b)?)`,
    "(?<half>\\bhalf past \\d{1,2}\\b(?: ?(?:am|pm)\\b)?)",
    `(?<some>(?<!\\b(?:from|between) )\\b(?:(?:quarter|10|20|25)(?: minutes)? (?:past|after|to|before|of)|5(?: minutes)? (?:past|after)) \\d{1,2}\\b(?!:)${NOT_COUNTED}(?: ?(?:am|pm)\\b)?)`,
    "(?<whole>(?<![$\\d.:/])\\d{1,2} ?(?:am|pm)\\b)",
    "(?<oclock>(?<![$\\d.:/])\\d{1,2} ?o'clock\\b(?: ?(?:am|pm)\\b)?)",
    "(?<hundred>(?<![$\\d])(?:1\\d|2[0-4]) hundred\\b(?: hours\\b)?)",
    `(?<pair>(?<![$\\d.:/-]|\\d )(?:1?\\d|2[0-4]) (?:0\\d|[1-5]\\d)\\b(?! ?\\d)${NOT_COUNTED}(?: ?(?:am|pm)\\b)?)`,
    `(?<joined>(?<=\\bat )(?:1?\\d|2[0-4])[0-5]\\d\\b${NOT_COUNTED})`,
    `(?<bare>(?<=\\b(?:at|by|to|around|about|till|until|before|after|from|between|past|only|say|do|make it|offer) )\\d{1,2}${HOUR_BEHIND})`,
    `(?<either>(?<![$\\d.:/])\\d{1,2}(?= or \\d{1,2}${HOUR_BEHIND}))`,
    `(?<next>(?<=(?:\\d|am|pm|o'clock) (?:and|or) )\\d{1,2}${HOUR_BEHIND})`,
    "(?<noon>\\b(?:noon|midday)\\b)",
    "(?<midnight>\\bmidnight\\b)",
  ].join("|"),
  "g",
);
const PARTS = new RegExp(`(?<!\\b(?:good|nice|great|lovely|wonderful) )\\b(?:${PART}s?|lunch(?:time)?)\\b`, "g");
const PART_SPANS: Readonly<Record<string, Span>> = {
  morning: { from: 300, to: 719 },
  lunch: { from: 660, to: 899 },
  afternoon: { from: 720, to: 1_079 },
  evening: { from: 1_020, to: 1_439 },
  night: { from: 1_080, to: 1_439 },
  tonight: { from: 1_020, to: 1_439 },
};

const MAYBE = "(?:(?:any ?time|any day|sometime|the|on|at|about|around) )*";
const STARTS_THEN = new RegExp(`\\b(?:not before|no earlier than|as of|starting(?: from)?) ${MAYBE}$`);
const ONLY_LATER = new RegExp(`\\b(?:after|past) ${MAYBE}$`);
const ONLY_EARLIER = new RegExp(`\\b(?:before|by|until|till|(?:no|not) later than|not after) ${MAYBE}$`);
const AROUND = /\b(?:around|about|round) $/;
const FROM = /\bfrom (?:the )?$/;
const AND_ON = /^ on(?:wards?)?(?=$|[,.;!?])/;
const JOINS_ONLY_DAYS = /^,? ?(?:through|thru|-|–) ?$/;
const JOINS_WITH_TO = /^,? ?(?:to|until|till) ?$/;
const JOINS_WITH_AND = /^ and (?:the |on )?$/;
const OPENS_WITH_BETWEEN = /\bbetween (?:the |on )?$/;

function numbersInDigits(text: string): string {
  const units = ["one", ...ONES.slice(2, 10)].join("|");
  const unit = (word: string) => (word === "one" ? 1 : ONES.indexOf(word as (typeof ONES)[number]));
  const day = new RegExp(`(?<=\\b(?:${DAY}|${MONTH}),? (?:the )?|\\bon the )(?:(twenty|thirty)[ -])?(${ORDINALS.slice(1).join("|")}|thirtieth)\\b|\\b(?:(twenty|thirty)[ -](${ORDINALS.slice(1, 10).join("|")})|(${ORDINALS.slice(1).join("|")})(?= of ${MONTH}\\b)|(?<=\\bthe )(${ORDINALS.slice(4).join("|")}|thirtieth))\\b`, "g");
  const ending = (count: number) => `${String(count)}${count % 100 > 10 && count % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][count % 10] ?? "th")}`;
  return text
    .replace(day, (_all: string, ten?: string, one?: string, ten2?: string, one2?: string, one3?: string, one4?: string) => {
      const word = one ?? one2 ?? one3 ?? one4 ?? "";
      const before = TENS.indexOf((ten ?? ten2 ?? "") as (typeof TENS)[number]);
      return ending((before > 0 ? before * 10 : 0) + (word === "thirtieth" ? 30 : ORDINALS.indexOf(word as (typeof ORDINALS)[number])));
    })
    .replace(new RegExp(`\\b(${TENS.slice(2).join("|")})[ -](${units})\\b`, "g"), (_, ten: string, one: string) => String(TENS.indexOf(ten as (typeof TENS)[number]) * 10 + unit(one)))
    .replace(new RegExp(`\\boh[ -](${units}|\\d)\\b`, "g"), (_, one: string) => `0${/\d/.test(one) ? one : String(unit(one))}`)
    .replace(new RegExp(`\\b(?:${[...ONES.slice(2), ...TENS.slice(2), "zero"].join("|")})\\b`, "g"), (word) => {
      const one = ONES.indexOf(word as (typeof ONES)[number]);
      return String(one >= 0 ? one : TENS.indexOf(word as (typeof TENS)[number]) * 10);
    })
    .replace(/(?<=\b(?:at|by|around|about|till|until|before|after|from|between|past|of|to|or|and) )one\b|\bone(?= (?:am|pm|o'clock|[0-5]\d)\b)/g, "1");
}

export function asRead(text: string): string {
  const calm = text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u202f\u00a0\s]+/g, " ")
    .replace(/\b([ap])\. ?m\b\.?/g, "$1m")
    .replace(/(\d)([ap]m)\b/g, "$1 $2")
    .replace(/\bo ?'?clock\b/g, "o'clock")
    .trim();
  return numbersInDigits(calm)
    .replace(/\b20 ?2\d\b(?! ?(?:people|guests|dollars))(?<=(?:st|nd|rd|th|\d),? 20 ?2\d)/g, "")
    .replace(/(?:\d[ -]?){7,}/g, " ");
}

function monthOf(word: string): number {
  return MONTHS.findIndex((month) => month.startsWith(word.slice(0, 3)));
}

function calendar(now: number) {
  const date = new Date(now);
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
  const weekday = date.getDay();
  const dayOf = (month: number, day: number): number => {
    const inYear = (year: number) => Date.UTC(year, month, day) / DAY_MS - today;
    const thisYear = inYear(date.getFullYear());
    return thisYear >= 0 ? thisYear : inYear(date.getFullYear() + 1);
  };
  const nextNumbered = (day: number): number => {
    for (let ahead = 0; ahead < 62; ahead += 1) if (new Date((today + ahead) * DAY_MS).getUTCDate() === day) return ahead;
    return 0;
  };
  const monthEnd = (ahead: number) => Date.UTC(date.getFullYear(), date.getMonth() + ahead + 1, 0) / DAY_MS - today;
  const nextMonday = (1 - weekday + WEEK) % WEEK || WEEK;
  return { weekday, dayOf, nextNumbered, monthEnd, nextMonday };
}

function weekdayIn(words: string): number {
  const found = new RegExp(`\\b${DAY}\\b`).exec(words)?.[0] ?? "";
  return WEEKDAYS.findIndex((day) => day.startsWith(found.slice(0, 3)));
}

type Groups = Readonly<Record<string, string | undefined>>;

function daysOf(groups: Groups, now: number): readonly Span[] {
  const { weekday, dayOf, nextNumbered, monthEnd, nextMonday } = calendar(now);
  const on = (...days: readonly number[]) => days.map((day) => ({ from: day, to: day }));
  const date = groups.monthFirst ?? groups.dayFirst;
  const month = new RegExp(`\\b${MONTH}\\b`);
  if (date !== undefined) return on(dayOf(monthOf(month.exec(date)?.[0] ?? ""), Number(/\d{1,2}(?!\d)/.exec(date)?.[0] ?? 1)));
  if (groups.slashed !== undefined) {
    const [first = 1, second = 1] = groups.slashed.split("/").map(Number);
    return on(dayOf(first - 1, second));
  }
  if (groups.numbered !== undefined) return on(nextNumbered(Number(/\d{1,2}/.exec(groups.numbered)?.[0] ?? 1)));
  if (groups.newYear !== undefined) return on(dayOf(0, 1));
  if (groups.oldYear !== undefined) return on(dayOf(11, 31));
  if (groups.christmasEve !== undefined) return on(dayOf(11, 24));
  if (groups.christmas !== undefined) return on(dayOf(11, 25));
  if (groups.afterTomorrow !== undefined) return on(2);
  if (groups.tomorrow !== undefined) return on(1);
  if (groups.today !== undefined) return on(0);
  const inNextWeek = (words: string) => nextMonday + ((weekdayIn(words) + WEEK - 1) % WEEK);
  if (groups.inNextWeek !== undefined) return on(inNextWeek(groups.inNextWeek));
  if (groups.weekAfter !== undefined) return on(((weekdayIn(groups.weekAfter) - weekday + WEEK) % WEEK || WEEK) + WEEK);
  if (groups.weekday !== undefined) {
    if (/^(?:last|every|each) /.test(groups.weekday)) return [];
    const ahead = (weekdayIn(groups.weekday) - weekday + WEEK) % WEEK;
    if (groups.weekday.startsWith("next ")) return on(ahead === 0 ? WEEK : ahead, inNextWeek(groups.weekday));
    if (ahead > 0) return on(ahead);
    return groups.weekday.startsWith("this ") ? on(0) : on(0, WEEK);
  }
  const saturday = (6 - weekday + WEEK) % WEEK;
  if (groups.secondWeek !== undefined) return [{ from: nextMonday + WEEK, to: nextMonday + 2 * WEEK - 1 }];
  if (groups.nextWeek !== undefined) return [{ from: nextMonday, to: nextMonday + WEEK - 1 }];
  if (groups.thisWeek !== undefined) return [{ from: 0, to: nextMonday - 1 }];
  if (groups.nextWeekend !== undefined) return [{ from: saturday, to: saturday + 1 }, { from: saturday + WEEK, to: saturday + WEEK + 1 }];
  if (groups.weekend !== undefined) return [weekday === 0 ? { from: 0, to: 0 } : { from: saturday, to: saturday + 1 }];
  if (groups.nextMonth !== undefined) return [{ from: monthEnd(0) + 1, to: monthEnd(1) }];
  if (groups.thisMonth !== undefined) return [{ from: 0, to: monthEnd(0) }];
  if (groups.wholeMonth !== undefined) {
    const from = dayOf(monthOf(month.exec(groups.wholeMonth)?.[0] ?? ""), 1);
    return [{ from: from > 330 ? 0 : from, to: from > 330 ? from - 335 : from + 30 }];
  }
  if (groups.coming !== undefined) {
    const count = groups.count === "few" ? 4 : groups.count === "couple of" ? 2 : Number(groups.count);
    return [{ from: 0, to: count * (groups.unit === "weeks" ? WEEK : 1) }];
  }
  return [];
}

function minutesOf(groups: Groups): readonly number[] {
  const [kind = "", words = ""] = Object.entries(groups).find(([, found]) => found !== undefined) ?? [];
  if (kind === "noon") return [NOON];
  if (kind === "midnight") return [0, DAY_MINUTES];
  const numbers = (words.match(/\d+/g) ?? []).map(Number);
  let [hour = 0, minute = 0] = numbers;
  if (kind === "joined") [hour, minute] = [Math.floor(hour / 100), hour % 100];
  if (kind === "hundred" || kind === "whole" || kind === "oclock" || kind === "bare" || kind === "either" || kind === "next") minute = 0;
  if (kind === "half") minute = 30;
  if (kind === "some") {
    const past = words.startsWith("quarter") ? 15 : hour;
    hour = numbers.at(-1) ?? 0;
    minute = / (?:past|after) /.test(words) ? past : -past;
  }
  if (hour > 24 || Math.abs(minute) > 59) return [];
  const isMorning = words.endsWith("am");
  const isLater = words.endsWith("pm");
  const at = (hours: number) => (hours * HOUR + minute + DAY_MINUTES) % DAY_MINUTES;
  if (hour > 12 || hour === 0) return [at(hour % 24)];
  const early = hour % 12;
  return isMorning ? [at(early)] : isLater ? [at(early + 12)] : [at(early), at(early + 12)];
}

interface Found {
  readonly at: number;
  readonly end: number;
  readonly spans: readonly Span[];
}

interface Kind {
  readonly last: number;
  readonly around: number;
  readonly first: (spans: readonly Span[]) => number;
  readonly after: (spans: readonly Span[]) => number;
}

const earliest = (spans: readonly Span[]) => Math.min(...spans.map(({ from }) => from));
const latest = (spans: readonly Span[]) => Math.max(...spans.map(({ to }) => to));
const inTheDay = (spans: readonly Span[]) => spans.map(({ from }) => from).find((from) => from >= EARLY) ?? earliest(spans);

const OF_DAYS: Kind = { last: FAR_AWAY, around: 1, first: earliest, after: (spans) => latest(spans) + 1 };
const OF_TIMES: Kind = { last: DAY_MINUTES, around: 45, first: inTheDay, after: inTheDay };

function spansWith(kind: Kind, spans: readonly Span[], before: string, behind: string, isMoved: boolean): { readonly at: number; readonly spans: readonly Span[] } {
  const at = (found: RegExpExecArray | null) => found?.index ?? before.length;
  const onwards = STARTS_THEN.exec(before) ?? (isMoved && !AND_ON.test(behind) ? null : FROM.exec(before));
  if (onwards !== null) return { at: at(onwards), spans: [{ from: kind.first(spans), to: kind.last }] };
  const later = ONLY_LATER.exec(before);
  if (later !== null) return { at: at(later), spans: [{ from: kind.after(spans), to: kind.last }] };
  const earlier = ONLY_EARLIER.exec(before);
  if (earlier !== null) return { at: at(earlier), spans: [{ from: 0, to: latest(spans) }] };
  return { at: before.length, spans: AROUND.test(before) ? spans.map(({ from, to }) => ({ from: from - kind.around, to: to + kind.around })) : spans };
}

function putTogether(text: string, found: readonly Found[], kind: Kind, isMoved: boolean): readonly Named[] {
  const all: Named[] = [];
  for (let at = 0; at < found.length; at += 1) {
    const [one, other] = found.slice(at, at + 2);
    if (one === undefined) continue;
    const before = text.slice(0, one.at);
    const between = other === undefined ? "" : text.slice(one.end, other.at);
    const isRange = JOINS_ONLY_DAYS.test(between) || (!isMoved && JOINS_WITH_TO.test(between)) || (OPENS_WITH_BETWEEN.test(before) && JOINS_WITH_AND.test(between));
    if (other !== undefined && isRange) {
      const spans = one.spans.flatMap(({ from }): readonly Span[] => {
        const ends = other.spans.map(({ to }) => to).filter((to) => to >= from);
        return ends.length === 0 ? [] : [{ from, to: Math.min(...ends) }];
      });
      all.push({ at: one.at, end: other.end, words: text.slice(one.at, other.end), spans: spans.length === 0 ? [...one.spans, ...other.spans] : spans });
      at += 1;
      continue;
    }
    const wide = spansWith(kind, one.spans, before, text.slice(one.end), isMoved);
    all.push({ at: wide.at, end: one.end, words: text.slice(wide.at, one.end), spans: wide.spans });
  }
  return all;
}

function timesIn(text: string, isMoved: boolean): readonly Named[] {
  const parts = [...text.matchAll(PARTS)].map((part) => ({ at: part.index, end: part.index + part[0].length, words: part[0], span: PART_SPANS[part[0].replace(/s$|time$/, "")] ?? { from: 0, to: DAY_MINUTES } }));
  const used = new Set<number>();
  const partBeside = (at: number, end: number) => {
    const part = parts.find((one) => one.at >= end && one.at - end <= PART_IS_CLOSE) ?? parts.findLast((one) => at >= one.end && at - one.end <= PART_IS_CLOSE);
    return part?.span;
  };
  const exact = [...text.matchAll(TIMES)].flatMap((found): readonly Found[] => {
    const end = found.index + found[0].length;
    const minutes = minutesOf(found.groups ?? {});
    const part = partBeside(found.index, end);
    const inPart = part === undefined ? [] : minutes.filter((minute) => minute >= part.from - HOUR && minute <= part.to);
    if (inPart.length > 0) for (const [at, one] of parts.entries()) if (one.span === part) used.add(at);
    return minutes.length === 0 ? [] : [{ at: found.index, end, spans: (inPart.length > 0 ? inPart : minutes).map((minute) => ({ from: minute, to: minute })) }];
  });
  const wholeParts = parts.filter((_, at) => !used.has(at)).map(({ at, end, words, span }) => ({ at, end, words, spans: [span] }));
  return [...putTogether(text, exact, OF_TIMES, isMoved), ...wholeParts].sort((a, b) => a.at - b.at);
}

export function namedIn(said: string, now: number, isMoved = false): NamedIn {
  const text = asRead(said);
  const found = [...text.matchAll(DAYS)].flatMap((day): readonly Found[] => {
    const spans = daysOf(day.groups ?? {}, now);
    return spans.length === 0 ? [] : [{ at: day.index, end: day.index + day[0].length, spans }];
  });
  return { text, days: putTogether(text, found, OF_DAYS, isMoved), times: timesIn(text, isMoved) };
}

export function meets(some: readonly Span[], others: readonly Span[]): boolean {
  return some.some((one) => others.some((other) => one.from <= other.to && other.from <= one.to));
}

export function dayInWords(ahead: number, now: number, isLong = false): string {
  const date = new Date(now);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + ahead);
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", ...(isLong ? { year: "numeric" } : {}) }).format(day);
}

export function timeInWords(minute: number): string {
  if (minute === NOON) return "noon";
  if (minute % DAY_MINUTES === 0) return "midnight";
  const hour = Math.floor(minute / HOUR) % 24;
  return `${String(hour % 12 || 12)}${minute % HOUR === 0 ? "" : `:${String(minute % HOUR).padStart(2, "0")}`} ${hour < 12 ? "AM" : "PM"}`;
}
