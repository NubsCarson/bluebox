// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
import { PickUpRules } from "@bluebox/core";

type Word = Parameters<typeof PickUpRules.mayStandInAThing>[0];

const COUNTED = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const DIGITS: Readonly<Record<string, string>> = { ...Object.fromEntries(COUNTED.slice(0, 10).map((word, at) => [word, String(at)])), oh: "0", o: "0" };
const JOINS: ReadonlySet<string> = new Set("a an the of for on in at from to with without and or about before after until by next this that these those your".split(" "));
const MAKES_A_SENTENCE: ReadonlySet<string> = new Set(
  "i you he she it we they who whom is are am was were be been being will would can could shall should may might must do does did has have had not never i'm you're he's she's it's we're they're i'll you'll he'll she'll it'll we'll they'll i've you've we've they've i'd you'd he'd she'd we'd they'd don't doesn't didn't can't cannot couldn't won't wouldn't shouldn't isn't aren't wasn't weren't haven't hasn't let's ask tell hurry pick bring come comes came go goes went get gets got give gives gave put take takes took want wants wanted need needs needed know knows let lets say says said owe owes owed call calls called ring text texts write wants like likes died die dies left leaves if when where what why how because while him them me us fits fit starts started ends ended begins began stops stopped works worked runs ran moves moved opens opened closes closed costs stands stood stays stayed sits sat lies lay lives lived loves loved hates hated owns owned keeps kept holds held makes made sends sent brings brought looks looked seems seemed sounds sounded feels felt means meant hears heard sees saw seen finds found loses lost wins won breaks broke falls fell fallen smells smelled turns turned changes changed arrives arrived lands landed happens happened helps helped hopes thinks thought believes uses used sleeps slept eats ate drinks drank waits waited hi hello hey but as which counts count hereby otherwise against very oh um uh well repeat noted thank something anything somebody anybody someone anyone nobody everybody everyone everything nothing else here there please number".split(" "),
);
const SAYS_A_YES_OR_A_NO = /^(?:yes|yeah|yep|yup|sure|okay|ok|no|nope|fine|right|correct|true|deal|deals|agree\w*|accept\w*|approv\w*|confirm\w*|authori[sz]\w*|consent\w*|promis\w*|guarante\w*|permi\w*|allow\w*|grant\w*|definitely|certainly|absolutely|surely|sign|signed|signing|sold|sell|bought|buy|buys|paid|pay|pays|booked|ordered|settled|renewed|reserved|hired|done|final\w*|valid|binding|official\w*|sorry|guilty|fault)$/;
const A_TITLE = /^(?:Mr|Mrs|Ms|Miss|Dr|Doctor|Aunt|Uncle|Grandma|Grandpa)\b/i;
const IS_A_TIME = /^(?:mon|tues|wednes|thurs|fri|satur|sun)day$|^(?:today|tonight|tomorrow|yesterday|morning|noon|afternoon|evening|night|midnight|week|weekend|month|year|hours?|minutes?|days?|half|quarter|past|am|pm|o'clock|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|\w+teenth|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|twentieth|thirtieth)$/;
const IS_PRIVATE = /\b(?:pass ?(?:word|code|phrase)s?|pins?|codes?|(?:credit|debit|bank|gift) cards?|visa|mastercard|(?<!(?:library|business|birthday|post|playing|memory|greeting|thank you) )cards?|account numbers?|accounts?|routing|iban|cvv|social security|ssn|seed phrases?|private keys?|date of birth|maiden|passport|licen[sc]e)\b/;
const AN_ADDRESS = /\b\d+[a-z]? (?:[\p{L}'.]+ ){1,3}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|way|court|ct|place|pl|square|sq)\b|@|\bdot \p{L}{2,}/iu;
const BEGINS_A_THING = /^(?:the|a|an|your|his|her|their|this|that|these|those|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i;
const POINTS_AT_ONE: ReadonlySet<string> = new Set("the a an your his her their this that these those".split(" "));
const MAY_STAND_BEFORE_IT: ReadonlySet<string> = new Set("of for on in at from to with without and or about before after until by".split(" "));
const BEGINS_SMALL = /^(?:The|A|An|Your|His|Her|Their|This|That|These|Those|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\b/;
const MAY_END_IN_ING: ReadonlySet<string> = new Set(
  "meeting morning evening building wedding painting parking cleaning training fitting booking clothing thing string ring king spring ceiling hearing plumbing pudding heating fishing housing lighting flooring bowling swimming running hiking dancing reading writing tuning washing rehearsing earring wing sibling duckling sting sling opening reading gathering briefing lightning stocking filling tiling roofing catering boxing knitting skating skiing sailing shooting shopping gardening filming viewing listing mailing".split(" "),
);
const SAYS_NOTHING_ALONE = /^(?:over|under|around|inside|outside|close|closer|back|white|black|blue|red|green|yellow|brown|gr[ae]y|now|then|gone|off|out|up|down|old|new|same|other|tired|thanks?|first|last|again|too|also|so|very|only|today|end|one|ones|thing|things|way|lot|bit)$/;

export function plain(words: string): string {
  return words
    .toLowerCase()
    .replaceAll("\u2019", "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .replace(/(^|\s)'+|'+(?=\s|$)/g, "$1")
    .trim();
}

function wordsIn(text: string): readonly string[] {
  return plain(text).split(" ").filter((word) => word !== "");
}

function stem(word: string): string {
  const bare = word.replace(/'s$/, "");
  const at = COUNTED.indexOf(bare);
  if (at >= 0) return String(at);
  if (/^\d+(?:st|nd|rd|th)$/.test(bare)) return bare.replace(/\D+/, "");
  return bare.length > 4 ? bare.replace(/(?:ies|ied|y)$/, "i").replace(/(?:ing|ed|es|s|e)$/, "") : bare.replace(/s$/, "");
}

function stemsOf(...texts: readonly string[]): ReadonlySet<string> {
  return new Set(texts.flatMap(wordsIn).map(stem));
}

function mostDigitsInARow(text: string): number {
  return Math.max(0, ...text.replace(/[^\p{L}\p{N}]+/gu, " ").toLowerCase().split(" ").map((word) => DIGITS[word] ?? (/^\d+$/.test(word) ? word : " ")).join("").split(" ").map((run) => run.length));
}

function whatWordItIs(word: string, said: ReadonlySet<string>): Word {
  const isAVerb = MAKES_A_SENTENCE.has(word) || (word.endsWith("ing") && !MAY_END_IN_ING.has(word));
  if (SAYS_A_YES_OR_A_NO.test(word)) return "SaysAYesOrANo";
  if (isAVerb) return "MakesASentence";
  if (said.has(stem(word))) return "TheCallerSaidIt";
  return JOINS.has(word) ? "JoinsTwoOthers" : "NobodySaidIt";
}

function onlyTheThing(words: readonly string[]): readonly string[] {
  const begun = words.filter((word, at) => at === 0 || !/^(?:ready|now|then|again|too|also|so|already|just|still)$/.test(plain(word)));
  const isSomebody = (word: string, next: string | undefined) => /^(?:her|his|their|your)$/.test(plain(word)) && (next === undefined || JOINS.has(plain(next)));
  const end = begun.findIndex((word, at) => at > 0 && (isSomebody(word, begun[at + 1]) || wordsIn(word).some((part) => ["MakesASentence", "SaysAYesOrANo"].includes(whatWordItIs(part, new Set())))));
  const kept = [...(end < 0 ? begun : begun.slice(0, end))];
  while (kept.length > 1 && (plain(kept.at(-1) ?? "") === "gone" || JOINS.has(plain(kept.at(-1) ?? "")))) kept.pop();
  return kept;
}

export function thingFrom(pointedAt: string, theirs: readonly string[], name: string): string {
  const last = theirs.at(-1) ?? "";
  const owner = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const given = pointedAt
    .replace(/["“”()[\]{}<>*_`]/g, "")
    .replace(/[\s.,;:!?-]+$/, "")
    .replace(/^about /i, "")
    .replace(new RegExp(`\\b${owner}['\u2019]s\\b`, "gi"), "the")
    .replace(/\b(?:my|our)\b/gi, "your");
  if (given === "" || /[;:!?]|(?<!\b(?:St|Mr|Mrs|Ms|Dr))[.](?=\s\p{Lu})/u.test(given)) return "";
  const isAName = new RegExp(`[\\p{L}\\p{N},;:-] ${/^\p{Lu}[\p{L}'\u2019-]*/u.exec(given)?.[0] ?? "\0"}(?![\\p{L}])`, "u").test(theirs.join(". "));
  const thing = onlyTheThing((BEGINS_A_THING.test(given) || isAName ? given : `the ${given}`).split(/\s+/)).join(" ").replace(/,$/, "");
  const words = wordsIn(thing);
  const said = stemsOf(...theirs);
  const saysSomething = words.some((word) => !JOINS.has(word) && !SAYS_NOTHING_ALONE.test(word) && !/^\d/.test(word) && !COUNTED.includes(word) && !IS_A_TIME.test(word) && DIGITS[word] === undefined);
  const isOfNow = words.some((word) => !JOINS.has(word) && stemsOf(last).has(stem(word)));
  const mayAllStandThere = words.every((word) => PickUpRules.mayStandInAThing(whatWordItIs(word, said)));
  const isAPiece = JOINS.has(words[1] ?? "") || (/'s$/.test(words.at(-1) ?? "") && words.at(-2) !== "st");
  const isAnOrder = isAPiece || words.some((word, at) => at > 0 && POINTS_AT_ONE.has(word) && !MAY_STAND_BEFORE_IT.has(words[at - 1] ?? ""));
  const isPrivate = isAnOrder || IS_PRIVATE.test(plain(given)) || AN_ADDRESS.test(thing) || AN_ADDRESS.test(last.replace(/\b\d+[a-z]? /gi, "")) || wordsIn(name).some((part) => part.length > 2 && !A_TITLE.test(part) && new RegExp(`\\b${part}\\b`, "i").test(thing));
  if (!isOfNow || !saysSomething || isPrivate || !PickUpRules.thingFits(words.length, mostDigitsInARow(thing), mayAllStandThere)) return "";
  const begun = BEGINS_SMALL.test(thing) ? `${thing.charAt(0).toLowerCase()}${thing.slice(1)}` : thing;
  const noun = /^your (\p{L}+)/u.exec(begun)?.[1];
  const isOfThePerson = noun !== undefined && new RegExp(`\\byour (?:\\p{L}+ )?${noun}`, "iu").test(last) && !new RegExp(`\\b(?:my|our) (?:\\p{L}+ )?${noun}`, "iu").test(last);
  return isOfThePerson ? begun.replace(/^your/, "the") : begun;
}

const NO_NAME: ReadonlySet<string> = new Set("gardener plumber painter cleaner driver taxi sweep neighbor neighbour doctor nurse teacher dentist postman mailman delivery courier office bank school shop store library gym hotel restaurant garage clinic company service security police detective officer manager assistant electrician carpenter locksmith landlord notary lawyer agent pharmacy salon studio choir team church monday tuesday wednesday thursday friday saturday sunday january february march june july august september october november december today tomorrow tonight order contract boat house this that the and for from with unknown nobody somebody caller bluebox".split(" "));

export function nameFrom(given: string, theirs: readonly string[], name: string): { readonly isKnown: boolean; readonly greet: string } {
  const text = given.replace(/["“”.]/g, "").replace(/\s+/g, " ").trim();
  const words = wordsIn(text).filter((word) => word !== "from" && word !== "the" && !wordsIn(name).includes(word));
  const said = stemsOf(...theirs);
  const isKnown = words.length > 0 && words.length <= 8 && !/^(?:unknown|none|no)\b/i.test(text) && words.filter((word) => !JOINS.has(word)).every((word) => said.has(stem(word)));
  const parts = text.split(" ");
  const [first = "", ...rest] = parts;
  const called = A_TITLE.test(first) ? [first, rest.at(-1) ?? ""] : [first];
  const mayBeGreeted =
    isKnown &&
    parts.length <= 3 &&
    called.every((part) => /^\p{Lu}[\p{L}'\u2019-]{1,19}$/u.test(part)) &&
    called.flatMap(wordsIn).every((word) => !SAYS_A_YES_OR_A_NO.test(word) && !NO_NAME.has(word) && !MAKES_A_SENTENCE.has(word) && !JOINS.has(word) && !wordsIn(name).includes(word));
  const isNew = wordsIn(called.at(-1) ?? "").some((word) => wordsIn(theirs.at(-1) ?? "").includes(word) && !theirs.slice(0, -1).some((turn) => wordsIn(turn).includes(word)));
  const isShort = /^(?:Mr|Mrs|Ms|Dr)$/.test(first);
  return { isKnown, greet: mayBeGreeted && isNew ? called.join(isShort ? ". " : " ") : "" };
}

const OF_TIME =
  /^(?:(?:before|after|by|until|from|between|around|at|on|in|this|next|the|and|to|not|tonight|today|tomorrow|now|soon|later|noon|midnight|morning|afternoon|evening|night|week|weekend|hour|hours|minutes|half|past|quarter|o'clock|am|pm|a|an|\d{1,2}(?: \d\d)?(?:am|pm)?|(?:mon|tues|wednes|thurs|fri|satur|sun)day|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)(?: |$))+$/;
const MOST_WORDS_OF_A_TIME = 6;

export function timeFrom(given: string, last: string): string {
  const time = given.toLowerCase().replace(/\b([ap])\.m\.?/g, "$1m").replace(/[^\p{L}\p{N}':]+/gu, " ").trim();
  const words = wordsIn(time);
  const said = stemsOf(last);
  const isTheirs = words.length > 0 && words.length <= MOST_WORDS_OF_A_TIME && OF_TIME.test(words.join(" ")) && words.every((word) => JOINS.has(word) || said.has(stem(word)));
  if (!isTheirs) return "";
  const begun = time.replace(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/g, (day) => `${day.charAt(0).toUpperCase()}${day.slice(1)}`);
  return begun.startsWith("not ") ? `, but ${begun}` : ` ${begun}`;
}

const IS_NOT_THEIR_OWN = /\b(?:his|her|their|the(?: right| same| correct)) (?:\w+ ){0,2}(?:number|phone|cell)\b|\b\w+'s (?:number|phone|cell)\b|\bfor (?:him|her|them)\b|\b(?:still|correct)\b|\bright\?/;
const NOT_A_PHONE_NUMBER = /\b(?:order|tracking|confirmation|confirm|reference|ref|invoice|ticket|case|claim|booking|reservation|policy|member|membership|serial|receipt|parcel|package|shipment|delivery|flight|gate|room|apt|apartment|suite|unit|zip|postal|purchase|work|job|badge|license|licence|permit|check|cheque|batch|lot|account|id)(?: no| num| id)?$/;
const FILLS = /^(?:and|uh|um|er|then|dash|area|code|is|it's|that's|my|number|the|so|okay|yeah|yes)$/;
const TAKES_IT_BACK = /\b(?:no|sorry|wait|mean|actually|end)\b/;
const LAST_GROUP = 4;

interface Run {
  readonly digits: string;
  readonly turn: number;
  readonly wordsBefore: string;
}

function runsOfDigits(words: readonly string[], turn: number): readonly Run[] {
  const runs: Run[] = [];
  let between = "";
  let times = 1;
  for (const word of words) {
    const said = /^\d+$/.test(word) ? word : DIGITS[word];
    const isManyTimes = word === "double" || word === "triple";
    if (said !== undefined) {
      const digits = said.length === 1 ? said.repeat(times) : said;
      const before = runs.at(-1);
      if (before !== undefined && between === "") runs.splice(-1, 1, { ...before, digits: `${before.digits}${digits}` });
      else runs.push({ digits, turn, wordsBefore: between });
      between = "";
    } else if (!FILLS.test(word) && !isManyTimes) between = `${between} ${word}`.trim();
    times = word === "double" ? 2 : word === "triple" ? 3 : 1;
  }
  return runs;
}

function inGroups(digits: string): string {
  const short = digits.length === 11 ? digits.slice(1) : digits;
  return short.length === 7 ? `${short.slice(0, 3)}-${short.slice(3)}` : `${short.slice(0, 3)}-${short.slice(3, 6)}-${short.slice(6)}`;
}

export type TheirNumber = { readonly kind: "ANumber"; readonly number: string; readonly isNew: boolean } | { readonly kind: "HalfANumber" | "NoNumber" };

const TURNS_OF_ONE_NUMBER = 5;
const LEAST_DIGITS_OF_A_HALF = 3;

export function theirNumber(theirs: readonly string[]): TheirNumber {
  const turns = theirs.slice(-TURNS_OF_ONE_NUMBER).map((turn) => wordsIn(turn.replace(/(?<=\d)[:'](?=\d)/g, " ")));
  const isOnlyDigits = turns.map((words) => words.length > 0 && words.every((word) => DIGITS[word] !== undefined || /^(?:\d+|double|triple)$/.test(word) || FILLS.test(word)));
  let runs: readonly Run[] = [];
  for (const [turn, words] of turns.entries()) {
    if (IS_NOT_THEIR_OWN.test(`${words.join(" ")}${theirs.slice(-TURNS_OF_ONE_NUMBER)[turn]?.trim().endsWith("?") === true ? "?" : ""}`)) {
      runs = [];
      continue;
    }
    const [next, ...others] = runsOfDigits(words, turn);
    const before = runs.at(-1);
    const goesOn = next !== undefined && before?.turn === turn - 1 && isOnlyDigits[turn] === true && isOnlyDigits[turn - 1] === true;
    if (next !== undefined) runs = goesOn ? [...runs.slice(0, -1), { ...before, digits: `${before.digits}${next.digits}`, turn }, ...others] : [...runs, next, ...others];
  }
  const isPrivate = turns.some((words) => IS_PRIVATE.test(words.join(" ").replace(/\barea code\b/g, "")));
  const at = runs.findLastIndex(
    ({ digits, wordsBefore }) =>
      !NOT_A_PHONE_NUMBER.test(wordsBefore) &&
      PickUpRules.isSaidBackAsTheirNumber(digits.length, true, isPrivate) &&
      (digits.length !== 11 || digits.startsWith("1")),
  );
  const found = runs[at];
  const after = runs[at + 1];
  const last = turns.length - 1;
  if (found === undefined) return { kind: !isPrivate && isOnlyDigits[last] === true && runs.some(({ digits, turn, wordsBefore }) => turn === last && !NOT_A_PHONE_NUMBER.test(wordsBefore) && digits.length >= LEAST_DIGITS_OF_A_HALF) ? "HalfANumber" : "NoNumber" };
  const isCorrected = after?.digits.length === LAST_GROUP && TAKES_IT_BACK.test(after.wordsBefore);
  return { kind: "ANumber", number: inGroups(isCorrected ? `${found.digits.slice(0, -LAST_GROUP)}${after.digits}` : found.digits), isNew: found.turn === last || (isCorrected && after.turn === last) };
}

const IS_ABOUT_ME = /\b(?:I|I'm|I'll|I've|I'd|me|my|mine|we|our|us|we're|we'll)\b/i;
const IS_A_SENTENCE = /\b(?:is|are|was|will|can|may|should|starts?|opens?|closes?|has|have|comes?|works?|runs?|makes?|calls?|does|doesn't|isn't|says?)\b/i;

export function noteForACaller(name: string, note: string): string {
  const text = note.trim().replaceAll("\u2019", "'");
  const whole = /[.!?]$/.test(text) ? text : `${text}.`;
  const begun = whole.replace(/^I(?:'m| am)\b/i, `${name} is`).replace(/^I(?:'ll| will)\b/i, `${name} will`);
  if (IS_ABOUT_ME.test(begun) || !IS_A_SENTENCE.test(begun)) return `${name} says: ${whole}`;
  return `${begun.charAt(0).toUpperCase()}${begun.slice(1)}`;
}
