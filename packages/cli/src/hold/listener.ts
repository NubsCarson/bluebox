// spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { createEars, type Hear, type Listen, type Turn } from "./ears.ts";
import { Hold } from "./rules.ts";
import { MS_A_STEP } from "./sound.ts";
import { createUsualSound } from "./usual.ts";
import { createLineWatch } from "./watch.ts";
import { isShort, putsOnHold } from "./words.ts";

const SOFTER_THAN_THE_PERSON = 7;
const SOFTER_THAN_ANYBODY = 35;
const STEPS_BEHIND_A_TURN = 20;
const STEPS_UNTIL_A_DRAFT_COUNTS = 40;
const STEPS_RIGHT_BEFORE_A_DRAFT = 6;
const STEPS_WITHOUT_THEM = 75;
const STEPS_UNTIL_THE_NEXT_LOOK = 5;
const STEPS_OF_FIRST_WORDS = 500;
const STEPS_BEFORE_A_NEW_VOICE = 50;
const SURELY_QUIET_MS = 300;
const WORDS_FADE_MS = 200;
const EARS_NOTICE_MS = 600;
const NO_MUSIC_FOR_MS = 500;
const MOST_WORDS_OF_A_THANK_YOU = 3;

type Span = Omit<Turn, "words">;

export function createListener(options: {
  readonly rate: number;
  readonly listen?: Listen | undefined;
  readonly hear: Hear;
  readonly personIsThere: () => boolean;
  readonly onTurn: (turn: Turn) => void;
  readonly onTrouble: (cause: unknown) => void;
  readonly onGone: () => void;
}) {
  const usual = createUsualSound();
  let theirLoudness: number | undefined;
  let hasWordsInTheNoise = false;
  let lookAgainAt: (Span & { readonly isAMachine: boolean }) | undefined;
  let putUsOnHold = false;
  let voiceBegan: number | undefined;
  let lastVoiceStep = -STEPS_BEFORE_A_NEW_VOICE;
  let latestVoiceBegan = 0;

  const watch = createLineWatch({
    piece: (piece) => ears.take(piece),
    step: usual.take,
  });

  const ears = createEars({
    rate: options.rate,
    listen: options.listen,
    hear: options.hear,
    steps: watch.steps,
    voiceSince: watch.voiceSince,
    voiceBegan: () => {
      const began = voiceBegan;
      voiceBegan = undefined;
      return began;
    },
    theyStillTalk: (since) => {
      const now = watch.steps();
      const loud = theirLoudness ?? watch.loudnessOf(since, now);
      const last = watch.loudnessOf(now - STEPS_RIGHT_BEFORE_A_DRAFT, now);
      return loud !== undefined && last !== undefined && last > loud - SOFTER_THAN_THE_PERSON;
    },
    onTurn: options.onTurn,
    onTrouble: options.onTrouble,
    onGone: options.onGone,
  });

  const isSomebodyElse = ({ fromStep, toStep }: Span): boolean => {
    const loudness = watch.loudnessOf(fromStep, toStep);
    if (theirLoudness === undefined || loudness === undefined || loudness < theirLoudness - SOFTER_THAN_ANYBODY) return false;
    return !watch.hasWordsAsLoudAs(theirLoudness - SOFTER_THAN_THE_PERSON, fromStep, toStep);
  };

  const isAnybodyTalking = (): boolean => {
    if (!ears.isBusy()) return false;
    const fromStep = ears.openSince();
    if (fromStep === undefined) return true;
    const isSilentSinceTheirWords = ears.hasTakenWords() && watch.loudnessOf(fromStep, watch.steps()) === undefined;
    return !isSilentSinceTheirWords && !isSomebodyElse({ fromStep, toStep: watch.steps() });
  };

  const noteLoudness = ({ fromStep, toStep }: Span) => {
    theirLoudness = watch.loudnessOf(fromStep, toStep) ?? theirLoudness;
    hasWordsInTheNoise = theirLoudness === undefined;
  };

  const forgetLoudness = () => {
    theirLoudness = undefined;
    hasWordsInTheNoise = false;
  };

  const endTheirTurn = () => {
    const draft = ears.draft();
    const since = ears.openSince();
    if (since === undefined) return;
    if (draft === undefined) {
      const now = watch.steps();
      if (now % STEPS_UNTIL_THE_NEXT_LOOK === 0 && watch.isOnlyTheRoom(Math.max(since, now - STEPS_OF_FIRST_WORDS), now - STEPS_WITHOUT_THEM)) ears.endTheTurn();
      return;
    }
    if (watch.steps() - draft.atStep < STEPS_UNTIL_A_DRAFT_COUNTS) return;
    const loud = watch.loudnessOf(since, draft.atStep) ?? Number.NEGATIVE_INFINITY;
    const now = watch.loudnessOf(draft.atStep, watch.steps()) ?? Number.NEGATIVE_INFINITY;
    if (now < loud - SOFTER_THAN_THE_PERSON) ears.takeTheDraft();
  };

  const noteWhenAVoiceBegins = () => {
    const since = watch.voiceSince();
    if (since === undefined) return;
    if (since - lastVoiceStep >= STEPS_BEFORE_A_NEW_VOICE) voiceBegan = since;
    lastVoiceStep = watch.steps();
    latestVoiceBegan = since;
  };

  const lookBehindThem = () => {
    if (lookAgainAt === undefined || watch.steps() - lookAgainAt.toStep < STEPS_BEHIND_A_TURN) return;
    watch.theyTalkedOver(lookAgainAt.fromStep, lookAgainAt.toStep, lookAgainAt.isAMachine);
    lookAgainAt = undefined;
  };

  return {
    watch,
    ears,
    isSomebodyElse,
    isAnybodyTalking,
    weHaveSpoken: () => {
      lastVoiceStep = watch.steps() - STEPS_BEFORE_A_NEW_VOICE;
    },
    hasANewVoiceSince: (step: number) => latestVoiceBegan > step,
    isSofterThanThem: (loudness: number, by = SOFTER_THAN_THE_PERSON) => !putUsOnHold && theirLoudness !== undefined && loudness < theirLoudness - by,
    noteLoudness,
    noteTheirVoice: ({ words, fromStep, toStep }: Turn, isAMachine = false) => {
      putUsOnHold = putsOnHold(words) || (putUsOnHold && isShort(words, MOST_WORDS_OF_A_THANK_YOU));
      watch.theyTalkedOver(fromStep, toStep, isAMachine);
      noteLoudness({ fromStep, toStep });
      if (putUsOnHold) watch.forgetTheVoice();
      lookAgainAt = putUsOnHold ? undefined : { fromStep, toStep, isAMachine };
    },
    forgetTheirLoudness: forgetLoudness,
    forgetTheirVoice: () => {
      putUsOnHold = false;
      forgetLoudness();
      watch.forgetTheVoice();
    },
    quietMs: (): number => {
      if (isAnybodyTalking()) return 0;
      const quiet = watch.quietMs();
      if (quiet >= SURELY_QUIET_MS) return quiet;
      if (theirLoudness === undefined) return hasWordsInTheNoise ? Math.max(quiet, ears.quietMs() - EARS_NOTICE_MS) : quiet;
      return Math.max(quiet, watch.withoutThemMs(theirLoudness - SOFTER_THAN_THE_PERSON) - WORDS_FADE_MS);
    },
    quietToTheEarsMs: (quiet: number): number => {
      const whole = quiet - ears.lateMs();
      if (whole < Hold.menuPauseMillis || ears.haveHeardAllUntil(watch.steps() - quiet / MS_A_STEP)) return whole;
      ears.endTheTurn();
      return 0;
    },
    goOn: () => {
      endTheirTurn();
      lookBehindThem();
    },
    hear: (sound: Int16Array, forTheWatch: Int16Array) => {
      ears.keep(sound);
      watch.push(forTheWatch);
      noteWhenAVoiceBegins();
      if (ears.isBusy()) usual.areWords();
      ears.follow(options.personIsThere(), usual.isNew(watch.withoutMusicMs() >= NO_MUSIC_FOR_MS));
    },
  };
}
