import { mayStandInTheList } from "../../gen/cloud__find.ts";
import { tokensOf } from "./words.ts";

const TRAVEL = `air canada:aircanada|air france:airfrance|air india:airindia|air new zealand:airnewzealand|air transat:airtransat|alaska airlines,alaska air:alaskaair|allegiant,allegiant air:allegiantair,allegiant|american airlines,american air:aa,americanairlines|ana:ana
asiana airlines:flyasiana|avelo:aveloair|avianca:avianca|breeze airways:flybreeze|british airways:britishairways|cathay pacific:cathaypacific|copa airlines:copaair|delta,delta airlines,delta air lines,delta air:delta|emirates:emirates|etihad:etihad|frontier airlines:flyfrontier|hawaiian airlines:hawaiianairlines
iberia:iberia|japan airlines:jal|jetblue,jet blue:jetblue|klm:klm|korean air:koreanair|latam:latamairlines,latam|lufthansa:lufthansa|qantas:qantas|qatar airways:qatarairways|singapore airlines:singaporeair|southwest,southwest airlines,southwest airline:southwest|spirit airlines,spirit airline:spirit|sun country airlines:suncountry
turkish airlines:turkishairlines|united,united airlines,united air,united airline:united|virgin atlantic:virginatlantic|volaris:volaris|westjet:westjet|amtrak:amtrak|greyhound:greyhound|carnival cruise,carnival cruise line:carnival|royal caribbean:royalcaribbean|norwegian cruise line:ncl
airbnb:airbnb|booking com:booking|expedia:expedia|hotels com:hotels|kayak:kayak|orbitz:orbitz|priceline:priceline|travelocity:travelocity|tripadvisor:tripadvisor|vrbo:vrbo|hotwire:hotwire|cheapoair:cheapoair`;
const OTHERS = `amazon,amazon prime:amazon|apple:apple|google,gmail:google|microsoft,windows,outlook,office 365,xbox:microsoft,xbox|hp,hewlett packard,hp printer:hp|dell:dell|lenovo:lenovo|asus:asus|acer:acer|samsung:samsung|sony,playstation:sony,playstation|lg:lg|nintendo:nintendo|canon,canon printer:canon|epson,epson printer:epson|brother,brother printer:brother
facebook,meta:facebook,meta|instagram:instagram|whatsapp:whatsapp|tiktok:tiktok|snapchat:snapchat|twitter:twitter,x|linkedin:linkedin|youtube,youtube tv:youtube|netflix:netflix|hulu:hulu|spotify:spotify|disney plus:disneyplus|roku:roku|yahoo,yahoo mail:yahoo|aol:aol|zoom:zoom|dropbox:dropbox|adobe:adobe
norton:norton|mcafee:mcafee|avast:avast|geek squad:geeksquad,bestbuy|quickbooks,quick books,intuit,intuit quickbooks,turbotax,turbo tax:intuit,quickbooks,turbotax|h r block,hr block:hrblock|sage,sage accounting:sage|xero:xero|garmin:garmin|tomtom:tomtom|fitbit:fitbit|ring:ring|netgear:netgear|linksys:linksys|tp link:tplink
paypal:paypal|venmo:venmo|cash app,cashapp:cash|zelle:zelle,zellepay|western union:westernunion|moneygram:moneygram|coinbase:coinbase|binance:binance|kraken:kraken|okex,okx:okx,okex|robinhood:robinhood|crypto com:crypto|metamask:metamask|blockchain:blockchain|trust wallet:trustwallet
chase,chase bank:chase|bank america,bofa:bankofamerica,bofa|wells fargo:wellsfargo|citi,citibank:citi,citibank|capital 1:capitalone|discover,discover card:discover|american express,amex:americanexpress,amex|us bank:usbank|pnc,pnc bank:pnc|td bank:td|truist:truist|ally,ally bank:ally|chime:chime|synchrony,synchrony bank:synchrony,synchronybank|navy federal:navyfederal
visa:visa|mastercard:mastercard|experian:experian|equifax:equifax|transunion:transunion|fidelity:fidelity|vanguard:vanguard|charles schwab:schwab
at t,att:att|verizon:verizon|t mobile,tmobile:tmobile|sprint:sprint|comcast,xfinity:comcast,xfinity|spectrum,charter spectrum:spectrum|cox:cox|directv:directv|dish,dish network:dish|centurylink:centurylink|frontier communications:frontier|boost mobile:boostmobile|cricket wireless:cricketwireless|metro pcs:metrobytmobile,metropcs|starlink:starlink
walmart:walmart|target:target|costco:costco|best buy:bestbuy|home depot:homedepot|lowes:lowes|ebay:ebay|etsy:etsy|wayfair:wayfair|ikea:ikea|macys:macys|kohls:kohls|nordstrom:nordstrom|sephora:sephora|nike:nike|temu:temu|shein:shein|chewy:chewy
ups:ups|fedex:fedex|usps:usps|dhl:dhl|uber,uber eats:uber|lyft:lyft|doordash,door dash:doordash|grubhub:grubhub|instacart:instacart|ticketmaster:ticketmaster|stubhub:stubhub|geico:geico|progressive:progressive|state farm:statefarm|allstate:allstate|liebherr:liebherr|whirlpool:whirlpool|dyson:dyson`;

const HELPLINE = new RegExp(
  `\\b(?:${[
    "(?:customer|client) (?:service|services|care|support|assistance|relations|help)(?: (?:cent(?:er|re)|department|dept|desk|team|line|number))?",
    "(?:technical|tech|online|live|phone) support(?: number)?",
    "(?:support|help|helpline|refunds?|cancellations?|claims) (?:number|phone|line)",
    "helpline|toll free(?: number)?|(?:phone|telephone|contact|customer|1 ?800|800) number",
    "atencion al cliente|servicio al cliente|numero de (?:\\w+ )?(?:reservas?|reservaciones|telefono|atencion|servicio|contacto)",
  ].join("|")})\\b`,
  "g",
);
const OF_A_KNOWN_ONE = /\b(?:(?:member|guest) services?|support|help(?: ?desk)?|hot ?line|call cent(?:er|re)|soporte|ayuda)\b/g;
const HEAD_OFFICE = /\b(?:corporate (?:office|headquarters)|headquarters)\b/g;
const BOOKING =
  /\btickets? (?:agency|agent|office|counter|desk)\b|\b(?:(?:flights?|airlines?|tickets?|air|cruise|hotel) )?(?:bookings?|reservations?|refunds?|cancellations?|reservas?|reservaciones)(?: (?:number|phone|line|desk|cent(?:er|re)|office|department|service|services|and|agents?))*\b/g;
const FILLERS =
  /\b(?:the|a|an|my|for|to|at|of|from|with|by|on|about|and|de|del|la|las|el|los|en|para|aerolineas?|call|calling|talk|speak|get|find|need|want|i|me|please|whats|what|is|number|phone|24 7|24 hours?|us|usa|inc|llc|corp|co|company|lines?|account|representative|agents?|human|person|someone|somebody|services?|department|center|flights?|tickets?|international|airport|terminal|sfo|lax|jfk)\b/g;
const ABOUT_AN_ACCOUNT = /\b(?:cancel|refund|flights?|bill|billing|accounts?|password|subscription|locked out|hacked|complain|complaint|fraud|dispute|charged|lost my card|baggage|luggage|lost package)\b/;
const AT_A_BRANCH = /\b(?:appointment|branch|store|nearest|near|open|table|pick up)\b/;
const WITHOUT_BRANCHES =
  /\b(?:quickbooks|quick books|intuit|turbotax|turbo tax|norton (?:antivirus|360|security)|mcafee|avast|microsoft|office 365|gmail|google|yahoo|aol|facebook|instagram|whatsapp|paypal|venmo|cash app|cashapp|zelle|coinbase|binance|robinhood|metamask|trust wallet|(?:hp|canon|epson|brother) printers?|netflix|hulu|roku|spotify|expedia|priceline|orbitz|travelocity|airbnb|ebay|amazon prime|geek squad)\b/;
const HELP_WORDS = /book|reserv|flight|support|service|help|number|call|refund|customer|toll|phone|desk|cheap|ticket|travel|cancel|24|care|online|usa/;
const NOT_THEIR_OWN = /^(?:facebook|instagram|linktr|yelp|sites|wixsite|weebly|blogspot|wordpress|business|google|goo|bit|tinyurl)$/;
const ENDINGS: ReadonlySet<string> = new Set("com org net us gov edu co ca mx info biz".split(" "));
const SHORTEST_OWN = 3;
export const TAKE_THEIR_OWN = "Take the number from their own website or the back of your card.";

interface Company {
  readonly sites: readonly string[];
  readonly isTravel: boolean;
}

export interface Helpline {
  readonly id: string;
  readonly isTravel: boolean;
  readonly company: string;
  readonly isAsked: boolean;
}

/** @throws {never} */
function companiesIn(list: string, isTravel: boolean): readonly (readonly [string, Company])[] {
  return list.split(/[|\n]/).flatMap((line) => {
    const [names = "", sites = ""] = line.split(":");
    return names.split(",").map((name) => [name.trim(), { sites: sites.split(","), isTravel }] as const);
  });
}

const COMPANIES: ReadonlyMap<string, Company> = new Map([...companiesIn(TRAVEL, true), ...companiesIn(OTHERS, false)]);

const AIRLINE = new RegExp(`\\b(?:${[...COMPANIES].flatMap(([name, { isTravel }]) => (isTravel && /\b(?:air|airlines?|airways|jetblue|lufthansa|klm)\b/.test(name) ? [name] : [])).join("|")})\\b`);

/** @throws {never} */
function plain(text: string): string {
  return tokensOf(text)
    .join(" ")
    .replace(/\bone\b/g, "1")
    .replace(/\bat and t\b/g, "at t")
    .replace(/\bbank of america\b/g, "bank america")
    .replace(/\bh and r block\b/g, "hr block");
}

/** @throws {never} */
function without(words: string, ...taken: readonly RegExp[]): string {
  return taken.reduce((left, some) => left.replace(some, " "), words).replace(/\s+/g, " ").trim();
}

/** @throws {never} */
function says(words: string, ...what: readonly RegExp[]): boolean {
  return what.some((some) => words.search(some) >= 0);
}

/** @throws {never} */
function companyIn(words: string): (readonly [name: string, company: Company]) | undefined {
  const help = [HELPLINE, OF_A_KNOWN_ONE, HEAD_OFFICE] as const;
  const ways = [words, without(words, ...help), without(words, ...help, BOOKING), without(words, ...help, FILLERS), without(words, ...help, BOOKING, FILLERS)];
  const name = ways.find((way) => COMPANIES.has(way)) ?? "";
  const company = COMPANIES.get(name);
  return company === undefined ? undefined : [name, company];
}

/** @throws {never} */
function labelOf(website: string): string {
  const host = /^(?:https?:\/\/)?([^/?#:]+)/i.exec(website.trim())?.[1]?.toLowerCase() ?? "";
  const parts = host.split(".").filter((part) => part !== "");
  while (parts.length > 1 && ENDINGS.has(parts.at(-1) ?? "")) parts.pop();
  return (parts.at(-1) ?? "").replace(/-/g, "");
}

/** @throws {never} */
function belongsTo(website: string, name: string, company: Company | undefined): boolean {
  const label = labelOf(website);
  if (company !== undefined) return company.sites.includes(label);
  const [first = ""] = without(name, HELPLINE, BOOKING, FILLERS).split(" ");
  return first.length >= SHORTEST_OWN && !NOT_THEIR_OWN.test(label) && label.includes(first) && !HELP_WORDS.test(label.replace(first, " "));
}

// spec/cloud/find.md, "Story: Find a business's number / The helpline of a known company is shown only with a local number and their own website, and otherwise nobody else is shown"
/** @throws {never} */
export function isADoubtfulHelpline(name: string, isFarAway: boolean, websites: readonly string[]): boolean {
  const words = plain(name);
  const [, company] = companyIn(words) ?? [];
  const isAnAirline = AIRLINE.test(words);
  const isOnlyOnline = isFarAway && WITHOUT_BRANCHES.test(words);
  const saysHelpline = isOnlyOnline || says(words, HELPLINE) || ((company !== undefined || isAnAirline) && says(words, OF_A_KNOWN_ONE, BOOKING));
  return !mayStandInTheList(company !== undefined || isAnAirline || isOnlyOnline, saysHelpline, isFarAway, websites.some((website) => belongsTo(website, words, company)));
}

// spec/cloud/find.md, "Story: Find a business's number / The helpline of a known company is shown only with a local number and their own website, and otherwise nobody else is shown"
/** @throws {never} */
export function companyNamedAlone(text: string): Helpline | undefined {
  const words = plain(text);
  const [name, company] = companyIn(words) ?? [];
  if (name === undefined || company === undefined) return undefined;
  return { id: company.sites[0] ?? name, isTravel: company.isTravel, company: name, isAsked: says(words, HELPLINE, OF_A_KNOWN_ONE, HEAD_OFFICE) || (company.isTravel && says(words, BOOKING)) };
}

/** @throws {never} */
export function isOfThisName(name: string, { company }: Helpline): boolean {
  const words = plain(name).split(" ");
  const starts = words.map((_, at) => words.slice(at).join(""));
  return [company.replaceAll(" ", ""), ...(COMPANIES.get(company)?.sites ?? [])].some((known) => starts.some((start) => start.startsWith(known)));
}

/** @throws {never} */
export function isAboutAnAccount(text: string): boolean {
  return ABOUT_AN_ACCOUNT.test(plain(text)) && !AT_A_BRANCH.test(plain(text));
}

/** @throws {never} */
export function isTheirHelpline(name: string, { company }: Helpline): boolean {
  const words = plain(name);
  return companyIn(words)?.[0] === company && says(words, HELPLINE, OF_A_KNOWN_ONE, BOOKING);
}
