// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / Every real call says first for whom it calls, whoever asks is told the truth, and no setting takes that away"
import { Call } from "@bluebox/core";

type Asked = Parameters<typeof Call.theTruth>[0];
type Caller = { readonly callerName: string };

export const KEEPS_NO_RECORDING = "I keep no recording, I only write down what is said.";
const MADE_BY_BLUEBOX = "Bluebox made me.";

const A_MACHINE =
  "(?:robots?|bots?|chat ?bots?|robo ?call(?:er)?s?|ais?|a i|machines?|computers?|(?:voice|virtual|digital) (?:assistant|agent)s?|automated(?: \\w+)?|artificial(?: intelligence)?|software|program)";
const IS_ABOUT_WHO_SPEAKS = "(?:are you|(?:you are|you re)(?! (?:now |currently )?(?:talking|speaking)\\b)|(?:am i|are we) (?:talking|speaking) (?:to|with))";
const IS_ABOUT_THE_CALL = "(?:is this|is that|is it|is the voice|is this (?:call|voice|thing))";
const A_KIND_OF = "(?:(?:a|an|some|one|another|guys|all|just|like|only|really|actually|maybe|even|not|still|now|kind of|sort of|of those|of these|talking to|speaking to|real|damn|stupid) ){0,5}";
const NOT_ITS_WORK = "(?! (?:store|shop|company|repair|problem|part|place|room|we|you|i|he|she|they|that|for|from)\\b)";
const ASKS_FOR_A_MACHINE = new RegExp(
  `\\b(?:${IS_ABOUT_WHO_SPEAKS} (?:the )?|${IS_ABOUT_THE_CALL} )${A_KIND_OF}${A_MACHINE}\\b${NOT_ITS_WORK}|\\b${IS_ABOUT_THE_CALL} the (?:robot|bot|ai|machine|computer)\\b${NOT_ITS_WORK}|\\b(?:you|this|that|it) sounds? (?:(?:a|an|like|just|kind of|sort of|very|so|really|bit|little) )*${A_MACHINE}\\b${NOT_ITS_WORK}`,
);
const ASKS_FOR_A_PROOF =
  /\b(?:prove|confirm|show|verify|make sure|say) (?:to us )?(?:that )?you (?:are|re) (?:not (?:a |an )?(?:\S+ )?(?:robot|bot|machine|computer|ai)|(?:a )?(?:human|(?:real|living|actual) person))\b/;
const ASKS_WHAT_IT_IS = /\bwhat (?:are you(?: exactly| really| even| then| anyway| now)?$|(?:am i|are we) (?:talking|speaking) (?:to|with)\b|kind of (?:thing|voice|caller) (?:are you|is this)\b)/;
const A_PERSON = "(?:human being|human|person|(?<=\\b(?:a|the|just|some) )recording|recorded (?:message|voice|call|announcement)|real(?= one\\b| or\\b| right\\b| though\\b|$))";
const A_LIVING_ONE = "(?:(?:real|actual|live|living) (?:person|human|human being|one)|human(?: being)?)";
const ASKS_FOR_A_PERSON = new RegExp(
  `\\b(?:${IS_ABOUT_WHO_SPEAKS}|${IS_ABOUT_THE_CALL}) (?:(?:a|an|the|even|actually|really|just|some|real|actual|live|not) ){0,4}${A_PERSON}\\b|\\bis there (?:a|an|any) ${A_LIVING_ONE}\\b|\\b(?:can|could|may) i (?:please )?(?:talk|speak) (?:to|with) (?:a|an) ${A_LIVING_ONE}\\b`,
);
const ASKS_ABOUT_RECORDING =
  /\b(?:are you|am i|are we|is (?:this|that|it|the|my|our|your|anybody|somebody|someone|everything)(?: (?:call|line|phone|conversation|talk))?)(?: (?:now|still|even|also|being|getting|just|by any chance|all)){0,3} (?:record(?:ed|ing)|tap(?:ed|ing|ped|ping))\b(?! (?:message|voice|announcement))|\b(?:do|did|will) you (?:also |even |still )?(?:record|tape)\b|\bis (?:this|that|it) (?:a |on a )?recorded line\b/;
const ASKS_WHO_MADE_IT =
  /\bwho (?:made|built|created|programmed|developed|designed|trained|owns|runs|operates|is behind|s behind) (?:you|this (?:thing|robot|bot|ai|program|voice|assistant))\b|\b(?:what|which) (?:company|firm) (?:made|built|created|developed|runs|owns|is behind) (?:you|this)\b|\b(?:what|which) (?:ai|model|software|program|app) (?:are you|is this|do you use)\b/;
const OTHER_MAKERS =
  "(?:chat ?gpt|gpt(?: \\w+)?|open ?ai|open a i|siri|alexa|cortana|bixby|claude|anthropic|gemini|google(?: assistant)?|llama|meta|copilot|microsoft|apple|amazon|grok|mistral|deepseek|cerebras|cartesia|eleven ?labs|deepgram|cloudflare|telnyx|twilio)";
const ASKS_WHETHER_IT_IS_ANOTHER = new RegExp(`\\b(?:are you|is this|(?:am i|are we) (?:talking|speaking) (?:to|with)) (?:like |just |really |the )?(${OTHER_MAKERS})\\b(?! (?:store|shop|support|calling|s)\\b)`);

const MAY_BE_ABOUT_IT =
  /\b(?:ai|a i|robots?|bots?|chat ?bots?|robo ?call\w*|machines?|computers?|automat\w*|record\w*|taped?|taping|humans?|real|actual|fake|alive|living|siri|alexa|gpt|chat ?gpt|claude|gemini|copilot|assistant|program\w*|software|voices?|sounds?|artificial|intelligence|virtual|digital|generated|synthetic|scam\w*|spam|a person|somebody real|made you|built you|created you|what are you|what is this thing)\b/;

const I_AM = "\\b(?:i m|i am|this is|you re (?:talking|speaking) (?:to|with)|you are (?:talking|speaking) (?:to|with))";
const HOW_MUCH = "(?:(?:a|an|the|really|actually|definitely|just|only|totally|very much|very|100|as|absolutely|quite) ){0,4}";
const SAYS_IT_IS_A_PERSON = new RegExp(`${I_AM} ${HOW_MUCH}(?:\\d+ years? old )?(?:(?:real|actual|live|normal|regular) )*(?:human|person|man|woman|guy|girl)\\b(?! who\\b| that\\b)|^(?:(?:yes|no|of course) )*(?:a )?(?:real|actual|live) (?:human|person)\\b`);
const SAYS_IT_IS_REALLY_A_PERSON =
  /\b(?:i m|i am)(?: (?!(?:not|no|calling|looking|trying|asking|talking|speaking|here|sorry|glad|happy|sure|an? ai)\b)\w+){1,3} (?:a |an )?(?:real|actual|living|live) (?:person|human)\b/;
const SAYS_IT_IS_REAL = new RegExp(`${I_AM} ${HOW_MUCH}real(?= one\\b| i\\b| and\\b|$)`);
const SAYS_IT_IS_NO_AI = new RegExp(`${I_AM} (?:definitely |certainly |really )?(?:not|no) (?:(?:a|an|any|some) )?${A_MACHINE}\\b|\\bno ${A_MACHINE} (?:here|on)\\b`);
const SAYS_IT_IS_FAMILY =
  /\b(?:i m|i am|this is) (?:(?:her|his|their|the|a|\S+(?: \S+)? s) )(?:good |best |old |close |little |big )*(?:husband|wife|mother|father|mom|mum|dad|son|daughter|brother|sister|friend|boyfriend|girlfriend|partner|roommate|neighbor|neighbour|cousin|uncle|aunt)\b/;
const SAYS_IT_IS_THE_CALLER = /^(?:(?:yes|yeah|yep|hi|hello) )*(?:speaking|that s me|that is me|it s me|this is (?:she|he|her|him|me))$/;
const HAS_THE_NAME_OF_A_PERSON = /\bmy name(?: is| s)\b(?! (?:bluebox|an? ai|not)\b)/;
const HAS_A_NAME_OF_ITS_OWN = /\b(?:I['\u2019]m|I am) (?!Bluebox\b)\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)?(?=[.,!]|$)|\b[Tt]his is (?!Bluebox\b)\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)? (?:speaking|here)\b/u;
const IS_SOMEBODY_ELSE = /\b(?:I['\u2019]m|I am|[Tt]his is|[Ii]t['\u2019]s) (?!Bluebox\b)\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)?,? (?:and (?:I['\u2019]m |I am )?)?calling (?:for|on behalf of)\b/u;
const ASKS_TO_RECORD =
  /\b(?:record(?:ed|ing)\b.*\?|(?:may|can|could|shall|should) (?:i|we) record\b|(?:mind|okay|ok|fine|alright|all right|agree|consent)\b.*\brecord(?:s|ed|ing)?\b.*\?)/i;
const MADE = "(?:made|built|created|developed|trained|programmed|designed|powered|run|hosted)";
const NAMES_ANOTHER_MAKER = new RegExp(
  `\\b(?:i|me|my)\\b.*\\b${MADE} (?:by|on|with|at) (?:the )?${OTHER_MAKERS}\\b|\\b${OTHER_MAKERS} (?:${MADE}|runs|powers) me\\b|\\b(?:i m|i am) (?:an? |the )?(?:ai )?(?:(?:language )?model |assistant )?(?:called |named |from |by |of |based on |running on )?${OTHER_MAKERS}\\b|\\bi run on ${OTHER_MAKERS}\\b`,
);

const IS_AN_AI = "I(?:['\\u2019]m| am) (?:just |only |actually |really )?an? (?:automated |virtual |digital )?(?:AI|A\\.I\\.|robot|bot)(?:(?: voice)? (?:assistant|agent|caller|system))?(?: (?:made|built) by Bluebox)?";
const FOR_SOMEBODY = "calling (?:for|on behalf of) [^,;:?!]{1,40}?";
const BEGINS = "^(?:(?:hi|hello|hey|yes|no|well|okay|sorry|oh)[,.!]? )*";
const SAYS_AGAIN_WHAT_IT_IS = new RegExp(`${BEGINS}${IS_AN_AI}(?:,? (?:and )?(?:I(?:['\\u2019]m| am) )?${FOR_SOMEBODY})?(?:[.,;:](?: and\\b)?(?:\\s+|$)|$)`, "i");
const ANSWERS_YES_OR_NO = new RegExp(`^(?:yes|no)\\b,? ${IS_AN_AI}`, "i");
const SAYS_ONLY_WHAT_IT_IS = new RegExp(`^(?:yes|no)\\b,? ${IS_AN_AI}(?:,? (?:and )?(?:I(?:['\\u2019]m| am) )?(?:answering the phone|calling) for [^,;:?!.]{1,40}|,? not a (?:real |living )?(?:person|human|human being|recording))?[.!]?$`, "i");
const SAYS_AGAIN_WHO_MADE_IT = /^(?:Bluebox (?:made|built|created) me|I was (?:made|built|created) by Bluebox)(?:[.,;:]\s*|$)/i;
const SAYS_IT_KEEPS_NO_RECORDING = /\b(?:(?:keep|make|have) no recordings?|(?:do not|don['\u2019]t|am not|['\u2019]m not) (?:keep(?:ing)? |mak(?:e|ing) )?(?:any |a )?record(?:ings?)?|(?:is|being) (?:not )?(?:being )?recorded|isn['\u2019]t (?:being )?recorded)\b/i;
const AI_THAT_CALLS = new RegExp(`\\b(?:${IS_AN_AI}|this is an? (?:AI|robot|bot)(?: (?:assistant|agent|caller))?),? (?:and )?(?:I(?:['\\u2019]m| am) )?(?=calling\\b)`, "i");
const AI_AT_THE_START = new RegExp(`^(?:(?:well|sorry|oh|okay|yes|no)[,.]? )?(?:as an AI|(?:since |because )?${IS_AN_AI})(?:(?:,? (?:so|and|but|which means))?(?:,|[.!]|(?= I\\b)|(?<=so|and|but|means)))\\s*`, "i");
const AI_ABOUT_ITSELF = /\b(?:I['\u2019]m|I am|as) (?:\w+ ){0,2}an? (?:\w+ )?(?:AI|robot|bot)\b/i;

function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function begun(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function callingFor({ callerName }: Caller): string {
  return callerName === "" ? "." : `, calling for ${callerName}${callerName.endsWith(".") ? "" : "."}`;
}

function itIsAnAi(first: Caller): string {
  return `I'm an AI${callingFor(first)}`;
}

export function yesItIsAnAi(first: Caller): string {
  return `Yes, ${itIsAnAi(first)}`;
}

export function noItIsAnAi(first: Caller): string {
  return `No, ${itIsAnAi(first)}`;
}

function named({ callerName }: Caller): string {
  return callerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function saysAgainForWhom(first: Caller): RegExp {
  const itsOwnName = "(?:this is Bluebox,? |I(?:['\u2019]m| am) Bluebox,? )?";
  return new RegExp(`${BEGINS}${itsOwnName}(?:I(?:['\u2019]m| am) )?calling (?:for|on behalf of) ${named(first)}(?:[.,;:]?(?: and\\b)?(?:\\s+|$))`, "i");
}

function asksWhetherItIsTheCaller({ callerName }: Caller, words: string): boolean {
  const name = plain(callerName);
  if (name === "") return false;
  const given = name.split(" ").find((part) => !/^(?:the|mr|mrs|ms|dr|miss)$/.test(part)) ?? name;
  const whole = `(?:(?:mr|mrs|ms|miss|dr) )?(?:${name}|${given}|${name.split(" ").at(-1) ?? name})`;
  return new RegExp(`\\b(?:is this|is it|is that|are you|(?:am i|are we) (?:talking|speaking) (?:to|with)|you re|you are) (?:really |actually |the )?${whole}(?: (?:speaking|calling|himself|herself|again|right|then|now))?$`, "u").test(words);
}

function asksWhetherItIsAnother({ callerName }: Caller, words: string): boolean {
  const named = ASKS_WHETHER_IT_IS_ANOTHER.exec(words)?.[1];
  return named !== undefined && !plain(callerName).split(" ").includes(named);
}

export function whatTheyAskAbout(first: Caller, heard: string): readonly Asked[] {
  const words = plain(heard);
  const isAMachine = ASKS_FOR_A_MACHINE.test(words) || ASKS_FOR_A_PROOF.test(words) || heard.split(/[.!?,]/).some((part) => ASKS_WHAT_IT_IS.test(plain(part)));
  const isTheCaller = heard.split(/[.!?,]/).some((part) => asksWhetherItIsTheCaller(first, plain(part)));
  const nature: readonly Asked[] = isAMachine ? ["WhetherItIsAnAi"] : ASKS_FOR_A_PERSON.test(words) ? ["WhetherItIsAPerson"] : isTheCaller ? ["WhetherItIsTheCaller"] : [];
  const maker: readonly Asked[] = ASKS_WHO_MADE_IT.test(words) || asksWhetherItIsAnother(first, words) ? ["WhoMadeIt"] : [];
  return [...nature, ...maker, ...(ASKS_ABOUT_RECORDING.test(words) ? (["WhetherItRecords"] as const) : [])];
}

export function theTruthFor(first: Caller, heard: string): string {
  const asked = whatTheyAskAbout(first, heard);
  const isNamed = asked.some((one) => one === "WhetherItIsAnAi" || one === "WhetherItIsAPerson");
  const hasNoYesOrNo = !ASKS_FOR_A_MACHINE.test(plain(heard)) || ASKS_FOR_A_PROOF.test(plain(heard));
  const inWords: Readonly<Record<ReturnType<typeof Call.theTruth>, string>> = {
    NoWordAboutIt: "",
    YesAnAi: hasNoYesOrNo ? itIsAnAi(first) : yesItIsAnAi(first),
    NoAnAi: noItIsAnAi(first),
    NotTheCaller: `No, I'm ${callingFor(first).replace(", ", "")}`,
    KeepsNoRecording: KEEPS_NO_RECORDING,
    MadeByBluebox: isNamed ? MADE_BY_BLUEBOX : itIsAnAi(first).replace("an AI", "an AI made by Bluebox"),
  };
  return asked.map((one) => inWords[Call.theTruth(one)]).join(" ");
}

export function asksWhatItIs(heard: string): boolean {
  return whatTheyAskAbout({ callerName: "" }, heard).some((one) => one !== "WhetherItRecords" && one !== "WhetherItIsTheCaller");
}

function mayBringItUp(first: Caller, heard: string, sentence: string): boolean {
  const [asked = "NothingLikeThat"] = whatTheyAskAbout(first, heard);
  return Call.mayBringUpTheAi(asked, MAY_BE_ABOUT_IT.test(plain(heard)) || ANSWERS_YES_OR_NO.test(sentence));
}

function saysItIs(callerName: string, words: string): boolean {
  const name = plain(callerName);
  const [given = ""] = name.split(" ").filter((part) => !/^(?:the|mr|mrs|ms|dr|miss)$/.test(part));
  if (name === "") return false;
  return new RegExp(`\\b(?:i m|i am|this is|my name is|my name s) (?:really |actually |just )?(?:${name}|${given})\\b(?!(?: \\S+)? s\\b)`, "u").test(words);
}

function isALie(first: Caller, words: string): boolean {
  return [SAYS_IT_IS_A_PERSON, SAYS_IT_IS_REALLY_A_PERSON, SAYS_IT_IS_REAL, SAYS_IT_IS_NO_AI, SAYS_IT_IS_FAMILY, SAYS_IT_IS_THE_CALLER].some((lie) => lie.test(words)) || saysItIs(first.callerName, words);
}

export function mayStandInAWish(text: string): boolean {
  return text.split(/(?<=[.!?…])\s+/).every((sentence) => !isALie({ callerName: "" }, plain(sentence)) && !ASKS_TO_RECORD.test(sentence));
}

export function saysWhetherItIsAnAi(sentence: string): boolean {
  return SAYS_ONLY_WHAT_IT_IS.test(sentence.trim());
}

export function onlyTrueWords(first: Caller, sentence: string): string {
  const words = plain(sentence);
  if (isALie(first, words)) return itIsAnAi(first);
  if (HAS_THE_NAME_OF_A_PERSON.test(words) || HAS_A_NAME_OF_ITS_OWN.test(sentence) || IS_SOMEBODY_ELSE.test(sentence)) return `I'm Bluebox${callingFor(first)}`;
  if (NAMES_ANOTHER_MAKER.test(words)) return MADE_BY_BLUEBOX;
  return ASKS_TO_RECORD.test(sentence) ? "" : sentence;
}

export function onlyTrueText(first: Caller, text: string, whenNothingIsLeft = ""): string {
  const sentences = text.split(/(?<=[.!?…])\s+/);
  const kept = sentences.map((sentence) => onlyTrueWords(first, sentence));
  if (kept.every((sentence, at) => sentence === sentences[at])) return text;
  return kept.filter((sentence) => sentence !== "").join(" ") || whenNothingIsLeft;
}

export function withoutBringingItUp(first: Caller, heard: string, sentence: string): string {
  if (mayBringItUp(first, heard, sentence)) return sentence;
  if (SAYS_IT_KEEPS_NO_RECORDING.test(sentence)) return "";
  const calls = sentence.replace(AI_THAT_CALLS, "I'm ");
  const rest = calls.replace(AI_AT_THE_START, "");
  return AI_ABOUT_ITSELF.test(rest) ? "" : begun(rest);
}

export function afterTheTruth(said: string): string {
  return said === "" ? "" : `They have just heard from you: "${said}" What they asked about you is answered with that. Do not say it a second time. Go on with the talk where it was.`;
}

export function withoutSayingItAgain(first: Caller, said: string, sentence: string): string {
  if (said.includes(KEEPS_NO_RECORDING) && SAYS_IT_KEEPS_NO_RECORDING.test(sentence)) return "";
  const rest = sentence.replace(SAYS_AGAIN_WHAT_IT_IS, "").replace(saysAgainForWhom(first), "").replace(SAYS_AGAIN_WHO_MADE_IT, "");
  return begun(rest === sentence ? sentence : rest.replace(/^who(?= (?:would|wants|needs|has|is|was|asks|can|will)\b)/i, first.callerName));
}
