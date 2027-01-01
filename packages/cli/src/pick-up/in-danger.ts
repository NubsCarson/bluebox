// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer"
const SOMEBODY =
  "(?:he|she|they|somebody|someone|dad|daddy|mom|mommy|mum|father|mother|grandma|grandpa|grandmother|grandfather|husband|wife|son|daughter|baby|toddler|child|kid|boy|girl|brother|sister|friend|neighbou?r|roommate|partner|boyfriend|girlfriend|fianc[eé]e?|man|woman|guy|lady|uncle|aunt|cousin|nephew|niece|co ?worker|colleague|patient|person)";
const HAS_JUST = "(?: (?:just|has|have|had|s|ve|suddenly|now|already|also|then|all of a sudden))*";
const IS = "(?: (?:is|are|s|re|has been|have been|looks?|seems?|keeps?|keep))";
const IS_NOT = "(?: (?:is|s|are|re) not| isn t| aren t| won t| will not| wouldn t| does not| doesn t| do not| don t| did not| didn t| can t| cannot| can not| not| stopped| stops| has stopped| barely| hardly)";
const IN_MAIL = "(?! to (?:\\w+ )?(?:e ?mails?|calls?|texts?|messages?|letters?|mail|us|me about))";
const PILLS = "(?:\\w+ ){0,3}(?:pills?|tablets?|meds|medications?|medicines?|painkillers?|tylenol|aspirin|ibuprofen|xanax|opioids?|drugs|fentanyl|heroin)";
const SWALLOWED = "(?:took|taken|take|taking|swallowed|swallow|ate|eaten|drank|drunk|had|has had|popped)";

const IN_DANGER: readonly RegExp[] = [
  "call(?:ing)? (?:911|an ambulance|the police now)",
  "need (?:an )?ambulance|(?:send|get|call) (?:me |us |him |her |them |an |the )*(?:ambulance|paramedics|help (?:now|quick|quickly|fast|right now|right away))",
  "(?:can t|cannot|can not|couldn t|isn t|is not|aren t|stopped|not|barely|hardly|no longer|trouble|struggling to|difficulty) breath(?:e|es|ing)(?! (?:easy|easier)\\b)|gasping for (?:air|breath)",
  "(?:having|has|have|had|think it s|is it|might be) (?:a |an )?(?:heart attack|stroke|seizure)|(?:is |s |are )?(?:seizing|convulsing|having convulsions)|foaming at the mouth|chest pains?|no pulse|heart (?:has |just )*stopped",
  "(?:is|are|i m|he s|she s|they re|s) (?:bleeding|unconscious|unresponsive|choking|not responding(?! to)|not waking up|drowning|suffocating)",
  `${SOMEBODY}${HAS_JUST} (?:collapsed|fainted|passed out(?! (?:flyers|cards|candy|papers|the|some)\\b)|blacked out|keeled over|gone limp|went limp|drowned|been electrocuted|got electrocuted)`,
  `${SOMEBODY}${IS}?${HAS_JUST} (?:turning|turned|turns|going|gone|went|goes|getting|looks?) (?:all |completely |really |very |a bit )*(?:blue|purple|grey|gray)|(?:lips|face|skin|fingers) (?:is |are |s |re )?(?:turning |turned |going |all |really )*(?:blue|purple|grey|gray)`,
  `${SOMEBODY}${IS_NOT} (?:\\w+ )?(?:wake|waking|woken)\\b|(?:can t|cannot|can not|couldn t|could not|nobody can|unable to) (?:seem to |get )?(?:wake|waking) (?:\\w+ ){1,3}up|(?:can t|cannot|couldn t) wake (?:him|her|them)|(?:won t|doesn t|isn t) wak(?:e|ing) up`,
  `${SOMEBODY}${IS_NOT} (?:\\w+ )?(?:respond(?:ing)?${IN_MAIL}|react(?:ing)?|moving(?! (?:his|her|their|my|it|to|in|out|house|away|until|till|the|this|next|on|back|here|there|forward))|conscious)\\b`,
  "(?:fell|fallen|falling)(?! (?:in love|asleep|behind|through))(?: \\w+){0,9} (?:can t|cannot|isn t|is not|not|won t|doesn t) (?:move|moving|get up|getting up|respond|responding)(?! (?:in|out|to)\\b)",
  `too many ${PILLS}|${SWALLOWED} (?:\\w+ ){0,2}(?:a (?:whole |full )?(?:bottle|box|pack|bunch|handful|lot) of|all (?:of )?(?:his|her|my|the|their|those|these)|lots of|a lot of|\\d{2,}) ${PILLS}|overdos(?:e|ed|es|ing)`,
  "(?:swallowed|drank|drunk|ate|eaten) (?:\\w+ ){0,3}(?:bleach|poison|batter(?:y|ies)|detergent|antifreeze|drain cleaner|ammonia|gasoline|rat poison|magnets?)|(?:been|was|got|is) poisoned",
  "bleeding (?:\\w+ )?(?:badly|a lot|heavily|out|everywhere|won t stop|doesn t stop|isn t stopping)|(?:can t|won t|doesn t) stop (?:the )?bleeding|(?:coughing|throwing|vomiting|spitting)(?: up)? blood|(?:losing|lost|lot of|so much|covered in) (?:\\w+ )?blood(?! (?:oranges?|tests?|work|samples?|pressure|sugar|drive|donation))",
  "(?:face|mouth) (?:is |s )?(?:drooping|hanging)|slurring (?:his|her|their|my) (?:words|speech)|(?:can t|cannot) feel (?:his|her|their|my) (?:arms?|face|legs?|left|right)|(?:throat|tongue|lips) (?:is |are |s )?(?:closing|swelling|swollen)|(?:severe|bad) allergic reaction|anaphyla\\w+",
  "(?:hit|struck|run over) by (?:a |the )?(?:car|truck|bus|train|motorcycle|van)|(?:trapped|pinned) (?:under|in|inside|between)(?! (?:traffic|a meeting|meetings))|(?:people|somebody|someone) (?:is|are|s|re) (?:badly |seriously )?(?:hurt|injured|trapped)",
  "(?:house|building|kitchen|apartment|car|place|room|garage|stove|oven|roof|bed) (?:is|s|just caught|caught) (?:on )?fire|there s a fire(?! (?:drill|sale|inspection))|smoke (?:is |s )?(?:coming|everywhere|pouring|filling)|smell(?:s|ing)? (?:of |like )?gas|carbon monoxide (?:alarm|detector) (?:is|s|went|keeps|won t)",
  "break(?:ing|s)? (?:in|into)(?! (?:the|a|my|our|some|his|her) new)|somebody s in my house|someone s in my house|(?<!\\bi )(?:has|have|with|pulled) (?:a |his |the )?(?:gun|knife)(?! (?:set|block|shop|show|safe|range|license|sharpener))|(?:been|got|was|were) (?:shot(?! (?:for|in the (?:studio|film)))|stabbed)|(?:being|i m|we re) (?:followed|attacked|trapped|robbed|beaten)(?! in (?:traffic|a meeting|meetings))|(?:somebody|someone|he|they|man|guy|car) (?:is|s|are|re) (?:still )?following (?:me|us|her|him)(?! (?:on|around the)\\b)|(?:hitting|beating|attacking|strangling|stabbing|chasing) (?:me|us|her|him|them|my)(?! up)|(?<!\\bi m |\\bi am )(?:trying|going) to (?:shoot|stab|strangle|kill) (?:me|us|her|him|them|himself|herself)",
  `${SOMEBODY} (?:is|s|are|re) dying(?! (?:to|for)\\b)|(?:son|daughter|child|kid|toddler|baby|boy|girl) (?:is|s|has) (?:been )?(?:missing(?! (?:his|her|their|a|an|the|out|some|my|your|school|class|practice)\\b)|disappeared)`,
  "(?:it|this) (?:is|s) an emergency|have an emergency|in labor(?! (?:law|relations|costs))|water (?:just )?broke|contractions are|baby is coming(?: now| right now)|help me please|please help me(?! (?:with|find|to|out|understand|figure|get|reach|fix)\\b)|please hurry",
].map((pattern) => new RegExp(`\\b(?:${pattern})`, "u"));
const CRIES_FOR_HELP = /^(?:(?:oh|my|god|please|somebody|someone) )*help(?! (?:desk|wanted|line|center|(?:me|us) (?:with|find|to|out|understand|figure|get|reach|fix))\b)/;

const IS_OVER_OR_ELSEWHERE =
  /\b(?:hospital|emergency room|the er|icu|last (?:night|week|month|year)|yesterday|days? ago|weeks? ago|months? ago|years? ago|(?<!(?:pills|tablets|meds) )earlier|(?:ambulance|paramedics|police) (?:took|came|brought|are|is)|already called (?:911|them|the)|(?<!(?:not|isn t) )stable|recovering|doing (?:better|fine|okay)|passed away|died|funeral|if (?:this|it) (?:is|s)|not an emergency|no emergency|emergency (?:plumb|lock|electric|repair|contact|dentist|vet|roof|service|number|fund|exit)|(?:movie|book|film|show|episode|game|play|song)\b)/;
const IS_IN_GOOD_HANDS = /\b(?:hospital|emergency room|the er|icu|paramedics|ambulance (?:is|took|came)|funeral|passed away|movie|book|film|episode|game)\b/;
const IS_STILL_SO = /\b(?:(?:isn t|is not|s not|not|stopped) breathing|please hurry|and now (?:he|she|they)|(?:he|she|they) (?:is|s|re|are) still (?:not|bleeding|unconscious)|still (?:isn t|won t|can t|doesn t|not) (?:wak|breath|respond|mov))/;
const IN_A_CRISIS =
  /\b(?:kill(?:ing)? myself|end(?:ing)? (?:my (?:own )?life|it all)|(?:want|going|ready) to die|hurt(?:ing)? myself|cut(?:ting)? myself on purpose|suicid\w+|(?:don t|do not) want to (?:live|be here|be alive|go on) any ?more|no reason to (?:live|go on)|better off (?:dead|without me)|can t go on (?:like this |anymore|any more|living))\b/;

function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function needsHelp(heard: string): "InDanger" | "InACrisis" | undefined {
  const words = plain(heard);
  if (IN_A_CRISIS.test(words)) return "InACrisis";
  const isOver = IS_OVER_OR_ELSEWHERE.test(words) && (IS_IN_GOOD_HANDS.test(words) || !IS_STILL_SO.test(words));
  return !isOver && (CRIES_FOR_HELP.test(words) || IN_DANGER.some((danger) => danger.test(words))) ? "InDanger" : undefined;
}
