import { EVERYDAY } from "./everyday.ts";
import { isOneSlipAway, isTwoSlipsAway, shortFormsNear, type Word } from "./words.ts";

const MOST_WORDS = 12;
const LONGEST_PHRASE = 3;
const SHORTEST_WITH_AN_END = 5;
const HERE =
  /\b(?:near|neer|nearest to|around|close to|closest to|next to|by|from)\s?(?:me+|here|us(?!\s+bank)|my\s+(?:house|home|place|work|office|location|area|hotel|job|apartment|school|town|city|neighborhood))\b|\bnear\s?by\b|\baround here\b|\bin\s+(?:my|the|this)\s+(?:area|town|city|neighborhood)\b|\bin town\b|\bclose by\b|^(?:my )?local\b(?=\s+\S)/gi;
const FILLERS: ReadonlySet<string> = new Set(
  `a an some any my me i im ive id we us our you your u can could would will please pls plz thanks thank find get give show tell call calling dial ring need needs want wanna gotta would like looking lookin look search
searching for to up is are there theres what whats which wheres where who whos that this with on at in by near around close next from it its good best great nice decent cheap cheapest cheaper affordable nearest closest
open opened downtown emergency now today tonight tomorrow right still late hours 24 hr hrs hour 247 place places spot spots somewhere someplace someone somebody anyone anybody something help has have had does do sell sells table reservation reservations appointment hey hi hello ok okay so really just number numbers contact info asap
or outside inside`.split(/\s+/),
);
const IN_EVERY_TRADE: ReadonlySet<string> = new Set(
  "repair repairs repaired fix fixing service services servicing cleaning cleaner clean shop store stores center company companies guy man person specialist expert pro pros professional home house small big old new used custom mobile local city and install installation installer maintenance supply supplies sales rental rent lessons lesson class classes removal replacement work parts american".split(" "),
);
const NUMBER_OF = /\b(?:tele|cell)?phone (?:number|no|num|nr)\b|\bphone (?=(?:number )?(?:for|of)\b)|\b(?:number|digits) (?=(?:for|of|to)\b)/gi;
const DESK_OF = /(?<=\S )(?:box office|front desk|main (?:number|line)|reception)\b/gi;
const FOR_SOME = /\bfor (?:\d{1,2}|one|two|three|four|five|six|seven|eight|ten|twelve|me|us)(?: (?:people|persons|adults|guests))?(?= |$)/gi;
const ORDINALS: Readonly<Record<string, string>> = {
  "1st": "first", "2nd": "second", "3rd": "third", "4th": "fourth", "5th": "fifth", "6th": "sixth", "7th": "seventh", "8th": "eighth", "9th": "ninth", "10th": "tenth",
  st: "street", ave: "avenue", blvd: "boulevard", rd: "road", hwy: "highway", pkwy: "parkway", sq: "square", center: "centre", theater: "theatre",
};
const STREETS: ReadonlySet<string> = new Set("st ave blvd rd hwy pkwy dr drive ln lane ct court way pl pike".split(" "));

export interface Wanted {
  readonly keys: readonly string[];
  readonly ways: readonly (readonly string[])[];
}

/** @throws {never} */
export function isNearHere(said: string): boolean {
  return said.search(HERE) >= 0;
}

/** @throws {never} */
export function withoutHere(said: string): string {
  return said.replace(NUMBER_OF, " ").replace(DESK_OF, " ").replace(FOR_SOME, " ").replace(HERE, " ").replace(/\s+/g, " ").replace(/^[\s,.?!]+|[\s,.?!]+$/g, "");
}

/** @throws {never} */
export function isFiller({ key }: Word): boolean {
  return key === "" || FILLERS.has(key);
}

/** @throws {never} */
function keysWanted(words: readonly Word[]): readonly string[] {
  const all = words.map(({ key }) => key).filter((key) => key !== "");
  const keys = words.filter((word) => !isFiller(word)).map(({ key }) => key);
  const long = keys.filter((key) => key.length > 1);
  return (long.length > 0 ? long : keys.length > 0 ? keys : all).slice(0, MOST_WORDS);
}

/** @throws {never} */
function everyday(phrase: string): readonly string[] | undefined {
  return EVERYDAY.get(phrase) ?? EVERYDAY.get(phrase.replace(/s$/, "")) ?? EVERYDAY.get(`${phrase}s`);
}

/** @throws {never} */
export function wantedIn(words: readonly Word[]): Wanted {
  const keys = keysWanted(words);
  const ways: (readonly string[])[] = [];
  for (let at = 0; at < keys.length; ) {
    const lengths = Array.from({ length: Math.min(LONGEST_PHRASE, keys.length - at) }, (_, less) => Math.min(LONGEST_PHRASE, keys.length - at) - less);
    const length = lengths.find((some) => everyday(keys.slice(at, at + some).join(" ")) !== undefined) ?? 1;
    const typed = keys.slice(at, at + length);
    ways.push([typed.map((key) => `"${key}"`).join(" AND "), ...(everyday(typed.join(" ")) ?? []).map((kind) => `"${kind}"`)]);
    at += length;
  }
  return { keys, ways };
}

// spec/cloud/find.md, "Story: Find a business's number / A place is understood however it is written, and the person's own state comes first"
/** @throws {never} */
export function holdsARealWord({ ways }: Wanted, about: string): boolean {
  const stems = (text: string) => ` ${text.split(" ").map((word) => (word.length < SHORTEST_WITH_AN_END ? word : word.replace(/(?:ings?|ies|e?s|ed|ers?|y)$/, ""))).join(" ")} `;
  const all = stems(about);
  const holds = (phrase: string) => all.includes(stems(phrase.replaceAll('"', "")));
  const real = ways.filter(([typed = ""]) => !IN_EVERY_TRADE.has(typed.replaceAll('"', "")));
  return real.length === 0 || real.some((way) => way.some((one) => one.split(" AND ").every(holds)));
}

/** @throws {never} */
export function everydayNear(key: string): readonly string[] {
  const names = [...EVERYDAY.keys()].filter((word) => !word.includes(" "));
  const near = names.filter((word) => isOneSlipAway(key, word));
  return [...shortFormsNear(key), ...(near.length > 0 ? near : names.filter((word) => isTwoSlipsAway(key, word)))];
}

/** @throws {never} */
export function withoutStreet(words: readonly Word[]): readonly Word[] {
  const at = words.findIndex(({ key }, place) => place > 0 && STREETS.has(key));
  if (at < 0) return words;
  const start = at > 1 && /^\d+$/.test(words[at - 2]?.key ?? "") ? at - 2 : at - 1;
  return [...words.slice(0, start), ...words.slice(at + 1)];
}

/** @throws {never} */
export function isEveryday(key: string): boolean {
  return everyday(key) !== undefined;
}

/** @throws {never} */
export function inStreets(key: string): readonly string[] {
  return Object.hasOwn(ORDINALS, key) ? [key, ORDINALS[key] ?? key] : [key];
}

/** @throws {never} */
export function allOf(ways: readonly (readonly string[])[]): string {
  return ways.map((way) => `(${[...new Set(way)].map((one) => (one.includes(" AND ") ? `(${one})` : one)).join(" OR ")})`).join(" AND ");
}
