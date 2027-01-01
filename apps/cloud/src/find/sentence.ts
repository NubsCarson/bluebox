import { EVERYDAY, SPANISH_KINDS } from "./everyday.ts";
import { tokensOf } from "./words.ts";

const DAYS = "(?:mon|tues|wednes|thurs|fri|satur|sun)days?|mon|tue|tues|wed|thu|thurs|fri|sat|sun|weekends?|week|month|january|february|march|april|may|june|july|august|september|october|november|december|christmas|new years?";
const CLOCK = "(?:\\d{1,2}(?::\\d{2})? ?(?:am|pm|a\\.m\\.|p\\.m\\.|o'?clock)?|noon|midnight|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=$|[\\s,.?!])";
const WHEN = `(?:tonight|today|tomorrow|tmrw|tmr|now|asap|right now|right away|soon|this (?:morning|afternoon|evening|${DAYS})|(?:on|by|next|this|until|before|after) (?:a |the |next )?(?:${DAYS})|(?:at|around|by|for|before|after) (?:about )?${CLOCK}|(?:in|for) (?:the )?(?:morning|afternoon|evening)|for (?:${DAYS}|tonight|today|tomorrow|lunch|dinner|breakfast|brunch|pick ?up|take ?out|delivery|the weekend))`;
const LEAD = new RegExp(
  "^(?:(?:hey|hi|hello|ok|okay|so|um|yo|please|pls|plz|kindly|just|also|bluebox|can you|could you|would you|will you|can i|could i|may i|can we|i want you to|i need you to|i want to|i wanna|i would like to|i'?d like to|i'?d love to|i need to|i have to|i'?m trying to|i am trying to|we want to|we need to|we'?d like to|we would like to|help me|let me|let'?s|go ahead and|try to|somebody to|someone to)\\b[\\s,]*)+",
  "i",
);
const CONTACT = "(?:call|phone|ring|ring up|dial|contact|ask|tell|text|message|reach|reach out to|get in touch with|get a hold of|get hold of|speak to|speak with|talk to|talk with|check with|call up|give a call to)";
const ACTION =
  "(?:book|reserve|make|get|set up|schedule|reschedule|move|change|cancel|confirm|order|buy|purchase|pick up|pickup|drop off|return|exchange|refund|complain|talk|speak|sign up|sign me up|put|leave|find out|check|see|ask|inquire|apply|pay|file|request|arrange|track|send|have|take|bring|collect|need|want|look for|join|renew|reservations?|appointments?|tables?|tickets?|refunds?|haircut|order status)";
const ASKS_ABOUT = "(?:whats|what'?s|what is|what are|when is|when are|when'?s|whens|how much is|how much are|how much does|how much do|how much|how late|how long|how far|find out|check|tell me|do you know)";
const DOES = "(?:have|has|sell|sells|carry|carries|take|takes|accept|accepts|offer|offers|open|opens|close|closes|closed|still|do|does|deliver|delivers|allow|allows|charge|charges|cost|costs|need|needs|got|serve|serves|cater|caters|fix|fixes|repair|repairs|rent|rents|host|hosts|is|are|was|will|can|could|would|stay|stays|validate|provide|provides)";
const TIME_ALONE = "(?:\\d{1,2}(?::\\d{2})?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: ?(?:am|pm|a\\.m\\.|p\\.m\\.|o'?clock)|(?=$|[,.?!]|\\s+(?:in|on|at|for|to|or|and|if|with|tonight|today|tomorrow|please)\\b))|noon|midnight";
const NOT_A_PLACE = `(?!(?:an?|my|our|your|their|his|her|me|us|some|someone|somebody|once|least|home|night|work|all|the (?:phone|moment|door|end|same|latest|earliest|beginning|front)|${TIME_ALONE}|(?:${DAYS})(?=$|\\s))(?=$|\\s))`;
const NUMBER_OF = /^(?:whats |what'?s |what is )?(?:the )?(?:(?:tele)?phone |contact )?(?:number|digits|phone) (?:of|for|to) (?:the )?/i;
const STOPS = [
  "\\s+(?:and|then|to) (?:then )?(?:ask|see|tell|find|check|book|say|get|order|make|reserve|let|have|move|change|cancel|confirm|request|schedule|reschedule|complain|leave|pick|buy|bring|return|remind|inquire|speak|talk|fix|come|be|i|we)\\b.*$",
  "\\s+(?:if|whether|about|because|since|so that|that|which|what|when|why|how|where|regarding|concerning|and that)\\b.*$",
  "\\s+for (?:an?|my|our|me|us|him|her|them|\\d+|one|two|three|four|five|six|seven|eight|nine|ten|pick ?up|delivery|take ?out|people|someone|somebody|the)\\b.*$",
  `\\s+${WHEN}(?=$|[\\s,.?!]).*$`,
  "\\s+(?:they|he|she|i|i'?m|i'?ll|i'?ve|we|you|please|pls|thanks|thank you|with (?:a|an|my|our|the) )\\b.*$",
  "\\s*[.?!;]+(?:\\s.*)?$",
].map((stop) => new RegExp(stop, "i"));
const BEHIND = /\b(?:in|near|around|close to|next to) (?!(?:an?|my|our|me|us|mi|here|there|the (?:morning|afternoon|evening|next|middle|mail)|advance|case|person|order|stock|time|general|touch|\d+ (?:minutes?|hours?|days?))\b)(?:the )?([\p{L}\d.' -]+?(?:,\s*[\p{L}. ]+)?)\s*$/iu;

const NEEDS: readonly (readonly [RegExp, string])[] = [
  [/\b(?:dog|cat|puppy|kitten|pet)\b.*\b(?:ate|swallowed|drank|sick|vomit\w*|throwing up|limping|hurt|injured|poison\w*|isnt eating|wont eat)\b/, "emergency vet"],
  [/\b(?:toilets?|sinks?|pipes?|drains?|faucets?|showers?|bathtub|tub|tap|water heater|sewer|garbage disposal|plumbing)\b.*\b(?:leak\w*|clog\w*|block\w*|broke\w*|burst\w*|overflow\w*|running|drip\w*|backed up|stuck|slow|fix\w*|repair\w*|install\w*)\b|\b(?:fix|repair|unclog|install|replace)\b.*\b(?:toilet|sink|pipe|drain|faucet|shower|bathtub|tap|water heater|sewer)\b|\bwater (?:is )?(?:leaking|dripping|coming)\b/, "plumber"],
  [/\bgarage doors?\b/, "garage door repair"],
  [/\b(?:lost|forgot|broke) (?:my |the )?(?:house |car |apartment )?keys?\b|\block(?:ed)? (?:myself |my self )?out\b|\bneed (?:a )?(?:new |spare )?key\b/, "locksmith"],
  [/\bwindshield\b.*\b(?:crack\w*|chip\w*|broke\w*|fix|repair|replace)\b|\b(?:crack\w*|chip\w*|broke\w*|fix|repair|replace)\b.*\bwindshield\b/, "windshield repair"],
  [/\b(?:broke\w*|crack\w*|fix|repair|replace|shattered)\b.*\bwindows?\b|\bwindows?\b.*\b(?:broke\w*|crack\w*|shattered|fix\w*)\b/, "window repair"],
  [/\b(?:car|truck|van|motorcycle)\b.*\b(?:towed|tow|broke down|broken down|breakdown|died|stuck|wont start|dead)\b|\bneed a tow\b|\btow my\b/, "towing"],
  [/\bflat tires?\b|\bnew tires?\b|\btires? (?:changed|rotated|replaced|rotation)\b/, "tires"],
  [/\b(?:crack\w*|broke\w*|shattered|fix|repair|replace)\b.*\b(?:phone|iphone|cell phone|phone screen|ipad)\b|\b(?:phone|iphone|phone screen)\b.*\b(?:crack\w*|broke\w*|shattered|fixed|died|wont charge)\b/, "phone repair"],
  [/\b(?:crack\w*|broke\w*|fix|repair)\b.*\b(?:laptop|computer|pc|macbook|imac)\b|\b(?:laptop|computer|pc|macbook)\b.*\b(?:crack\w*|broke\w*|fixed|slow|virus|died|wont (?:start|turn on))\b/, "computer repair"],
  [/\b(?:washer|washing machine|dryer|dishwasher|fridge|refrigerator)\b.*\b(?:mak\w+|nois\w+|loud|shak\w+|smell\w*|wont|dead|error)\b/, "appliance repair"],
  [/\b(?:rent|renting|rental|need|get)\b.*\b(?:tux|tuxedo)\b/, "tux rental"],
  [/\b(?:paint|painting|repaint)\b (?:my|our|the|a) (?:\w+ )?(?:house|home|apartment|kitchen|room|bedroom|walls?|fence|living room)\b|\b(?:house|home|room|kitchen|bedroom) painted\b/, "house painter"],
  [/\bclean\w* (?:my|our|the|a) (?:fish tank|aquarium)\b/, "fish tank cleaning"],
  [/\b(?:snow ?blower|lawn ?mower|chainsaw|leaf blower)\b.*\b(?:fix\w*|repair\w*|broke\w*|wont start|dead)\b|\b(?:fix|repair)\b.*\b(?:snow ?blower|lawn ?mower|chainsaw|leaf blower)\b/, "lawn mower repair"],
  [/\b(?:fix|repair|broke\w*|install)\b.*\b(?:washer|washing machine|dryer|fridge|refrigerator|freezer|dishwasher|oven|stove|microwave)\b|\b(?:washer|washing machine|dryer|fridge|refrigerator|freezer|dishwasher|oven|stove|microwave)\b.*\b(?:broke\w*|leak\w*|fixed|stopped|isnt|not working|wont|doesnt)\b/, "appliance repair"],
  [/\b(?:fix|repair|broke\w*)\b.*\b(?:heater|heating|furnace|ac|air conditioner|air conditioning|thermostat)\b|\b(?:heater|heating|furnace|ac|air conditioner|air conditioning)\b.*\b(?:broke\w*|out|fixed|stopped|isnt|not working|wont|doesnt)\b/, "furnace repair"],
  [/\b(?:fix|repair|replace|leak\w*|damaged)\b.*\broof\b|\broof\b.*\b(?:leak\w*|fix\w*|damaged|repair\w*|replaced)\b/, "roofer"],
  [/\b(?:outlets?|power|lights?|breaker|wiring)\b.*\b(?:out|broke\w*|fix\w*|not working|dead|sparks?|install\w*)\b|\bfix\b.*\b(?:outlet|wiring|breaker)\b/, "electrician"],
  [/\b(?:mice|mouse in|rats?|roach\w*|cockroach\w*|ants|bed ?bugs?|termites?|wasps?|bees nest|fleas?|rodents?)\b/, "pest control"],
  [/\b(?:hair) (?:cut|done|colored|dyed|trimmed)\b|\b(?:cut|dye|color|trim) my hair\b|\bhaircut\b/, "haircut"],
  [/\bnails? done\b|\bdo my nails\b/, "nails"],
  [/\b(?:clean\w*|wash\w*|shampoo\w*)\b.*\b(?:carpets?|rugs?)\b|\b(?:carpets?|rugs?)\b.*\bclean\w*\b/, "carpet cleaning"],
  [/\bclean\w* (?:my|our|the) (?:house|home|apartment|place|flat)\b/, "house cleaning"],
  [/\b(?:tooth|teeth|molar)\b.*\b(?:hurts?|aches?|pain|broke\w*|chipped|cleaned|pulled|cleaning|fell out|knocked out|loose|falling out|infected)\b|\btoothache\b/, "dentist"],
  [/\brent(?:ing)? a (?:car|van)\b|\brental car\b/, "car rental"],
  [/\brent(?:ing)? a (?:boat|pontoon|kayak|jet ?ski)\b/, "boat rental"],
  [/\brent(?:ing)? a (?:truck|u ?haul|moving truck)\b/, "truck rental"],
  [/\bwalk (?:my|our) dogs?\b|\bwatch (?:my|our) (?:dog|cat|pet)s?\b/, "dog walker"],
  [/\b(?:piano|guitar|violin|drums?|singing)\b.*\b(?:lessons?|teach\w*|learn|class\w*)\b|\b(?:teach\w*|learn)\b.*\b(?:piano|guitar|violin|drums|sing)\b/, "music lessons"],
  [/\b(?:teach\w*|learn)\b.*\b(?:swim|swimming)\b|\bswim\w* (?:lessons?|class\w*|school)\b/, "swim lessons"],
  [/\b(?:karate|taekwondo|judo|jiu jitsu|kung fu|martial arts?)\b/, "karate"],
  [/\bhelp (?:me |us )?mov(?:e|ing)\b|\bmov(?:e|ing) (?:my|our) (?:furniture|stuff|things|apartment|house)\b/, "movers"],
  [/\b(?:mow|cut) (?:my|the|our) (?:lawn|grass)\b|\blawn mow\w*\b/, "landscaper"],
  [/\b(?:do|file|filing|prepare) (?:my|our) taxes\b|\btaxes done\b/, "accountant"],
  [/\bpassport (?:photos?|pictures?)\b/, "passport photo"],
  [/\b(?:sells?|make|makes|order|buy|bake|bakes)\b.*\b(?:wedding|birthday) cakes?\b/, "wedding cake"],
  [/\b(?:alter|hem|shorten|take in) (?:my|a|the)\b|\bpants hemmed\b/, "tailor"],
  [/\b(?:get|want|need) (?:a )?divorced?\b/, "divorce lawyer"],
  [/\bbroke my (?:glasses|eyeglasses)\b|\beyes? (?:checked|tested|exam)\b/, "eye doctor"],
  [/\b(?:body shop|dent)\b.*\b(?:car|fix\w*|accident)\b|\bcar accident\b.*\bbody shop\b/, "body shop"],
];
const SMALL_SPANISH = /\b(?:de|del|la|el|los|las|un|una|unos|busco|buscar|necesito|quiero|quisiera|llamar|llama|llame|numero|telefono|por favor|para|mi|al?|con|algun|alguna|buen|buena|barato|barata|mejor|donde|hay|que|me|puede|hacer|reservar|cita|mesa|hola|encontrar|encuentra)\b/g;
const ASKS_IN_SPANISH = /\b(?:cerca de|necesito|busco|quiero|donde hay|llama al?|por favor)\b/i;
const FEWEST_WORDS = 3;
const LONGEST_KIND = 3;

export interface Taken {
  readonly texts: readonly string[];
  readonly isSure: boolean;
}

/** @throws {never} */
function plainText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036F]/g, "")
    .replace(/[’‘`´ʼ]/g, "'")
    .replace(/\s@\s?/g, " at ")
    .replace(/\s+/g, " ")
    .trim();
}

/** @throws {never} */
function kindsIn(text: string, kinds: ReadonlyMap<string, readonly string[]>): readonly string[] {
  const words = tokensOf(text);
  const found: string[] = [];
  for (let at = 0; at < words.length; ) {
    const lengths = Array.from({ length: Math.min(LONGEST_KIND, words.length - at) }, (_, less) => Math.min(LONGEST_KIND, words.length - at) - less);
    const length = lengths.find((some) => kinds.has(words.slice(at, at + some).join(" ")));
    if (length !== undefined) found.push(words.slice(at, at + length).join(" "));
    at += length ?? 1;
  }
  return found;
}

/** @throws {never} */
function untilItStops(text: string): string {
  return STOPS.reduce((left, stop) => left.replace(stop, ""), ` ${text} `.replace(/\s+/g, " ").trimEnd()).trim();
}

/** @throws {never} */
function townBehind(text: string): string {
  const timeless = text.replace(/[.?!]+\s*$/, "").replace(new RegExp(`(?:\\s+${WHEN}(?=$|\\s))+\\s*$`, "i"), "");
  return untilItStops(BEHIND.exec(timeless)?.[1] ?? "");
}

/** @throws {never} */
function withTheTown(name: string, text: string): string {
  const town = townBehind(text);
  return town === "" || tokensOf(name).join(" ").endsWith(tokensOf(town).join(" ")) ? name : `${name} in ${town}`;
}

/** @throws {never} */
function namesIn(text: string): readonly string[] {
  const said = text.replace(LEAD, "").replace(NUMBER_OF, "");
  const ways = [
    new RegExp(`^(?:${ACTION}|${ASKS_ABOUT})\\b.*?\\s(?:at|from) (?:the )?(${NOT_A_PLACE}.+)$`, "i"),
    new RegExp(`^(?:${ACTION}|${ASKS_ABOUT})\\b.*?\\swith (?:the )?(${NOT_A_PLACE}.+)$`, "i"),
    new RegExp(`^(?:talk|speak|complain|return|apply|send|take|bring|go|write|say|report)\\b.*?\\sto (?:the )?(${NOT_A_PLACE}.+)$`, "i"),
    new RegExp(`^${CONTACT} (?:the |up )?(${NOT_A_PLACE}.+)$`, "i"),
    /^(?:\w+ )*?(?:tickets?|passes|seats) (?:for|to) (?:the )?(.+)$/i,
    new RegExp(`^${ASKS_ABOUT}\\b.*?\\b(?:hours|number|address|price|prices|menu|phone|wait|cost) (?:of|at|for|to) (?:the )?(.+)$`, "i"),
    new RegExp(`^(?:${ASKS_ABOUT}\\b.*?\\b(?:if |whether |at |time does |time do |is |are |does |do )|(?:does|do|did|is|are|can|will|when does|when do|what time does|what time do|see if|see whether|find out if|find out whether|check if|check whether|ask if|ask whether|know if) )(?:the )?(.+?) ${DOES}\\b.*$`, "i"),
  ];
  return ways.flatMap((way) => {
    const name = untilItStops(way.exec(said)?.[1] ?? "");
    return tokensOf(name).length === 0 ? [] : [withTheTown(name, said)];
  });
}

/** @throws {never} */
function inEnglish(text: string): string | undefined {
  const isSpanish = kindsIn(text.toLowerCase().replace(SMALL_SPANISH, " "), SPANISH_KINDS).length > 0 || (ASKS_IN_SPANISH.test(text) && kindsIn(text, EVERYDAY).length > 0);
  if (!isSpanish) return undefined;
  const said = text
    .toLowerCase()
    .replace(/\bcerca de (?:mi|aqui|donde estoy)(?: casa)?\b|\bpor aqui\b|\bcerca$/g, " near me ")
    .replace(/\bcerca del?(?: la)?\b/g, " near ")
    .replace(/\ben (?=(?:el|la|los|las) (?!\w+$)|\w)/g, " in ");
  const [before = "", ...behind] = said.split(/ (in|near) /);
  return [before.replace(SMALL_SPANISH, " "), ...behind].join(" ").replace(/\s+/g, " ").trim();
}

// spec/cloud/find.md, "Story: Find a business's number / A place is understood however it is written, and the person's own state comes first"
/** @throws {never} */
export function takenOutOf(text: string): Taken | undefined {
  const said = plainText(text);
  const spanish = inEnglish(said);
  if (spanish !== undefined) {
    const [kind = ""] = kindsIn(said.toLowerCase().replace(SMALL_SPANISH, " "), EVERYDAY).toSorted((one, other) => other.length - one.length);
    return spanish === said.toLowerCase() ? undefined : { texts: [...new Set([spanish, withTheTown(kind, spanish)])], isSure: false };
  }
  const names = [...new Set(namesIn(said))];
  if (names.length > 0) return { texts: names, isSure: true };
  const words = tokensOf(said).join(" ");
  const need = NEEDS.find(([says]) => says.test(words));
  if (need !== undefined) return { texts: [withTheTown(need[1], said)], isSure: false };
  const isASentence = words.split(" ").length > FEWEST_WORDS && (LEAD.test(said) || /\b(?:i|my|me|who|where|someone|somebody|need|want|find|get|looking|that|which)\b/i.test(said));
  const [kind] = isASentence ? kindsIn(said, EVERYDAY).toSorted((one, other) => other.length - one.length) : [];
  return kind === undefined ? undefined : { texts: [withTheTown(kind, said)], isSure: false };
}
