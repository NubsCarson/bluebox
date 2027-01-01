import { companyNamedAlone } from "./companies.ts";
import { isOneLetterOff, tokensOf } from "./words.ts";

export type Help = "Emergency" | "Crisis";

const any = (words: string): string => `(?:${words.trim().split(/\s*[|\n]\s*/).join("|")})`;
const whole = (...ways: readonly string[]): RegExp => new RegExp(`\\b(?:${ways.join("|")})\\b`, "g");

const OFFICES = whole(
  "(?:police|sheriffs?|fire) (?:departments?|dept|stations?|headquarters|hq|dispatch|communications|bureau|precinct|marshals?|chief|brigade|rescue|company|reserve|authority)",
  "fire (?:protection )?district",
  "sheriffs? office",
  "office of (?:the )?sheriff",
  "(?:highway|state) patrol",
  "(?:county|city|central|regional|emergency|911|999) (?:dispatch|communications)(?: cent(?:er|re))?",
  "dispatch cent(?:er|re)",
  "(?<!federal )emergency (?:management|operations|preparedness)",
  "(?:ems|emergency medical services?) (?:agency|authority)",
  "emergency (?:rooms?|departments?|dept|dispatch|hospital)",
  "hospital emergency",
  "poison (?:control|cent(?:er|re)s?)",
  "(?!gifd)[a-z]{2,3}(?:pd|fd)",
  "fdny",
);
const HELPERS = whole(
  "police|policem[ae]n|policewom[ae]n|cops?|sheriffs?|(?:state )?troopers?|coast guard|ambulances?|paramedics?|firem[ae]n|firefighters?",
  "fire (?:fighters?|trucks?|engines?)|(?<!home )pd(?= non|$)|chp|(?:medical|fire|police) emergency|public safety",
  "emergency (?:services?|numbers?|lines?|hotlines?|help|contacts?|medical (?:services?|technicians?|help))",
  "poison (?:help|cont\\w+|hotlines?|lines?)",
  "policia|bomberos?|ambulancias?|emergencias?",
);
const CRISIS_LINES = whole(
  "(?<!elephant )crisis (?:lines?|hotlines?|cent(?:er|re)s?|intervention|texts?|stabilization|units?|support|help|services?|teams?|response|residential|counseling|counselors?)",
  "(?:mental health|rape|family) crisis",
  "(?:rape|domestic violence|sexual assault|child abuse|abuse|suicide) (?:prevention )?(?:hotlines?|helplines?|lifelines?|lines?|help)",
  "suicide (?:prevention|and crisis)",
  "domestic violence|(?:abused|battered) wom[ae]n",
  "trevor project|samaritans(?! purse)",
);
const DESPAIR = whole(
  "suicid\\w*|(?:kill|hurt|harm|cut|shoot|hang|killing|hurting|harming|cutting|hanging) (?:my ?self|him ?self|her ?self|themsel\\w+)",
  "end(?:ing)? (?:my|his|her) (?:own )?life|(?:end|ending) it all|self harm",
  "(?:want|wants|wanna|going|ready) (?:to )?die(?! (?:cut|cast|laughing))|better off (?:dead|without me)|(?:not|isnt|no longer) worth living|no reason to live",
  "dont (?:want|wanna) (?:to )?(?:live|be alive|be here any ?more|wake up)|(?:nobody|no one) (?:would|will) miss me",
  "(?:going|gonna|want|about) (?:to )?jump(?: off| from|$)|(?:cut|slit|cutting) my wrists?|took (?:all )?my pills",
  "(?:feel|feeling|im|so) hopeless(?! romantic)|im (?:so |very |really )?depressed",
  "(?:me quiero|quiero) (?:morir|matar(?:me)?)|quitarme la vida",
);

const SOMEBODY = any(
  `he|she|hes|shes|someone|somebody|man|woman|guy|people|person|kid|kids|child|children|boy|girl|baby|toddler|infant|son|daughter|mom|dad|mother|father|mum|grandma|grandpa|grandmother|grandfather
  husband|wife|brother|sister|friend|roommate|boyfriend|girlfriend|partner|uncle|aunt|neighbor|coworker`,
);
const ME = `(?:me|us|him|her|people|somebody|someone|(?:my|a|the|this) (?:\\w+ )?${SOMEBODY})`;
const HOME = "(?:house|home|homes|apartment|building|kitchen|basement|garage|bedroom|room|attic|hallway|stairwell|elevator|car|stove|oven|store|office|school|neighbors?(?: \\w+)?)";
const DANGER: readonly RegExp[] = [
  whole(
    `(?:there is|theres|there are|its|big|huge|grease|electrical|house|kitchen) (?:a )?(?:\\w+ )?(?:fire|flames|smoke)(?! (?:place|places|pit|pits|sale|station|stations|hydrant|extinguisher\\w*|drill|alarms?|escape|proof\\w*|damage|shop|shops|detector\\w*|house|door|doors|wood|insurance|protection|sprinkler\\w*))`,
    `(?:fire|flames|smoke|gas|intruders?|burglars?|robbers?) (?:in|inside|on|at|from|coming from) (?:my|our|the) (?:\\w+ )?${HOME}`,
    `(?:is|are|its|am|${HOME}) on fire|(?:caught|catching|started a) fire`,
    `(?:house|home|apartment|building|kitchen|garage|roof|car|truck|van|shed|barn|stove|oven|couch|bed|mattress|outlet|microwave|forest|field|woods)(?: (?:next door|across the street|behind us|down the street|outside))? (?:is |are |s )?(?:burning|in flames|going up in flames)(?! (?:oil|smell|calories))`,
    "(?:smoke|flames) (?:is |are )?(?:coming (?:from|out|through|under)|everywhere|filling)|(?:smoke|flames) (?:in|from) the (?:vents?|walls?|ceiling|outlet)|(?:trapped|stuck) (?:by|in) (?:the |a )?(?:fire|smoke)",
    "(?:hay|es) (?:un )?(?:incendio|fuego)|se (?:esta )?(?:quema|quemando|incendia)\\w*",
  ),
  whole(
    "(?:smell|smells|smelling)(?: like| of)? gas|gas (?:smell|leaks?|leaking)(?! (?:repairs?|detect\\w*|test\\w*|plumb\\w*|inspect\\w*|locat\\w*|fix\\w*|services?))",
    "(?:carbon monoxide|co) (?:alarms?|detectors?) (?:is |are |keeps |s )?(?:go|going|went|beep\\w*|ring\\w*|sound\\w*)|power lines? (?:is |are )?(?:fell|down)",
  ),
  whole(
    `${SOMEBODY} (?:is |are |just |has |s |tries |trying to |was )*(?:breaking|broke|break|broken|trying to get|getting) in(?:to)?(?! (?:shape|touch))`,
    "(?:burglars?|intruders?|prowler|active shooter|shots fired|gunshots?|home invasion)(?! (?:alarms?|bars?|proof\\w*|detect\\w*|residue|deterren\\w*|training))",
    `(?:hitting|beating|attacking|choking|strangling|stabbing|robbing|raping|kidnapping|chasing|following|molesting|assaulting|threatening) ${ME}|stalking me`,
    `(?:he|she|husband|wife|boyfriend|girlfriend|dad|father|ex) (?:is |s |keeps |just )?(?:hurting|hit|hits|beats|beat|choked) (?:me|us|my (?:mom|son|daughter|kid|kids|baby))`,
    `(?<!\\b(?:that|which|wings|sauce|workout|bill|prices?) (?:\\w+ )?(?:will|would|could|might|to|gonna|ll) )(?:kill|shoot|stab) (?:me|us|him|her)|${SOMEBODY} (?:\\w+ )?(?:with|has) (?:a |an )?(?:gun|knife)|at (?:gun|knife) ?point`,
    `${SOMEBODY} (?:is |are |s )?(?:shooting|robbing)(?! (?:video|videos|photos?|pictures|a|hoops|pool|range|star|stars))`,
    "(?:broke|smashed|kicked|forced|climbed|came) (?:\\w+ ){0,5}(?:and |now )?(?:are|is|hes|theyre|they are|he is) (?:now |still )?(?:inside|in my (?:house|home|apartment|room|garage)|in the (?:house|home|building|kitchen))",
    `(?:${SOMEBODY}|stranger|strangers|they|he) (?:is |are |s )?(?:inside my|in my|trying (?:to open|to break|my)|banging on my|kicking (?:in )?my|at my|outside my) (?:\\w+ )?(?:house|home|apartment|garage|door|window|bedroom|backyard)(?: (?:right now|with a \\w+|and wont leave|trying \\w+))`,
    "(?:hear|heard|hearing|there are|theres) (?:\\w+ )?(?:gunshots?|gunfire|shooting|shots|an explosion|screams|screaming)(?! range)|(?:pulled|pointed|pointing|waving) (?:a |an |his |her )?(?:gun|knife)|(?:wont|will not|refuses to) let me (?:leave|go|out)|(?:im|i am) hiding (?:in|from|under)",
    "(?:im|i am|we are|he is|she is|hes|shes|is|are) being (?:attacked|robbed|followed|beaten|assaulted|raped|held|chased|kidnapped|abused)",
    "(?:been|got|getting|was|were|is|im) (?:just )?(?:raped|attacked|assaulted|shot|stabbed|robbed|mugged|kidnapped|run over|electrocuted)",
    "(?:me|nos) (?:esta |estan |quiere |quieren )?(?:pega|pegan|pegando|atacan|atacando|ataca|persigue|persiguen|matar|violaron|violo|robaron|robando)|(?:entro|entraron|entrando|metio|metieron) (?:alguien |un ladron )?(?:a|en) mi casa",
  ),
  whole(
    "chest pains?|heart attacks?(?! (?:grill|burgers?|cafe|survivors?|restaurant|sandwich))|(?:having|has|had|having a|think its) (?:a )?(?:strokes?|seizures?)|dolor (?:de|en el) pecho|duele (?:mucho )?el pecho|infarto|sobredosis",
    "(?:cant|cannot|can not|not|isnt|stopped|stops|hard to|trouble|no|arent) breath\\w*|no (?:puede |puedo |esta )?respira\\w*|se (?:esta )?(?:ahogando|ahoga|muriendo|muere|desangrando)",
    "turn(?:ing|ed) blue|(?:wont|will not|not|cant) wak(?:e|ing) (?:him |her |them )?up|(?:is|hes|shes|are|found|lying|knocked|fell) unconscious|unresponsive|passed out|(?:throat|tongue|face) (?:is |s )?(?:closing|swelling|swollen|drooping|numb)|anaphyla\\w+|slurr\\w+ (?:his |her )?(?:speech|words)",
    `${SOMEBODY} (?:is |just |has |are )*(?:collapsed|fainted|choking|drowning(?! in)|dying|not moving|having (?:a )?(?:contractions|seizures?))|${SOMEBODY} (?:\\w+ ){1,6}not moving`,
    "(?:hes|shes|he is|she is|baby is|is) not respond\\w*(?! to)|cant move (?:his|her|my) (?:\\w+ )?(?:arm|leg|side|face|body)|allergic reactions?(?! (?:test\\w*|doctors?|specialists?|clinic))",
    "(?<!gums? |gums are |radiator is )bleeding (?:badly|bad|a lot|heavily|out|everywhere|to death)|stop(?:s|ping)? bleeding|(?<!radiator |gum |nose )is bleeding",
    "(?:blood|bleeding) (?:is )?(?:everywhere|all over|gushing|spurting|wont stop|will not stop|doesnt stop)|(?:cut|sliced|chopped) (?:off )?(?:his|her|my) (?:\\w+ )?(?:finger|hand|arm|leg|foot|wrist)s?(?: off)?(?! (?:hair|nails?))|coughing up blood|vomiting blood|throwing up blood",
    "(?:fell|fallen) (?:off|down|from) (?:the |a |his |her )?(?:roof|ladder|stairs|balcony|window|cliff|bridge|tree)(?! (?:service|repair))|(?:hit|hurt) (?:his|her|my) head (?:\\w+ ){0,4}(?:cant|wont|not|unconscious|bleeding|passed|confused)|(?:cant|cannot) feel (?:his|her|my) (?:\\w+ )?(?:arm|leg|legs|side|face|body)",
    "(?:car|truck|suv|bus|van) (?:\\w+ )?(?:flipped|rolled|crashed|went (?:off|into))(?: over)?(?! (?:my|car) (?:insurance|repair))|(?:locked|left|stuck) in (?:a |the )?hot car|(?:face|lips|tongue|throat) (?:is |are )?(?:getting |all )?(?:swollen|swelling|blue|purple)|no pulse|(?:heart|he|she) (?:has |just )?stopped (?:beating|moving|responding)",
    "overdos\\w+(?! awareness)|took (?:too many|all (?:his|her|the)|a (?:whole )?bottle of) (?:\\w+ )?pills",
    `(?<!(?:dog|cat|puppy|kitten|pet) )(?:drank|drunk|ate|eaten|swallowed|ingested) (?:some |a |the |rat )?(?:bleach|poison|pills|batter(?:y|ies)|magnets?|detergent|antifreeze|drain cleaner|tide pods?)`,
    "fell (?:in|into) (?:the |a )?(?:pool|river|lake|water|well|ocean)|hit by (?:a |the )?(?:car|truck|bus|train)|(?:crash|accident|wreck|collision) (?:\\w+ ){0,5}(?:people are |someone is |is )?(?:hurt|injured|trapped|bleeding)",
    `${SOMEBODY} (?:is |are |s )?stuck (?:upstairs|inside|under)`,
    "(?:im|i am|is|are|people|we are) trapped|baby is coming(?! (?:in|next|soon|home|over|with|along|to))|(?:my|her) water broke|(?:im|shes|she is|wife is|gone) (?:in|into) labor",
  ),
  whole(
    "my (?:\\w+ )?(?:child|son|daughter|kid|toddler|baby|grandma|grandpa|mom|dad|wife|husband) (?:is |has been |went )missing(?! (?:a|an|his|her|some|two|the|out))|cant find my (?:\\w+ )?(?:child|son|daughter|kid|toddler|baby)",
    "(?:scream\\w*|yell\\w*|call\\w*|cry\\w*) for help|(?:need|needs|send|get) help (?:right now|now|quick\\w*|fast|immediately)|ayuden?me|auxilio|socorro",
  ),
];
const PET_HURT =
  /\b(?:dogs?|cats?|puppy|puppies|kittens?|pets?|horses?|rabbit|bunny|bird|hamster|guinea pig)(?: (?!(?:me|my|our|him|her|his|them|us|bit|bites|biting|attack\w*|a|person|kid|child|son|daughter|baby|man|woman)\b)\w+){0,4} (?:hit by (?:a |the )?(?:car|truck|bike|van|bus)|run over|ate|eaten|swallowed|drank|bleeding|choking|(?:having |has |had )?(?:a )?seizures?|collapsed|not breathing|(?:cant|isnt|stopped) breath\w*|dying|unresponsive|passed out|poisoned)\b(?: (?:some |a |the |rat )*(?:bleach|poison|pills|chocolate|batter\w+|antifreeze|detergent))?/g;
const LONG_AGO = whole("yesterday|last (?:night|week|weekend|month|year|summer|winter|spring|fall|time|mon|tues|wednes|thurs|fri|satur|sun)\\w*|(?:days|weeks?|months?|years?) ago|in (?:19|20)\\d\\d|used to|survivor");

const TRADES = any(`
  credit union|unions?|bank|museum|memorial|history|historical|foundation|associations?|league|club|local \\d+|fund|charity|auctions?|tickets?|ball|parade|raffle|bakery|do(?:ugh)?nuts?|coffee|cafe|tea|pizza|pizzeria|bbq|barbe\\w+|grill|pub|bar|brew\\w*
  tacos?|taqueria|subs|sushi|kitchen|restaurante?|diner|eatery|burgers?|bistro|saloon|wine|beer|ice cream|deli|street|avenue|training|trainers?|schools?|class(?:es)?|courses?|academies|lessons?|certifi\\w+|exams?|college|careers?|jobs?|recruit\\w*|hiring
  suppl(?:y|ies)|equipment|gear|uniforms?|badges?|patches|scanners?|radios?|lights?|kits?|signs?|exits?|stores?|shops?|outlet|surplus|exchange|rentals?|rent|part(?:y|ies)|events?|birthday|tours?|toys?|costumes?|models?|games?|comics?|movies?|books?|shirts?|squad|girls
  vets?|veterinar\\w+|pets?|animals?|dogs?|cats?|horse|restoration|remediation|cleaning|cleanup|repairs?|billing|bills?|invoices?|insurance|claims?|lawyers?|attorneys?|law|legal|landlord|contractors?|construction|remodel\\w*|plumb\\w*|electric\\w*|electricians?
  locksmiths?|roof\\w*|glass|glaziers?|windows?|tow|towing|roadside|dent\\w+|orthodont\\w+|lens(?:es)?|eye|optic\\w*|optomet\\w*|passports?|tvs?|television|detailing|cars?|auto|garage doors?|heating|hvac|furnace|tree|pest|doctor|clinic|rehab\\w*|survivors?|awareness
  walks?|runs?|ministry|consult\\w*|solutions|software|stories|songs?|bands?|concert|records?|posters?|apartments?|hotel|gifts?|funeral|pantry|shelter dogs?|transport(?:ation)?|barber\\w*|salon|nails?|spa|gym|wrestl\\w+|photo\\w*|printing|design\\w*|urgent care`);
const behind = (stops: string): RegExp => new RegExp(`^(?: (?!(?:near|at|in|by|is|are|because|there|please|now|someone|somebody|on|come|to${stops})\\b)\\S+){0,2} ${TRADES}\\b`);
const TRADE_BEHIND = behind("");
const TRADE_OF_ITS_OWN = behind("|the|a|my|our|his|her|with|of");
const TRADE_BEFORE = new RegExp(`\\b${TRADES}(?: (?:el|la|los|las|the|for|24|hour|and|non|specialists|specialty|care)){0,2} $`);
const TRADE = new RegExp(`\\b${TRADES}\\b`);
const TRADE_KINDS =
  /\b(?:bank|credit union|museum|veterinar\w+|veterinary care|pet|shopping|food and drink|arts and entertainment|education|college|insurance|legal|law firm|home service|lodging|real estate|charity|labor union|civic organization|outpatient care|dental|media service|security service|beauty|automotive|technical service|event|funeral|professional service|b2b service|sports and recreation|jail or prison)\b/;
const RESCUE_KINDS = /\b(?:police station|fire station|ambulance|ems service|emergency (?:room|department)|poison control|public safety service)\b/;

const ALONE =
  /^(?:911|999|er|e r|ems|emt|emergency|emergencies|fire|help|sos|choking|stroke|a stroke|drowning|poison|poisoned|poisoning|narcan|collapsed|unconscious|bleeding|murder|rape|ayuda|urgencias|carbon monoxide(?: alarms?| detectors?)?|er hospital|hospital er|(?:car|traffic|motorcycle|bike) (?:accident|crash|wreck))$/;
const NINE_ONE_ONE = /^(?:9[1il]{2}|9+1{2,}|99+1+)$/;
const DIGITS: Readonly<Record<string, string>> = { nine: "9", one: "1", eleven: "11", eight: "8", nueve: "9", uno: "1", once: "11", ocho: "8" };
const NOTHING_MORE: ReadonlySet<string> = new Set(
  `a an the my me i im we you us our it its is am are was were been be to of for on in at near by nearest closest here there theres now right just please pls plz call calling dial phone ring text get got need want find send had have having bad
  number operator operators dispatch dispatcher line hello hey quick quickly fast asap today tonight can could would someone somebody into llama llame llamen llamar al a la el un una por favor necesito con de`.split(/\s+/),
);
const LONG_ENOUGH = 5;
const URGENT = ["police", "sheriff", "ambulance", "emergency", "paramedic", "firefighter", "suicide"];
const OTHER_WORDS: ReadonlySet<string> = new Set(["policy", "emergence", "emergent"]);
const ONE_WORD: ReadonlyMap<string, string> = new Map([["firestation", "fire station"], ["firehouse", "firehouse"], ["ambulanse", "ambulance"], ["amblance", "ambulance"], ["emergancy", "emergency"], ["policemans", "policeman"]]);

/** @throws {never} */
function rightlyWritten(word: string): string {
  const known = ONE_WORD.get(word);
  if (known !== undefined || word.length < LONG_ENOUGH || OTHER_WORDS.has(word)) return known ?? word;
  return URGENT.find((right) => word !== `${right}s` && isOneLetterOff(word, right)) ?? word;
}

/** @throws {never} */
function digitsJoined(words: readonly string[]): readonly string[] {
  const joined: string[] = [];
  let run = "";
  const close = () => {
    if (run !== "") joined.push(NINE_ONE_ONE.test(run) ? "911" : run);
    run = "";
  };
  for (const word of words) {
    const digits = word.replace(/^(?:nine|one|eleven|eight|nueve|uno|once|ocho)+$/, (all) => all.replace(/nine|one|eleven|eight|nueve|uno|once|ocho/g, (each) => DIGITS[each] ?? each));
    if (/^\d$|^11$|^9\d$|^88$/.test(digits)) run += digits;
    else {
      close();
      joined.push(NINE_ONE_ONE.test(digits) ? "911" : digits);
    }
  }
  close();
  return joined;
}

/** @throws {never} */
function saysWithoutATrade(words: string, names: RegExp): boolean {
  return [...words.matchAll(names)].some(({ 0: found, index }) => !TRADE_BEHIND.test(words.slice(index + found.length)) && !TRADE_BEFORE.test(words.slice(0, index)));
}

/** @throws {never} */
function tells(words: string, what: RegExp): boolean {
  return [...words.matchAll(what)].some(({ 0: found, index }) => !TRADE_OF_ITS_OWN.test(words.slice(index + found.length)));
}

// spec/cloud/find.md, "Story: Find a business's number / Only ordinary American numbers are offered, never emergency, premium-rate or foreign ones"
/** @throws {never} */
export function isForEmergencies(name: string, kind = ""): boolean {
  const words = digitsJoined(tokensOf(name)).join(" ");
  if (saysWithoutATrade(words, OFFICES)) return true;
  const kinds = tokensOf(kind).join(" ");
  if (RESCUE_KINDS.test(kinds) && !/\bjail or prison\b/.test(kinds)) return !TRADE.test(words);
  return !TRADE_KINDS.test(kinds) && [HELPERS, CRISIS_LINES].some((names) => saysWithoutATrade(words, names));
}

// spec/cloud/find.md, "Story: Find a business's number / Who looks for help in an emergency is told at once to call 911, however it is written"
/** @throws {never} */
export function helpNeeded(text: string): Help | undefined {
  const words = digitsJoined(tokensOf(text)).map(rightlyWritten);
  const said = words.join(" ");
  const rest = new Set(words.filter((word) => !NOTHING_MORE.has(word) && word !== "1"));
  const only = [...rest].join(" ");
  if (/^(?:988|hopeless|kms)$/.test(only)) return "Crisis";
  if (only === "help" && companyNamedAlone(text)?.isAsked === true) return undefined;
  const isNow = said.search(LONG_AGO) < 0;
  const isAboutPeople = said.replace(PET_HURT, " ");
  if (!isNow && TRADE.test(said)) return undefined;
  if (isNow && tells(said, DESPAIR)) return "Crisis";
  if (ALONE.test(only) || (rest.has("911") && [...rest].every((word) => ALONE.test(word)))) return "Emergency";
  if (isNow && DANGER.some((danger) => tells(isAboutPeople, danger))) return "Emergency";
  if (saysWithoutATrade(said, CRISIS_LINES)) return "Crisis";
  return [OFFICES, HELPERS].some((names) => saysWithoutATrade(said, names)) ? "Emergency" : undefined;
}

/** @throws {never} */
export function says911(text: string): boolean {
  return digitsJoined(tokensOf(text)).includes("911");
}

/** @throws {never} */
export function maybeUrgent(text: string): boolean {
  const words = tokensOf(text).map(rightlyWritten);
  return says911(text) || (words.includes("emergency") && !TRADE.test(words.join(" ")));
}
