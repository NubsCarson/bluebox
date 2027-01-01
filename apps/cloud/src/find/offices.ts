import { mayStandForAnOffice } from "../../gen/cloud__find.ts";
import { isPartOfLabel } from "./towns.ts";
import { isEveryday } from "./wanted.ts";
import { isOneSlipAway, tokensOf } from "./words.ts";

interface Office {
  readonly id: string;
  readonly site: string;
  readonly isOfAState: boolean;
  readonly said: RegExp;
  readonly words: string;
  readonly itself: RegExp;
}

export interface OfficeAsked {
  readonly office: Office;
  readonly beside: string;
  readonly rest: readonly string[];
}

const named = (names: string): RegExp => new RegExp(`\\b(?:${names})\\b`, "g");
const ofTheCountry = (id: string, site: string, said: string, words: string, itself: RegExp): Office => ({ id, site, isOfAState: false, said: named(said), words, itself });
const ofAState = (id: string, said: string, words: string, itself: RegExp): Office => ({ id, site: "", isOfAState: true, said: named(said), words, itself });

const OFFICES: readonly Office[] = [
  ofTheCountry("irs", "irs.gov", "irs|i r s|internal revenue(?: services?)?|servicio de impuestos internos|taxpayer assistance(?: center)?", 'irs OR "internal revenue"', /^(?:\w+ ){0,4}(?:irs|internal revenue)\b/),
  ofTheCountry("social-security", "ssa.gov", "social security(?: (?:administration|admin|disability|retirement))*|ssa|ssi|ssdi|seguro social", '"social security"', /\bsocial security\b/),
  ofTheCountry("medicare", "medicare.gov", "medicare", "medicare", /^(?:us )?centers? for medicare\b/),
  ofTheCountry("marketplace", "healthcare.gov", "healthcare gov|health care gov|obama ?care|affordable care act|(?:health ?care|health insurance|health|insurance) (?:market ?place|exchange)", '"insurance marketplace"', /\bhealth insurance marketplace\b/),
  ofTheCountry(
    "immigration",
    "uscis.gov",
    "uscis|u s c i s|(?:us )?citizenship (?:and )?immigration(?: services?)?|immigration(?: and naturalization)?(?: services?)?|green card|inmigracion|naturalization|citizenship",
    "uscis OR citizenship OR naturalization",
    /\buscis\b|\bcitizenship (?:and )?immigration services?\b|\bimmigration (?:and )?naturalization\b/,
  ),
  ofTheCountry("passport", "travel.state.gov", "(?:us )?passports?|pasaportes?", "passport OR passports", /\bpassport (?:agency|acceptance)\b|\b(?:county|city|clerk|clerks|court) (?:\w+ )?passports?\b/),
  ofTheCountry("student-aid", "studentaid.gov", "(?:federal )?student aid|fafsa|(?:federal )?student loans? (?:forgiveness|relief|cancell?ation|help|office|department|servic\\w+)", '"student aid"', /\bfederal student aid\b|\bstudent aid commission\b/),
  ofTheCountry(
    "veterans",
    "va.gov",
    "veterans? (?:affairs?|administration|benefits)(?: (?:administration|office))?|va (?:benefits|office|regional office|disability|administration)",
    '"veterans affairs" OR "veteran affairs" OR "veterans administration" OR "veterans benefits"',
    /\bveterans? (?:affairs?|administration|benefits administration)\b/,
  ),
  ofTheCountry("small-business", "sba.gov", "small business administration|sba|s b a", '"small business administration" OR sba', /\bsmall business administration\b|\bsba (?:disaster|district)\b/),
  ofAState("medicaid", "medicaid", "medicaid", /\bmedicaid\b/),
  ofAState(
    "driver-license",
    "dmv|bmv|mvd|rmv|(?:dept|department|bureau|registry|division) of motor vehicles|motor vehicles?(?: (?:department|division|office))?|drivers? licen[cs]es?|drivers? licen[cs]ing|licencias? de (?:conducir|manejar)",
    'dmv OR bmv OR mvd OR ncdmv OR "motor vehicles" OR "motor vehicle" OR "drivers license" OR "driver license" OR "drivers licensing" OR "driver licensing" OR "driver services"',
    /\b(?:nc ?dmv|dmv|bmv|mvd|motor vehicles?|drivers? licen[cs]\w*|drivers? services?)\b/,
  ),
  ofAState("unemployment", "unemployment(?: (?:insurance|benefits|compensation))*|desempleo|edd", 'unemployment OR edd OR "employment development"', /\bunemployment\b|\bemployment development department\b|^(?:ca |cal |california |state of california )?edd\b/),
  ofAState(
    "food-stamps",
    "food ?stamps?|snap(?: (?:benefits?|office))|ebt(?: card)?|estampillas(?: de comida)?|cupones de alimentos",
    '"food stamps" OR "food stamp" OR "snap office" OR "human services" OR "social services" OR "public assistance"',
    /\b(?:food stamps?|snap office|human services?|social services?|public assistance)\b/,
  ),
  ofAState("vital-records", "(?:birth|death) certificates?|vital (?:records?|statistics)|(?:acta|certificado)s? de nacimiento", '"vital records" OR "vital statistics"', /\bvital (?:records?|statistics)\b/),
  ofAState("child-support", "child support(?: (?:enforcement|services?))*", '"child support"', /\bchild support\b/),
];

const GOVERNMENT_OFFICE = /\bgovernment office\b|^community and government$/;
const A_FIRM =
  /\b(?:attorneys?|abogad\w+|lawyers?|law|legal|relief|settlements?|resolution|solutions?|llc|inc|corp|pc|pllc|express|expedit\w*|rush|fast|quick|24|hours?|visas?|consult\w*|advis\w*|agents?|advocates?|fighters?|help|tours?|travel|photos?|supplements?|advantage|quotes?|enrollment|preparers?|prep|pharmacy|clinics?|hospitals?|schools?|academy|alumni|societ\w+|foundation|ministry|church|fraud|debt|garnishment|birth|free|one stop|1 stop)\b/;
const SOMETHING_ELSE =
  /^(?:attorneys?|abogad\w+|lawyers?|law|legal|relief|settlements?|debt|audits?|garnishment|plans?|supplements?|supplemental|advantage|insurance|brokers?|quotes?|advis\w+|consult\w+|photos?|pictures?|fotos?|inn|hotel|pizza|cafe|coffee|bar|grill|restaurant|health|clinics?|hospitals?|medical|dentists?|dental|doctors?|providers?|nursing|museum|school|driving|training|loans?|mortgage|lenders?|translat\w+|traduc\w+|bonds?|expedit\w+|rush|fast|preparers?|prep|accountants?|cpa|tags?|titles?|notary|museum|union|memorial|cemetery|pharmacy|therap\w+|store|shop|courts?|prison|class(?:es)?|lessons?|tutor\w*)$/;
const LONG_WORDS = "medicare medicaid passport passports immigration internal revenue security unemployment veterans affairs citizenship certificate inmigracion pasaporte desempleo".split(" ");
const SHORTEST_LONG_WORD = 6;
const BEGINS_A_TOWN = /^(?:new|national|center|state|la|las|los|el|del?)$/;
const NOTHING_MORE: ReadonlySet<string> = new Set(
  `a an the my me i im ive we us our you your to of for on in at near by from with and or about around is are was do does did how what whats where wheres who when why can could would should will have has had
need needs want wants get got getting find look looking call calling dial ring phone telephone number numbers contact reach talk speak talking speaking ask asking question questions tell make made making set up
help helpline hotline line support customer service services serivce assistance live person human real someone somebody agent representative office offices local nearest closest close here center centre branch building agency department dept administration
usa united states american state federal national government gov govt official website online please pls thanks hi hello hey hours open today tomorrow now appointment appointments schedule book
apply applying application applications form forms renew renewal renewing replace replacement new lost stolen status check card cards benefit benefits claim claims refund refunds tax taxes return returns letter payment payments owe pay
a b c d part mail address account direct deposit check checks money year file filing sign enroll register registration test road id
de del la el los las en para mi un una por favor necesito llamar llama llame numero telefono oficina cita cerca`.split(/\s+/),
);

/** @throws {never} */
function plainly(text: string): string {
  return tokensOf(text)
    .map((word) => (word.length < SHORTEST_LONG_WORD || LONG_WORDS.includes(word) ? word : (LONG_WORDS.find((right) => isOneSlipAway(word, right)) ?? word)))
    .join(" ")
    .replace(/\bsocial (?:secur\w*|securty|secruity)\b/g, "social security")
    .replace(/\b(?:drivers|driver) lis[ce]n[cs]es?\b/g, "drivers license");
}

// spec/cloud/find.md, "Story: Find a business's number / A public office is shown only as the office itself, and otherwise its own website is named"
/** @throws {never} */
export function officeAsked(text: string): OfficeAsked | undefined {
  const words = plainly(text);
  const found = OFFICES.flatMap((office) => [...words.matchAll(office.said)].map(({ 0: name }) => ({ office, name }))).toSorted((one, other) => other.name.length - one.name.length);
  const [longest] = found;
  if (longest === undefined) return undefined;
  const beside = words.replace(longest.office.said, " ").replace(/\s+/g, " ").trim();
  return { office: longest.office, beside, rest: beside.split(" ").filter((word) => word !== "" && !NOTHING_MORE.has(word)) };
}

/** @throws {never} */
export function placeBeside({ beside, rest }: OfficeAsked): string {
  const words = beside.split(" ");
  const [first, last] = [words.indexOf(rest[0] ?? ""), words.lastIndexOf(rest.at(-1) ?? "")];
  return first < 0 ? "" : words.slice(BEGINS_A_TOWN.test(words[first - 1] ?? "") ? first - 1 : first, last + 1).join(" ");
}

/** @throws {never} */
export function asksForSomethingElse({ rest }: OfficeAsked, near: string): boolean {
  return rest.some((word) => !isPartOfLabel(word, near) && (SOMETHING_ELSE.test(word) || isEveryday(word)));
}

/** @throws {never} */
export function holdsTheRest({ rest }: OfficeAsked, near: string, name: string): boolean {
  const others = rest.filter((word) => !isPartOfLabel(word, near));
  const words = tokensOf(name);
  return others.length > 0 && others.every((word) => words.includes(word));
}

/** @throws {never} */
function isThisOffice({ itself }: Office, name: string, kind: string): boolean {
  const words = tokensOf(name).join(" ");
  return mayStandForAnOffice(GOVERNMENT_OFFICE.test(kind), itself.test(words), A_FIRM.test(words));
}

/** @throws {never} */
export function officeCalled(name: string, kind: string): Office | undefined {
  return GOVERNMENT_OFFICE.test(kind) ? OFFICES.find((office) => isThisOffice(office, name, kind)) : undefined;
}

// spec/cloud/find.md, "Story: Find a business's number / A public office is shown only as the office itself, and otherwise its own website is named"
/** @throws {never} */
export function inTheList({ office }: OfficeAsked): { readonly match: string; readonly keeps: (row: { readonly name: string; readonly kind: string }) => boolean } {
  return { match: `({said} : (${office.words})) AND ({kind} : government)`, keeps: ({ name, kind }) => isThisOffice(office, name, kind) };
}

/** @throws {never} */
export function takeItFromTheOffice({ office: { site } }: OfficeAsked): string {
  return `Take the number from the office's own .gov website${site === "" ? "" : `: ${site}`}.`;
}
