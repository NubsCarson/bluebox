import type { FindView, FoundPlace } from "@bluebox/core";
import type { D1Database } from "@cloudflare/workers-types";
import { answerForACompany, comesFirst, exactName, findAnswer, isRemindedOf911, isShown, isShownFromFarther, isToldToCall911, leastSure, mostMetersAway, mostShown, quiteSure, type CompanyAnswer } from "../../gen/cloud__find.ts";
import type { Env } from "../env.vibe";
import { TAKE_THEIR_OWN, companyNamedAlone, helplineAsked, isAboutAnAccount, isForAKnownCompany, isOfThisName, isTheirHelpline, namesOnly, type Helpline, type HelplineAsked } from "./companies.ts";
import { helpNeeded, maybeUrgent, says911, type Help } from "./emergency.ts";
import { offer } from "./offer.ts";
import { asksForSomethingElse, holdsTheRest, inTheList, officeAsked, placeBeside, takeItFromTheOffice, type OfficeAsked } from "./offices.ts";
import { takenOutOf } from "./sentence.ts";
import {
  METERS_A_DEGREE,
  areasCalled,
  beforeAPlace,
  isPartOfLabel,
  isSameTown,
  keysToKnow,
  labelOf,
  metersBetween,
  narrowing,
  readingsOf,
  saysAPlace,
  theOnesThatCount,
  typosToKnow,
  withDirections,
  wishAndSight,
  withTypos,
  type Area,
  type Known,
  type Point,
  type Reading,
} from "./towns.ts";
import { allOf, everydayNear, holdsARealWord, inStreets, isEveryday, isNearHere, wantedIn, withoutHere, withoutStreet, type Wanted } from "./wanted.ts";
import { farSlipsOf, isOneSlipAway, isTwoSlipsAway, keysOf, saidAs, slipsOf, tight, wordsOf, type Word } from "./words.ts";

const FROM = "Overture Maps";
const CELLS_A_DEGREE = 10;
const MOST_AREAS = 600;
const MOST_ROWS = 60;
const MOST_ROWS_TO_SIFT = 400;
const MOST_SPELLINGS = 400;
const OTHER_SPELLINGS = 3;
const FEWEST_TO_DROP_A_NAME = 3;
const SHORTEST_RIGHT = 6;
const SHORTEST_RARE = 7;
const USUAL = 200;
const SHORTEST_SPELLED = 4;
const SHORTEST_BEGINNING = 3;
const SAME_BEGINNING = 6;
const NO_NAME = '"nothingbeginslikethis"';
const FEWEST_TO_LEAVE_ONE = 3;
const FEW = 6;
const HOLDS_ALL_WORDS = 1;
const MOST_WORDS_OF_A_PART = 2;
const CLEARLY_A_SLIP = 100;
const NEVER_IN_A_NAME: ReadonlySet<string> = new Set("in near nearby around here there now today hi hey ok so really just some any are have has does do can could would will where who how at up asap quick".split(" "));
const CALL_911 = "In an emergency call 911 yourself.";
const NEIGHBORHOODS: ReadonlySet<string> = new Set("district neighborhood neighbourhood quarter side end hts hill hills village valley beach".split(" "));

export interface Asks {
  readonly words: string;
  readonly place: string;
  readonly area: string;
}

interface PlaceRow extends Point {
  readonly name: string;
  readonly kind: string;
  readonly street: string;
  readonly town: string;
  readonly state: string;
  readonly phone: string;
  readonly sure: number;
  readonly fit: number;
}

interface Spelling {
  readonly word: string;
  readonly uses: number;
  readonly isKind: number;
}

interface Ways {
  readonly leastFit?: number;
  readonly only?: string;
  readonly office?: OfficeAsked;
  readonly isForACompany?: boolean;
}

interface Seen {
  readonly area: Area;
  readonly places: readonly FoundPlace[];
  readonly first: PlaceRow | undefined;
  readonly isGuess?: boolean;
}

interface Said {
  readonly words: readonly Word[];
  readonly whole: readonly Word[];
  readonly wanted: Wanted;
}

interface Search extends Said {
  readonly match: string;
  readonly keeps?: (row: PlaceRow) => boolean;
  readonly mostNames?: number;
}

const AREA_COLUMNS = `area_keys.key AS key, areas.name AS name, areas.town AS town, areas.state AS state, states.name AS stateName, is_town AS isTown, size, lat, lon`;

const FIND_AREAS = `SELECT ${AREA_COLUMNS}
  FROM json_each(?1) AS asked JOIN area_keys ON area_keys.key = asked.value JOIN areas ON areas.id = area_keys.area JOIN states ON states.code = areas.state
  ORDER BY is_town DESC, size DESC, areas.id LIMIT ?2`;

const FIND_AREAS_WITH_A_SLIP = `SELECT ${AREA_COLUMNS}
  FROM (SELECT DISTINCT area_slips.key AS key FROM json_each(?1) AS asked JOIN area_slips ON slip = asked.value) AS near
  JOIN area_keys ON area_keys.key = near.key JOIN areas ON areas.id = area_keys.area JOIN states ON states.code = areas.state
  WHERE is_town = 1 ORDER BY size DESC, areas.id LIMIT ?2`;

const FIND_SPELLINGS = `SELECT word, uses, is_kind AS isKind FROM words
  WHERE word IN (SELECT value FROM json_each(?1)) OR word IN (SELECT word FROM word_slips WHERE slip IN (SELECT value FROM json_each(?2)))
  ORDER BY uses DESC, word LIMIT ?3`;

const FIND_THIS_NAME = `SELECT name, kind, street, town, state, phone, sure, lat, lon, CASE WHEN replace(said, ' ', '') = ?3 THEN 3 ELSE 2 END AS fit
  FROM (SELECT rowid AS found FROM place_words WHERE place_words MATCH ?1) JOIN places ON places.id = found
  WHERE state = ?2 AND sure >= ?4 ORDER BY fit DESC, length(said), places.id LIMIT ?5`;

const FIND_PLACES = `SELECT name, kind, street, town, state, phone, sure, lat, lon,
    CASE
      WHEN replace(said, ' ', '') = ?6 THEN 3
      WHEN replace(said, ' ', '') IN (?5, ?7) THEN 2
      WHEN places.id IN (SELECT rowid FROM place_words WHERE place_words MATCH ?13) THEN 1
      WHEN NOT EXISTS (SELECT 1 FROM place_words WHERE place_words MATCH ?8) AND places.id IN (SELECT rowid FROM place_words WHERE place_words MATCH ?9) THEN 1
      ELSE 0
    END AS fit
  FROM (SELECT rowid AS found FROM place_words WHERE place_words MATCH ?1) JOIN places ON places.id = found
  WHERE sure >= ?10
  ORDER BY fit DESC, sure >= ?11 DESC, (lat - ?2) * (lat - ?2) + (lon - ?3) * (lon - ?3) * ?4 * ?4
  LIMIT ?12`;

/** @throws {never} */
function steps(middle: number, reach: number): readonly number[] {
  const first = Math.floor((middle - reach) * CELLS_A_DEGREE);
  const last = Math.floor((middle + reach) * CELLS_A_DEGREE);
  return Array.from({ length: last - first + 1 }, (_, at) => first + at);
}

/** @throws {never} */
function cellsAround(point: Point): string {
  const reach = mostMetersAway / METERS_A_DEGREE;
  const columns = steps(point.lon + 180, reach / narrowing(point));
  const cells = steps(point.lat + 90, reach).flatMap((row) => columns.map((column) => `"c${String(row)}x${String(column)}"`));
  return `{cell} : (${cells.join(" OR ")})`;
}

async function areasBy(list: D1Database, query: string, keys: readonly string[]): Promise<readonly Area[]> {
  if (keys.length === 0) return [];
  return (await list.prepare(query).bind(JSON.stringify(keys), MOST_AREAS).all<Area>()).results;
}

/** @throws {never} */
function byKey(areas: readonly Area[]): Known {
  const known = new Map<string, readonly Area[]>();
  for (const area of areas) known.set(area.key, [...(known.get(area.key) ?? []), area]);
  return known;
}

/** @throws {never} */
function beginsWith(...keys: readonly string[]): string {
  const names = [...new Set(keys)].filter((key) => key !== "").map((key) => `"${key}"`);
  return `{tight} : (${names.length === 0 ? NO_NAME : names.join(" OR ")})`;
}

// spec/cloud/find.md, "Story: Find a business's number / Up to five places are shown, the exact name first, then the surest and then the nearest, and equal names are marked"
async function searchAround(list: D1Database, area: Area, { words, whole, wanted, match, keeps, mostNames = Infinity }: Search): Promise<Seen> {
  if (wanted.ways.length === 0) return { area, places: [], first: undefined };
  const cells = cellsAround(area);
  const isOnlyAKind = area.isTown === 1 && saysOnlyAKind(words);
  const isElsewhere = (row: PlaceRow) => saidAs(row.town) !== saidAs(area.town) && (row.fit < exactName || saysOnlyAKind(whole));
  const [mine, all, only] = [tight(words), tight(whole), wanted.keys.join("")];
  const { results } = await list
    .prepare(FIND_PLACES)
    .bind(
      `(${match}) AND ${cells}`,
      area.lat,
      area.lon,
      narrowing(area),
      mine,
      all,
      only,
      `{kind} : (${allOf(wanted.ways)}) AND ${cells}`,
      `(({said kind} : (${allOf(wantedIn(whole).ways)})) OR (${beginsWith(mine, all, only)})) AND ${cells}`,
      leastSure,
      quiteSure,
      keeps === undefined ? MOST_ROWS : MOST_ROWS_TO_SIFT,
      `${beginsWith(...[mine, all].filter((name) => name !== only))} AND ${cells}`,
    )
    .all<PlaceRow>();
  if (new Set(results.map(({ name }) => saidAs(name))).size > mostNames) return { area, places: [], first: undefined };
  const near = results
    .filter((row) => keeps?.(row) ?? true)
    .map((row) => ({ ...row, from: FROM, meters: metersBetween(area, row), fit: isOnlyAKind && isElsewhere(row) ? 0 : row.fit }))
    .filter(({ sure, meters }) => isShown(sure, meters))
    .sort(
      (one, other) =>
        Number(comesFirst(other.fit, other.sure, other.meters, one.fit, one.sure, one.meters)) - Number(comesFirst(one.fit, one.sure, one.meters, other.fit, other.sure, other.meters)),
    );
  return { area, places: offer(near), first: near[0] };
}

/** @throws {never} */
function saysOnlyAKind(words: readonly Word[]): boolean {
  return wantedIn(words).ways.every((way) => way.length > 1);
}

/** @throws {never} */
function plainly({ words, whole, wanted }: Said): Search {
  return { words, whole, wanted, match: `({said tight kind} : (${allOf(wanted.ways)})) OR (${beginsWith(tight(words), tight(whole))})` };
}

async function searchPlainly(list: D1Database, area: Area, rests: readonly (readonly Word[])[], whole: readonly Word[]): Promise<Seen | undefined> {
  for (const words of rests) {
    const seen = await searchAround(list, area, plainly({ words, whole, wanted: wantedIn(words) }));
    if (seen.places.length > 0) return seen;
  }
  return undefined;
}

async function spellingsOf(list: D1Database, keys: readonly string[], waysOf = slipsOf): Promise<readonly Spelling[]> {
  const slips = keys.filter((key) => key.length >= SHORTEST_SPELLED && !/^\d+$/.test(key)).flatMap(waysOf);
  return (await list.prepare(FIND_SPELLINGS).bind(JSON.stringify(keys), JSON.stringify(slips), MOST_SPELLINGS).all<Spelling>()).results;
}

async function spellingsNear(list: D1Database, keys: readonly string[]): Promise<readonly Spelling[]> {
  const near = await spellingsOf(list, keys);
  const strange = keys.filter((key) => !isEveryday(key) && everydayNear(key).length === 0 && !near.some(({ word }) => isOneSlipAway(key, word)));
  const far = strange.some((key) => farSlipsOf(key).length > 0) ? await spellingsOf(list, strange, farSlipsOf) : [];
  return [...near, ...far.filter(({ word }) => strange.some((key) => isTwoSlipsAway(key, word)))];
}

/** @throws {never} */
function withStreets(ways: readonly (readonly string[])[]): string {
  return ways
    .map((way) => {
      const inStreet = way.flatMap((one) => (one.includes(" ") ? [] : inStreets(one.replaceAll('"', "")).map((name) => `"${name}"`)));
      return inStreet.length === 0 ? `({said tight kind} : ${allOf([way])})` : `(({said tight kind} : ${allOf([way])}) OR ({street} : ${allOf([inStreet])}))`;
    })
    .join(" AND ");
}

/** @throws {never} */
function soundsLike(typed: string, name: string): boolean {
  const begins = typed.slice(0, SAME_BEGINNING);
  return saidAs(name)
    .split(" ")
    .some((word) => isOneSlipAway(typed, word) || isTwoSlipsAway(typed, word) || (begins.length === SAME_BEGINNING && word.startsWith(begins) && Math.abs(word.length - typed.length) <= 2));
}

/** @throws {never} */
function looserSearches({ words, whole }: Omit<Said, "wanted">, spellings: readonly Spelling[]): readonly Search[] {
  const { keys } = wantedIn(words);
  const usesOf = (key: string) => spellings.find(({ word }) => word === key)?.uses ?? 0;
  const mostNear = (key: string) => Math.max(0, ...spellings.flatMap(({ word, uses }) => (word !== key && isOneSlipAway(key, word) ? [uses] : [])));
  const isKnown = (key: string) => isEveryday(key) || key.length < SHORTEST_SPELLED || usesOf(key) >= USUAL || (usesOf(key) > 0 && usesOf(key) * CLEARLY_A_SLIP >= mostNear(key));
  const isNearIt = (key: string, word: string) => isOneSlipAway(key, word) || (!isKnown(key) && isTwoSlipsAway(key, word));
  const others = (key: string) =>
    key.length < SHORTEST_SPELLED ? [] : [...new Set([...everydayNear(key), ...spellings.flatMap(({ word }) => (isNearIt(key, word) ? [word] : []))])].filter((word) => word !== key).slice(0, OTHER_SPELLINGS);
  const corrected = (some: readonly Word[], corrects: (key: string) => boolean) => some.map((word) => (corrects(word.key) ? { ...word, key: others(word.key)[0] ?? word.key } : word));
  const spelled = (corrects: (key: string) => boolean): Search => {
    const right = corrected(words, corrects);
    const wanted = wantedIn(right);
    const more = new Map(keys.filter(corrects).map((key) => [`"${others(key)[0] ?? ""}"`, others(key).slice(1).map((word) => `"${word}"`)]));
    return { words: right, whole: corrected(whole, corrects), wanted, match: withStreets(wanted.ways.map((way) => [...way, ...(more.get(way[0] ?? "") ?? [])])) };
  };
  const isKindOfPlace = (key: string) => isEveryday(key) || spellings.some(({ word, isKind }) => word === key && isKind === 1);
  const said = { words, whole, wanted: wantedIn(words) };
  const namesTyped = keys.filter((key) => !isKindOfPlace(key));
  const names = namesTyped.map((key) => [`"${key}"`, ...(isKnown(key) ? [] : others(key)).map((word) => `"${word}"`)]);
  const nearNames = keys.map((key) => [`"${key}"`, ...(isEveryday(key) || key.length < SHORTEST_BEGINNING ? [] : [`"${key}s"`])]);
  const searches: Search[] = [spelled((key) => !isKnown(key)), spelled((key) => !isEveryday(key) && key.length >= SHORTEST_RARE && everydayNear(key).length > 0)];
  if (nearNames.length > 0) searches.push({ ...said, match: `{said} : (${allOf(nearNames)})` });
  const strange = keys.filter((one) => !isKnown(one));
  for (const key of strange) {
    const half = `({said} : "${key.slice(0, SHORTEST_BEGINNING)}" *)`;
    const rest = keys.length === 1 ? "" : `({said tight kind} : (${allOf(wantedIn(words.filter((word) => word.key !== key)).ways)}))`;
    const keeps = ({ name }: PlaceRow) => soundsLike(key, name);
    searches.push({ ...said, match: rest === "" ? half : `${half} AND ${rest}`, keeps });
    if (rest !== "") searches.push({ ...said, match: rest, keeps });
  }
  for (const key of keys.filter((one) => namesTyped.length > 1 && namesTyped.includes(one) && !strange.includes(one) && one.length >= SHORTEST_SPELLED)) {
    const rest = `{said tight} : (${allOf(wantedIn(words.filter((word) => word.key !== key)).ways)})`;
    searches.push({ ...said, match: rest, keeps: ({ name }) => soundsLike(key, name) });
  }
  const away = withoutStreet(words);
  if (away !== words && away.length > 0) searches.push(plainly({ words: away, whole, wanted: wantedIn(away) }));
  const firstName = words.findIndex(({ key }) => namesTyped.includes(key));
  const kindsFirst = words.slice(0, Math.max(0, firstName));
  const isKindInAPart = keysOf(kindsFirst).some(isKindOfPlace) && namesTyped.length <= MOST_WORDS_OF_A_PART && !words.slice(firstName).some(({ key }) => isKindOfPlace(key));
  if (isKindInAPart) searches.push(plainly({ words: kindsFirst, whole: kindsFirst, wanted: wantedIn(kindsFirst) }));
  if (names.length > 0 && names.length < keys.length) searches.push({ ...said, match: `{said tight} : (${allOf(names)})` });
  if (names.length >= FEWEST_TO_LEAVE_ONE) {
    const butOne = names.map((_, at) => `(${allOf(names.filter((_name, other) => other !== at))})`);
    searches.push({ ...said, match: `{said tight} : (${butOne.join(" OR ")})` });
  }
  for (const key of keys.toReversed().filter((one, at) => keys.length > 1 && (at === 0 || !isKnown(one)))) {
    const left = words.filter((word) => word.key !== key);
    if (keysOf(left).some((one) => namesTyped.includes(one))) searches.push({ ...said, match: `{said tight} : (${allOf(wantedIn(left).ways)})`, mostNames: FEW });
  }
  const kinds = words.filter(({ key }) => isKindOfPlace(key) && !NEIGHBORHOODS.has(key));
  if (kinds.length > 0 && keys.some((key) => NEIGHBORHOODS.has(key))) searches.push(plainly({ words: kinds, whole: kinds, wanted: wantedIn(kinds) }));
  const leastNeeded = keys.toReversed().sort((one, other) => Number(isKindOfPlace(one)) - Number(isKindOfPlace(other)) || Number(isEveryday(one)) - Number(isEveryday(other)));
  const mayDrop = (key: string) => keys.length > 1 && namesTyped.every((name) => name === key) && (namesTyped.length === 0 || keys.length >= FEWEST_TO_DROP_A_NAME);
  for (const key of leastNeeded.filter(mayDrop)) {
    const left = words.filter((word) => word.key !== key);
    searches.push(plainly({ words: left, whole: left, wanted: wantedIn(left) }));
  }
  const right = spelled((key) => !isKnown(key) || key.length >= SHORTEST_RIGHT);
  return [...searches, { ...right, match: `{said} : (${allOf(right.wanted.ways.map((way) => way.slice(0, 1)))})` }].map((search) => ({
    ...search,
    keeps: (row: PlaceRow) => (search.keeps?.(row) ?? true) && (holdsARealWord(search.wanted, `${saidAs(row.name)} ${saidAs(row.kind)}`) || strange.some((key) => soundsLike(key, row.name))),
  }));
}

// spec/cloud/find.md, "Story: Find a business's number / A place is understood however it is written, and the person's own state comes first"
async function searchLoosely(list: D1Database, area: Area, rests: readonly (readonly Word[])[], whole: readonly Word[]): Promise<Seen | undefined> {
  const spellings = await spellingsNear(list, keysOf(whole));
  for (const words of rests) {
    for (const search of looserSearches({ words, whole }, spellings)) {
      const seen = await searchAround(list, area, search);
      if (seen.places.length > 0) return { ...seen, isGuess: !saysOnlyAKind(words) };
    }
  }
  return undefined;
}

// spec/cloud/find.md, "Story: Find a business's number / Up to five places are shown, the exact name first, then the surest and then the nearest, and equal names are marked"
async function fartherInTheState(list: D1Database, home: Area, whole: readonly Word[], { saysATown, seen }: { readonly saysATown: boolean; readonly seen: Seen | undefined }): Promise<Seen | undefined> {
  const name = tight(whole);
  if (saysATown || name === "") return undefined;
  const { results } = await list.prepare(FIND_THIS_NAME).bind(`{tight} : ("${name}")`, home.state, name, quiteSure, mostShown + 1).all<PlaceRow>();
  const exact = results.filter(({ fit }) => fit === exactName);
  const there = exact.length > 0 ? exact : keysOf(whole).length > 1 ? results : [];
  if (!isShownFromFarther(saysATown, seen?.places.length ?? 0, seen?.isGuess === true, there.length)) return undefined;
  return { area: home, places: offer(there.map((row) => ({ ...row, from: FROM }))), first: undefined, isGuess: true };
}

export async function dateOfList(list: D1Database | undefined): Promise<string | undefined> {
  const row = await list?.prepare("SELECT release FROM list WHERE id = 1").first<{ readonly release: string }>();
  return row?.release.slice(0, 10);
}

/** @throws {never} */
function withTheRightTown(words: readonly Word[], typed: string, { name }: Area): readonly Word[] {
  for (let start = 0; start < words.length; start += 1) {
    const end = words.findIndex((_, at) => at >= start && tight(words.slice(start, at + 1)) === typed);
    if (end >= 0) return [...words.slice(0, start), ...wordsOf(name), ...words.slice(end + 1)];
  }
  return words;
}

// spec/cloud/find.md, "Story: Find a business's number / Who looks for help in an emergency is told at once to call 911, however it is written"
/** @throws {never} */
function helpIn(readings: readonly Reading[]): Help | undefined {
  for (const { rests } of readings.filter(({ isSure }) => isSure)) {
    const help = rests.map((rest) => helpNeeded(keysOf(rest).join(" "))).find((one) => one !== undefined);
    if (help !== undefined) return help;
  }
  return undefined;
}

// spec/cloud/find.md, "Story: Find a business's number / A place is understood however it is written, and the person's own state comes first"
async function readAndLook(list: D1Database, asks: Asks, isForACompany: boolean): Promise<FindView | Help> {
  const taken = takenOutOf(asks.words);
  if (taken === undefined) return lookAround(list, asks, { isForACompany });
  const isFound = (view: FindView | Help) => typeof view === "string" || view.answer !== "NothingFound";
  const itself = await lookAround(list, asks, { leastFit: taken.isSure ? exactName : HOLDS_ALL_WORDS, isForACompany });
  if (typeof itself === "string" || itself.places.length > 0) return itself;
  const texts = [...taken.texts, ...(taken.isSure ? [] : [asks.words])];
  let first: FindView | Help | undefined;
  for (const words of texts) {
    const view = await (taken.isSure || saysAPlace(wordsOf(words)) || words === asks.words ? lookAround(list, { ...asks, words }, { isForACompany }) : lookAround(list, asks, { only: withoutHere(words), isForACompany }));
    if (isFound(view)) return view;
    first ??= view;
  }
  return first ?? itself;
}

const isAQuestion = ({ answer }: FindView): boolean => answer === "NeedsTown" || answer === "WhichTown" || answer === "UnknownTown";

// spec/cloud/find.md, "Story: Find a business's number / The helpline of a known company is shown only with a local number and their own website, and otherwise nobody else is shown"
/** @throws {never} */
function helplineOfAKnownOne(view: FindView, words: string, named: Helpline | undefined): FindView {
  if (named === undefined) return view;
  const isAsked = named.isAsked || (takenOutOf(words) !== undefined && isAboutAnAccount(words));
  const ofTheirOwn = view.places.filter(({ name }) => isTheirHelpline(name, named));
  const isFound = view.answer !== "NothingFound" && (view.answer !== "PlacesFound" || view.places.some(({ name }) => isOfThisName(name, named)));
  return companyView(view, answerForACompany(true, isAsked, ofTheirOwn.length, isFound ? 1 : 0), ofTheirOwn);
}

/** @throws {never} */
function companyView(view: FindView, answer: CompanyAnswer, ofTheirOwn: FindView["places"]): FindView {
  if (answer === "SearchAsUsual") return view;
  if (answer === "ShowTheirOwn") return { ...view, places: ofTheirOwn };
  return { ...view, answer, which: [], places: [], says: TAKE_THEIR_OWN };
}

// spec/cloud/find.md, "Story: Find a business's number / The helpline of a known company is shown only with a local number and their own website, and otherwise nobody else is shown"
async function helplineOfAnyone(list: D1Database, asks: Asks, { rest, isSure }: HelplineAsked): Promise<FindView | Help> {
  const [words = ""] = [rest, ...(takenOutOf(rest)?.texts ?? [])].map(namesOnly).toSorted((one, other) => one.length - other.length);
  const view = await readAndLook(list, { ...asks, words: rest }, true);
  if (typeof view === "string" || isAQuestion(view)) return view;
  const left = wordsOf(words).filter(({ key }) => key !== "" && !NEVER_IN_A_NAME.has(key) && !isPartOfLabel(key, view.near, false));
  if (wantedIn(left).ways.every((way) => way.length > 1)) {
    if (/tech/i.test(asks.words)) return readAndLook(list, asks, true);
    return left.length === 0 ? { ...view, answer: "NothingFound", places: [] } : view;
  }
  const bare = (words: readonly string[]) => ` ${words.map((word) => word.replace(/s$/, "")).join(" ")} `;
  const ofThisName = view.places.filter(({ name }) => bare(saidAs(name).split(" ")).includes(bare(keysOf(left))));
  return companyView(view, answerForACompany(false, isSure || ofThisName.length > 0 || view.places.every(({ isGuess = false }) => isGuess), ofThisName.length, view.places.length), ofThisName);
}

async function whereTheOfficeIsAsked(list: D1Database, asks: Asks, asked: OfficeAsked): Promise<FindView | Help> {
  const at = (place: string) => lookAround(list, { ...asks, words: "", place }, { isForACompany: true });
  if (asks.place !== "") return at(asks.place);
  const beside = placeBeside(asked);
  const there = beside === "" ? undefined : await at(beside);
  return typeof there === "object" && there.answer !== "UnknownTown" ? there : at("");
}

// spec/cloud/find.md, "Story: Find a business's number / A public office is shown only as the office itself, and otherwise its own website is named"
async function officeOnly(list: D1Database, asks: Asks, asked: OfficeAsked): Promise<FindView | Help> {
  const view = await whereTheOfficeIsAsked(list, asks, asked);
  if (typeof view === "string" || asksForSomethingElse(asked, view.near)) return readAndLook(list, asks, true);
  if (isAQuestion(view)) return view;
  const asWritten = asked.rest.length === 0 ? undefined : await readAndLook(list, asks, true);
  if (typeof asWritten === "object" && asWritten.places.some(({ name, isGuess = false }) => !isGuess && holdsTheRest(asked, view.near, name))) return asWritten;
  const offices = await lookAround(list, { ...asks, place: view.near }, { office: asked });
  if (typeof offices === "string" || offices.places.length > 0) return offices;
  return { ...view, answer: "AskTheCompany", which: [], places: [], says: takeItFromTheOffice(asked) };
}

async function lookFor(list: D1Database, asks: Asks): Promise<FindView | Help> {
  const office = officeAsked(asks.words);
  if (office !== undefined) return officeOnly(list, asks, office);
  const named = [asks.words, ...(takenOutOf(asks.words)?.texts ?? [])].map((text) => companyNamedAlone(text)).find((one) => one !== undefined);
  const helpline = named === undefined ? helplineAsked(asks.words) : undefined;
  if (helpline !== undefined) return helplineOfAnyone(list, asks, helpline);
  const view = await readAndLook(list, asks, named !== undefined);
  if (typeof view === "string") return view;
  const isNobodySure = !isAQuestion(view) && view.places.every(({ isGuess = false }) => isGuess);
  if (named === undefined && isNobodySure && isForAKnownCompany(asks.words)) return companyView(view, answerForACompany(true, true, 0, view.places.length), []);
  return helplineOfAKnownOne(view, asks.words, named);
}

// spec/cloud/find.md, "Story: Find a business's number / Who looks for help in an emergency is told at once to call 911, however it is written"
export async function lookInList(env: Env, asks: Asks): Promise<FindView | Help> {
  if (env.PLACES === undefined) throw new Error("There is no list of places");
  const view = await lookFor(env.PLACES, asks);
  if (typeof view === "string") return view;
  if (view.answer === "AskTheCompany") return view;
  if (isToldToCall911(false, maybeUrgent(asks.words), view.places.length)) return "Emergency";
  return isRemindedOf911(view.answer, view.places.some(({ isGuess = false }) => isGuess)) ? { ...view, says: CALL_911 } : view;
}

// spec/cloud/find.md, "Story: Find a business's number / At most one question comes back, and only when nobody could know the place"
async function lookAround(list: D1Database, asks: Asks, { leastFit = 0, only, office, isForACompany = false }: Ways = {}): Promise<FindView | Help> {
  const texts = [withoutHere(asks.words), asks.place, asks.area].map(wordsOf);
  let known = byKey(await areasBy(list, FIND_AREAS, keysToKnow(texts)));
  const [said = [], placeSaid = [], homeSaid = []] = texts.map((words) => withDirections(words, known));
  const whole = only === undefined ? said : wordsOf(only);
  const learnTypos = async (words: readonly Word[], own: Area | undefined): Promise<ReadonlySet<string>> => {
    const typed = typosToKnow([words], known);
    known = withTypos(known, typed.keys(), await areasBy(list, FIND_AREAS_WITH_A_SLIP, [...new Set([...typed.values()].flat())]));
    if (own !== undefined) known = new Map([...known, ...[...typed.keys()].filter((key) => isTwoSlipsAway(key, tight(wordsOf(own.name)))).map((key) => [key, [own]] as const)]);
    return new Set(typed.keys());
  };
  const meantBy = async (words: readonly Word[], from: Area | undefined): Promise<readonly Area[]> => {
    if (keysOf(words).length === 0) return [];
    const exact = areasCalled(words, known, from).areas;
    if (exact.length > 0) return theOnesThatCount(exact, from);
    await learnTypos(words, from);
    return theOnesThatCount(areasCalled(words, known, from).areas, from);
  };
  const answerFor = (saysWhere: boolean, areas: readonly Area[], found: number) => findAnswer(saysWhere, areas.length, areas[0]?.size ?? 0, areas[1]?.size ?? 0, found);
  const theOne = (areas: readonly Area[]) => (answerFor(true, areas, 1) === "PlacesFound" ? areas[0] : undefined);

  const homes = await meantBy(homeSaid, undefined);
  const home = theOne(homes);
  const about = { which: [], places: [], ...(homeSaid.length > 0 ? { home: home === undefined ? "" : labelOf(home) } : {}) };
  const show = ({ area, places, isGuess = false }: Seen): FindView => ({ ...about, answer: "PlacesFound", near: labelOf(area), places: isGuess ? places.map((place) => ({ ...place, isGuess })) : places });
  const nothing = (area: Area): FindView => ({ ...about, answer: "NothingFound", near: labelOf(area) });
  const showOr = (seen: Seen | undefined, area: Area): FindView => (seen === undefined || seen.places.length === 0 ? nothing(area) : show(seen));
  const question = (saysWhere: boolean, areas: readonly Area[]): FindView => ({
    ...about,
    answer: answerFor(saysWhere, areas, 0),
    near: "",
    which: areas.length > 1 ? areas.slice(0, mostShown).map(labelOf) : [],
  });
  const readings = readingsOf(said, known, home, () => false).flatMap((reading) => (only === undefined ? [reading] : reading.isSure ? [{ ...reading, rests: [whole] }] : []));
  const readingsWithTypos = async (): Promise<readonly Reading[]> => {
    const typed = await learnTypos(whole, home);
    const usual = new Set((await spellingsOf(list, keysOf(whole))).filter(({ uses }) => uses >= USUAL).map(({ word }) => word));
    return readingsOf(whole, known, home, (key) => typed.has(key)).filter(
      ({ key, isSaid, rests }) => typed.has(key) && (isSaid || (!usual.has(key) && !isEveryday(key) && rests[0] !== whole)),
    );
  };
  const sightOfOneTown = async (areas: readonly Area[]): Promise<Area | undefined> => {
    if (areas[0]?.isTown !== 0) return undefined;
    const towns = [...readings, ...(await readingsWithTypos())].flatMap((reading) => theOne(theOnesThatCount(reading.areas, home)) ?? []);
    return theOne(areas.filter((area) => towns.some((town) => town.isTown === 1 && isSameTown(area, town))));
  };
  const help = isForACompany ? undefined : helpIn(readings);
  if (help !== undefined) return help;
  const looseIn = async (area: Area, rests: readonly (readonly Word[])[]) => (says911(asks.words) ? undefined : await searchLoosely(list, area, rests, whole));

  const isThisItself = (seen: Seen | undefined): seen is Seen => (seen?.first?.fit ?? -1) >= leastFit;
  if (leastFit > 0) {
    const reading = readings.find(({ isSure }) => isSure);
    const area = keysOf(placeSaid).length > 0 ? theOne(await meantBy(placeSaid, home)) : reading === undefined ? home : theOne(theOnesThatCount(reading.areas, home));
    const seen = area === undefined ? undefined : await searchPlainly(list, area, keysOf(placeSaid).length > 0 ? [whole] : (reading?.rests ?? [whole]), whole);
    return isThisItself(seen) ? show(seen) : { ...about, answer: "NothingFound", near: "" };
  }

  if (keysOf(placeSaid).length > 0) {
    const areas = await meantBy(placeSaid, home);
    const area = theOne(areas);
    if (area === undefined) return question(true, areas);
    if (office !== undefined) return showOr(await searchAround(list, area, { words: whole, whole, wanted: wantedIn(whole), ...inTheList(office) }), area);
    const [first] = readings.filter(({ isSaid, areas: its }) => isSaid || its.some((one) => labelOf(one) === labelOf(area)));
    const before = beforeAPlace(whole);
    const rests = [...(first?.rests ?? []), whole, ...(before === undefined ? [] : [before])];
    const seen = (await searchPlainly(list, area, rests, whole)) ?? (await looseIn(area, rests));
    return showOr(seen, area);
  }

  const isHere = isNearHere(asks.words);
  const areasOf = (reading: Reading) => theOnesThatCount(reading.areas, home);
  let meant = readings.find(({ isSure }) => isSure) ?? (homeSaid.length === 0 && !isHere ? readings[0] : undefined);
  const atHome = home === undefined || (meant !== undefined && theOne(areasOf(meant)) === home) ? undefined : await searchPlainly(list, home, [whole], whole);
  if (atHome?.first !== undefined && (atHome.first.fit === exactName || saidAs(atHome.first.name).replaceAll(" ", "").startsWith(tight(whole)))) return show(atHome);
  if (meant !== undefined) {
    const areas = areasOf(meant);
    const area = theOne(areas) ?? (await sightOfOneTown(areas));
    if (area === undefined) return question(true, areas);
    const seen = await searchPlainly(list, area, meant.rests, whole);
    if (seen !== undefined) return show(seen);
  }
  const [wish, besideWhat] = wishAndSight(whole) ?? [];
  if (meant === undefined && home !== undefined && wish !== undefined && besideWhat !== undefined) {
    const sight = (await searchPlainly(list, home, [besideWhat], besideWhat))?.first;
    const seen = sight === undefined || sight.fit === 0 ? undefined : await searchPlainly(list, { ...home, ...sight, isTown: 0, size: 0 }, [wish], wish);
    if (seen !== undefined) return show(seen);
  }
  if (atHome !== undefined) return show(atHome);
  const mayBeMeant = (reading: Reading): boolean => {
    const [area] = areasOf(reading);
    return home === undefined || reading.isSaid || reading.isKnownWell || area?.state === home.state || reading.rests.every(saysOnlyAKind);
  };
  const possible = isHere || meant !== undefined ? [] : readings.filter(mayBeMeant);
  const kinds = new Set(possible.length === 0 ? [] : (await spellingsOf(list, keysOf(whole), () => [])).filter(({ isKind }) => isKind === 1).map(({ word }) => word));
  const guesses = possible.filter(({ key, isSaid }) => isSaid || !kinds.has(key));
  for (const reading of guesses.slice(0, 2)) {
    const area = theOne(areasOf(reading));
    const seen = area === undefined ? undefined : await searchPlainly(list, area, reading.rests, whole);
    if (seen !== undefined) return show(seen);
  }
  if (meant === undefined) {
    const slipped = (await readingsWithTypos()).filter(mayBeMeant);
    const helpBehindATypo = isForACompany ? undefined : helpIn(slipped);
    if (helpBehindATypo !== undefined) return helpBehindATypo;
    for (const reading of slipped.slice(0, 2)) {
      const area = theOne(areasOf(reading));
      if (area === undefined && reading.isSaid) return question(true, areasOf(reading));
      const seen = area === undefined ? undefined : await searchPlainly(list, area, reading.rests, withTheRightTown(whole, reading.key, area));
      if (seen !== undefined) return show(seen);
      if (reading.isSaid) meant ??= reading;
    }
    meant ??= guesses.find((reading) => theOne(areasOf(reading))?.state === home?.state);
  }
  const area = (meant === undefined ? undefined : theOne(areasOf(meant))) ?? home;
  const seen = area === undefined ? undefined : await looseIn(area, meant?.rests ?? [whole]);
  const farther = home === undefined || says911(asks.words) || saysOnlyAKind(whole) ? undefined : await fartherInTheState(list, home, whole, { saysATown: meant !== undefined || isHere || saysAPlace(whole), seen });
  if (farther !== undefined) return show(farther);
  if (seen !== undefined) return show(seen);
  if (meant === undefined && (saysAPlace(whole) || (home === undefined && beforeAPlace(whole) !== undefined))) return question(true, []);
  return area === undefined ? question(homeSaid.length > 0, homes) : nothing(area);
}
