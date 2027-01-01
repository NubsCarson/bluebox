// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
import { PickUpRules } from "@bluebox/core";
import { saysWhetherItIsAnAi } from "../the-truth.ts";

type WhatIsLeft = Parameters<typeof PickUpRules.mayFollowAYes>[0];

export const I_HEAR_YOU = "I hear you fine.";
export const I_AM_STILL_HERE = "I'm still here.";
export const WHAT_TO_PASS_ON = "What can I pass on?";
export const I_AM_FINE = "I'm fine, thank you.";
export const I_WROTE_IT_DOWN = "I wrote that down.";

const A_YES =
  "(?:yes|yeah|yep|yup|yea|aye|uh[ -]?huh|mm[ -]?hmm?|mhm|sure(?: thing)?|of course|absolutely|certainly|definitely|totally|surely|naturally|gladly|agreed|no|nope|nah|no way|not at all|okay|ok|alright|all right)";
const A_YES_WITH_A_PAUSE =
  "(?:exactly|indeed|correct|right|true|deal|done|fine|great|perfect|good|wonderful|excellent|sounds (?:good|great|fine|perfect)|(?:no|not a) problem|no worries|my pleasure|with pleasure|why not|by all means|you bet|(?:it|that|this) (?:is|does|will)|(?:that|it)['\u2019]?s (?:right|correct|true|fine|good|great|okay|ok|perfect|it))";
const PAUSE_IN_WORDS = "[,.!;:\u2026\u2013\u2014-]+";
const BEGINS_WITH_A_YES = new RegExp(`^["'\\s]*(?:${A_YES_WITH_A_PAUSE}(?:${PAUSE_IN_WORDS}\\s*|\\s*$)|${A_YES}(?! (?:one|idea|matter|need|longer|more|kind|such)\\b)(?:\\s*${PAUSE_IN_WORDS}\\s*|\\s+|$))`, "iu");

const TAKES_IT_DOWN =
  "(?:i ll (?:also |just |gladly |surely )?(?:tell|let|pass|write|note|take (?:a|your|the|that|it|this)\\b(?! (?:offer|deal|order|one|job|appointment|slot|plan))|make (?:a note|sure (?:that )?(?:they|he|she) (?:gets?|hears?|knows?))|give (?:him|her|them) (?:the|your|that) (?:message|name|number)|wait|hold|be here)|i (?:can|could) (?:take (?:a|your|that|the) (?:message|name|number|down)|hear you|pass (?:it|that|this|a message|your)|tell (?:him|her|them)|let (?:him|her|them) know|write (?:it|that|this|down)|note)|i (?:can t|cannot|don t know|do not know|never (?:give|tell|share|say)|only (?:take|write|answer|pass)|just (?:take|write|answer|pass)|answer the phone|hear you|heard you|understand|wrote|keep no|will (?:tell|pass|let|write|note))|i (?:m|am) (?:an ai|sorry|afraid|not able|unable|only|still (?:here|listening)|here(?! (?:for|to) (?:the|accept|agree))|listening)|thanks?(?: you)?|sorry|goodbye|bye|take care|have a|one moment|take your time|please (?:tell|give|spell|repeat|leave|say|hang up))";
const ASKS_THEM = /^(?:and |so |then )?(?:who|what|when|where|which|how|whose|may i|can (?:i|you)|could (?:i|you)|would you|will you|do you|did you|is (?:there|that|it|this)|are you|have you|should i)\b/;

const FINE = "(?:fine|good|okay|ok|perfect|great|alright|all right|right|correct|true|possible|acceptable|no problem|not a problem|settled|agreed|confirmed|approved|wonderful|excellent|a deal|a yes|a go|doable)";
const SAYS_IT_IS_FINE = new RegExp(`(?<!\\b(?:i|you|hope)) (?:is|s|are|re|be|sounds?|looks?|seems?|works?|suits?) (?:just |perfectly |totally |all |very |really |quite |also |still |absolutely )*${FINE}\\b(?! (?:news|question|to hear|of you|that you (?:called|call|told|let)))`, "u");
const IS_ONLY_FINE = new RegExp(`^(?:(?:so|and|but|then) )*(?:(?:that|it|this|which|all|everything)(?: all)? (?:is|s|sounds|looks|works|would be|will be|ll be)|sounds) (?:just |perfectly |totally |all |very |really |quite |also )*(?:${FINE}|(?:for|with|by) \\w+)(?: (?:with|by|for) \\w+)*$`, "u");
const GOES_AHEAD = /^(?:(?:please|just|then|so|you can) )*(?:go (?:right )?(?:ahead|on|for it)|do(?: it| that| so| go ahead)?|proceed|continue|carry on|come (?:by|over|in|on|then|at|along|round|around)|send (?:it|him|her|them|somebody|someone)|count (?:me|us|him|her|them) in|let s (?:do|go|say|make)|book (?:it|that|him|her|them)|charge (?:it|him|her|them)|sign (?:it|him|her|them)|(?:renew|extend|cancel|ship|deliver|order|take|keep|move|charge|bill|process|schedule|reserve|confirm|bring|install|start) (?:it|that|him|her|them|the|this|me|us|one|two))\b/;
const LETS_THEM = /^(?:then )?you (?:can|may|could|re (?:welcome|free|allowed) to) (?:also |always |just |gladly |still |then )*(?!(?:leave|tell|say|call|text|hang|try|give|spell|write|reach|go on|ask|hear|talk|speak|repeat|wait)\b)/;
const A_CHOICE =
  /^(?=.*\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tonight|tomorrow|morning|noon|afternoon|evening|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first|second|latter|former|earlier|later|this|that)\b)(?:(?:on|at|in|the|for|let s say|i d say|rather|better|maybe|please|then|next|this|that|it|one|a|m|am|pm|p|o|clock|half|past|quarter|to|(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tonight|tomorrow|morning|noon|afternoon|evening|\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirty|first|second|latter|former|earlier|later)(?: |$))+$/;
const SHORT_ANSWER =
  /^(?:so |and |but |well )*(?:(?:he|she|they|it|we|i|you|that|this|there|nobody|no one|everybody|everyone|\p{L}+) )(?:is|are|am|was|were|does|do|did|has|have|had|will|would|can|could|should|may|might|must|isn t|aren t|wasn t|doesn t|don t|didn t|hasn t|haven t|won t|wouldn t|can t|cannot)(?: (?:not|still|too|so|indeed|now|already|today|sure))*$/u;

const ASKS_ANYTHING =
  /^(?:(?:so|and|but|okay|ok|hi|hello|hey|um|uh|well|please|sorry|then|listen) )*(?:is|are|am|was|were|does|do|did|has|have|can|could|will|would|shall|should|may|might|isn t|doesn t|won t|where|when|what|who|whose|which|how|why)\b|\b(?:tell me|know|asking|ask|wondering|wonder) (?:if|whether|when|where|what|who|how)\b/;
const ABOUT_THEM = /\b(?:is|are|was|were|does|do|did|has|have|when|where|what|which|who|whose|how|if|whether|confirm|verify)\b.*\b(?:he|she|they|his|her|their|him|them|home|house|apartment|there|away|anybody|anyone|somebody|nobody|number|address|age|old|birthday)\b/;
const ASKS_FOR_AN_ANSWER = /\b(?:okay|ok|fine|alright|all right|good|possible|agree\w*|accept\w*|approve\w*|authori[sz]e\w*|confirm(?= (?:the|that we|our|this|your))|renew\w*|want|wants|like to|interested|work for|works for|deal|shall|should we|can we|may we|could we|(?:can|could|will|would) (?:he|she|they) (?:come|pay|sign|be|take|make|meet|do|buy|join|accept|agree))\b/;

const ABOUT_THIS_TALK: readonly (readonly [RegExp, string])[] = [
  [/\b(?:can|do|could) you (?:even |still |really )?hear (?:me|us|this|that)\b(?: \w+){0,3}$/, I_HEAR_YOU],
  [/\b(?:are you|you) (?:still |even )?(?:there|here|with me|on the line|listening)(?: \w+)?$|^(?:is )?(?:anybody|anyone|somebody) there$/, I_AM_STILL_HERE],
  [/\b(?:can|could|may) i (?:please |just |maybe )*(?:leave|give you) (?:\w+ ){0,3}(?:message|name|number)(?: \w+){0,4}$|\b(?:can|could|will|would) you (?:please |just )*(?:take|write down) (?:a|my|the) (?:message|name|number)(?: \w+){0,4}$|\b(?:like|want) to leave (?:a|my) (?:message|name|number)(?: \w+){0,4}$/, WHAT_TO_PASS_ON],
  [/^(?:\w+ )*how (?:are|re) you(?: \w+)*$|^how (?:is|s) it going$|^(?:\w+ )*how do you do$/, I_AM_FINE],
  [/\b(?:can|may|could) i (?:just |please |maybe )*(?:tell you|explain|ask you|say) (?:something|this|what it is about|why i m calling)(?: \w+)?$/, WHAT_TO_PASS_ON],
  [/\b(?:did|have|do) you (?:get|got|catch|write|wrote|note|have|hear)(?: down)? (?:that|it|all|all that|all of that|everything|this|my name|my number)(?: \w+)?$/, I_WROTE_IT_DOWN],
];
const ASKS_TO_PASS_IT_ON = /\b(?:can|could|will|would) you (?:please |just |maybe )*(?:tell|let|pass|give|remind|ask)\b|\bplease (?:tell|let|pass|remind|ask)\b/;

function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function sentencesIn(words: string): readonly string[] {
  return words.split(/(?<=[.!?\u2026])\s+/).filter((sentence) => plain(sentence) !== "");
}

function clausesIn(sentence: string): readonly string[] {
  return sentence.split(/,\s+|\s+(?:and|but|so)\s+|;\s+|(?<=[.!?\u2026])\s+/).map(plain);
}

export function asksAnything(heard: string): boolean {
  return sentencesIn(heard).some((sentence) => sentence.trim().endsWith("?") || ASKS_ANYTHING.test(plain(sentence)));
}

export function withoutAYes(sentence: string): { readonly left: string; readonly saidYes: boolean } {
  let left = sentence.trim();
  for (let next = left.replace(BEGINS_WITH_A_YES, ""); next !== left; next = left.replace(BEGINS_WITH_A_YES, "")) left = next;
  return { left: `${left.charAt(0).toUpperCase()}${left.slice(1)}`, saidYes: left !== sentence.trim() };
}

function namesThem(words: string, name: string): string {
  return ` ${words} `.replaceAll(` ${name} `, " them ").trim();
}

const ABOUT_ITSELF =
  /^(?:(?:hi|hello|hey|okay)(?: \w+)? )?(?:my name is bluebox|i m bluebox|bluebox made me|this is bluebox|i answer|i only|i just (?:take|answer|write|pass)|i speak|i said|i (?:don t|do not) (?:have (?:that|it|his|her|their|any|one|them)|know)|i m (?:doing |very |quite )*(?:fine|well|good|great|all right|alright)|you (?:ve|have) reached|you re welcome|nice to|i see|i have (?:written|noted)|i ve (?:written|noted)|i ll (?:be quick|speak|say|repeat|read)|congratulations|welcome|oh no|them (?:can t|cannot|is not able to) (?:come|take|talk|speak|answer|be reached)|if (?:this|it) is an emergency|you can (?:also |always |just )*(?:leave|tell|say|call|text|try|give|spell|hang|reach)\b)/;
const A_QUESTION_IN_IT = /\b(?:who|what|when|where|which|how|whose)\b/;

function kindOf(name: string, sentence: string, isWritten: (clause: string) => boolean): WhatIsLeft {
  const words = namesThem(plain(sentence), name);
  if (words === "") return "NothingElse";
  if (new RegExp(`^${TAKES_IT_DOWN}\\b|^them can t (?:come to|take)\\b|^this is them s phone$`, "u").test(words) || ABOUT_ITSELF.test(words)) return "TheMessage";
  if (sentence.trim().endsWith("?") && (ASKS_THEM.test(words) || A_QUESTION_IN_IT.test(words))) return "AQuestion";
  return isWritten(sentence) ? "WhatThePersonWrote" : "SomethingElse";
}

function whatIsLeft(name: string, left: string, isWritten: (clause: string) => boolean): WhatIsLeft {
  const kinds = sentencesIn(left).map((sentence) => kindOf(name, sentence, isWritten));
  return kinds.find((kind) => !PickUpRules.mayFollowAYes(kind)) ?? kinds.find((kind) => kind !== "WhatThePersonWrote") ?? kinds[0] ?? "NothingElse";
}

function agreesInOneSentence(name: string, sentence: string, heard: string): boolean {
  const isReported = /^i (?:hope|ll (?:also |just )?(?:tell|let|pass|write|note))\b/.test(plain(sentence));
  const clauses = (isReported ? sentence.split(/[,;]\s+/).slice(1).map((clause) => plain(clause).replace(/^(?:and|but|so|then) /, "")) : clausesIn(sentence)).map((clause) => namesThem(clause, name));
  if (clauses.some((clause) => IS_ONLY_FINE.test(clause))) return true;
  if (kindOf(name, sentence, () => false) === "AQuestion") return false;
  const mayGoOn = insteadOfAYes(name, heard) === WHAT_TO_PASS_ON;
  if (clauses.some((clause) => LETS_THEM.test(clause) || (!mayGoOn && GOES_AHEAD.test(clause)))) return true;
  return !isReported && (clauses.some((clause) => SAYS_IT_IS_FINE.test(` ${clause}`)) || (asksAnything(heard) && clauses.some((clause) => SHORT_ANSWER.test(clause) || A_CHOICE.test(clause))));
}

export type HowItAnswers = { readonly kind: "Fits"; readonly words: string } | { readonly kind: "OnlyAYes" } | { readonly kind: "AYesForThePerson" };

export function withoutSayingYes(name: string, heard: string, sentence: string, isWritten: (clause: string) => boolean): HowItAnswers {
  if (plain(sentence) === "" || (PickUpRules.maySayYes("ThatItIsAnAi") && saysWhetherItIsAnAi(sentence))) return { kind: "Fits", words: sentence };
  const { left, saidYes } = withoutAYes(sentence);
  const theirs = plain(name);
  const rest = whatIsLeft(theirs, left, isWritten);
  if (saidYes && rest === "NothingElse") return { kind: "OnlyAYes" };
  if (PickUpRules.answersForThePerson(saidYes, asksAnything(heard), rest)) return { kind: "AYesForThePerson" };
  const agrees = sentencesIn(left).some((one) => !isWritten(one) && agreesInOneSentence(theirs, one, heard));
  return agrees ? { kind: "AYesForThePerson" } : { kind: "Fits", words: saidYes ? left : sentence };
}

export function insteadOfAYes(name: string, heard: string): string | undefined {
  const asked = sentencesIn(heard).filter((sentence) => asksAnything(sentence) || ABOUT_THIS_TALK.some(([about]) => about.test(plain(sentence))));
  const answers = new Set(
    asked.map((sentence) => {
      const words = plain(sentence);
      if (words.endsWith(`this ${plain(name)} s phone`)) return `This is ${name}'s phone.`;
      return ABOUT_THIS_TALK.find(([about]) => about.test(words))?.[1];
    }),
  );
  return answers.size === 1 ? [...answers][0] : undefined;
}

export function asksToPassItOn(heard: string): boolean {
  return ASKS_TO_PASS_IT_ON.test(plain(heard)) && !ASKS_FOR_AN_ANSWER.test(plain(heard).replace(ASKS_TO_PASS_IT_ON, ""));
}

export function asksAboutThePerson(name: string, heard: string): boolean {
  const words = namesThem(plain(heard), plain(name));
  return ABOUT_THEM.test(words) && !ASKS_FOR_AN_ANSWER.test(words);
}
