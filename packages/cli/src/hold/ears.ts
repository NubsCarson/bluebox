// spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { encodePcm16ToWav, resamplePcm16 } from "@bluebox/voice";
import { isOutOfMoney, isRefusal } from "../hosted.ts";
import { Hold } from "./rules.ts";
import { MS_A_STEP } from "./sound.ts";
import type { Piece } from "./watch.ts";
import { isOftenInvented } from "./words.ts";

const PIECE_RATE = 16_000;
const KEPT_SECONDS = Hold.secondsOfSoundKept;
const BEFORE_THE_WAKING_MS = 1200;
const THEY_BEGAN_BEFORE_STEPS = 25;
const USUALLY_NOTICED_WITHIN_STEPS = 50;
const MOST_LATE_STEPS = 500;
const THE_EARS_HAD_THEIR_CHANCE_STEPS = 100;
const STEPS_A_SECOND = 1000 / MS_A_STEP;
const SURELY_WORDS_STEPS = 25;
const STEPS_RIGHT_BEFORE = 75;
const MOST_PIECES_MISSED = 5;
const LOUD_ENOUGH = 16_000;
const MOST_GAIN = 60;

export type LiveHeard =
  | { readonly kind: "began" }
  | { readonly kind: "draft"; readonly words: string }
  | { readonly kind: "said"; readonly words: string }
  | { readonly kind: "nothing" }
  | { readonly kind: "gone"; readonly cause: unknown };

export interface LiveLine {
  readonly play: (sound: Int16Array) => void;
  readonly rest: () => void;
  readonly close: () => void;
  readonly lateMs?: (() => number) | undefined;
}

export type Listen = (tell: (heard: LiveHeard) => void) => LiveLine;
export type Hear = (wav: Uint8Array, span: { readonly fromMs: number; readonly toMs: number; readonly nowMs: number }) => Promise<string>;

interface Span {
  readonly fromStep: number;
  readonly toStep: number;
}

export interface Turn extends Span {
  readonly words: string;
  readonly overUs?: Hold.SaidOverUs;
}

export interface PieceBehindUs {
  readonly sound: Int16Array;
  readonly stepsAgo: number;
  readonly loudness: number | undefined;
  readonly isWhole: boolean;
}

function wavForEars(sound: Int16Array, rate: number): Uint8Array {
  const peak = sound.reduce((most, sample) => Math.max(most, Math.abs(sample)), 1);
  const gain = Math.min(MOST_GAIN, Math.max(1, LOUD_ENOUGH / peak));
  const raised = gain === 1 ? sound : sound.map((sample) => Math.round(sample * gain));
  return encodePcm16ToWav(resamplePcm16(raised, rate, PIECE_RATE), PIECE_RATE, 1);
}

export function createRing(size: number) {
  const ring = new Int16Array(size);
  let written = 0;
  return {
    written: () => written,
    add: (pcm: Int16Array) => {
      for (const sample of pcm) {
        ring[written % size] = sample;
        written += 1;
      }
    },
    between: (from: number, to: number): Int16Array => {
      const first = Math.max(0, from, written - size);
      return Int16Array.from({ length: Math.max(0, Math.min(to, written) - first) }, (_, i) => ring[(first + i) % size] ?? 0);
    },
  };
}

function createUnheard() {
  let pieces: readonly Span[] = [];
  let answeredUntil = 0;
  const earsAnswered = (untilStep: number) => {
    pieces = pieces.filter(({ toStep }) => toStep >= untilStep);
  };
  return {
    add: (span: Span) => {
      if (span.toStep >= answeredUntil) pieces = [...pieces, span];
    },
    earsAnswered,
    turnIsOver: (untilStep: number) => {
      answeredUntil = untilStep;
      earsAnswered(untilStep);
    },
    voiceMs: () => pieces.reduce((sum, { fromStep, toStep }) => sum + toStep - fromStep, 0) * MS_A_STEP,
    takeAll: (): readonly Span[] => {
      const all = pieces;
      pieces = [];
      return all;
    },
  };
}

interface Draft {
  readonly words: string;
  readonly atStep: number;
  readonly cameWhileTheyTalked: boolean;
}

export function createEars(options: {
  readonly rate: number;
  readonly listen: Listen | undefined;
  readonly hear: Hear;
  readonly steps: () => number;
  readonly voiceSince: () => number | undefined;
  readonly voiceBegan: () => number | undefined;
  readonly theyStillTalk: (since: number) => boolean;
  readonly onTurn: (turn: Turn) => void;
  readonly onTrouble: (cause: unknown) => void;
  readonly onGone: () => void;
}) {
  const { rate, steps } = options;
  const samplesAStep = (rate * MS_A_STEP) / 1000;
  const kept = createRing(rate * KEPT_SECONDS);
  let live: LiveLine | undefined;
  let mayBeLive = options.listen !== undefined;
  let triesAgainAt = Number.POSITIVE_INFINITY;
  let triesBefore = 0;
  let wentIntoTheEarsUntil = 0;
  let voiceTheyHeardAt: number | undefined;
  let withoutWords: readonly Span[] = [];
  const unheard = createUnheard();
  let isAwake = false;
  let listenedForAReasonAt = 0;
  let played = 0;
  let heardSamples = 0;
  let openSince: number | undefined;
  let draft: Draft | undefined;
  let taken = "";
  let endedAt = 0;
  let inTheEars = 0;
  let turnsBefore: Promise<void> = Promise.resolve();
  let wasToldToEnd = false;
  let lateSteps = 0;
  let turnBeganAt = 0;
  let overUsUntil = 0;
  let weSpeak = false;
  let beganOverUs = false;
  let missedBehindUs: readonly PieceBehindUs[] = [];

  const askAbout = (sound: Int16Array, { fromStep, toStep }: Span): Promise<string> => {
    heardSamples += sound.length;
    return options.hear(wavForEars(sound, rate), { fromMs: fromStep * MS_A_STEP, toMs: toStep * MS_A_STEP, nowMs: steps() * MS_A_STEP });
  };
  const askTheEars = (span: Span): Promise<string> => askAbout(kept.between(span.fromStep * samplesAStep, span.toStep * samplesAStep), span);

  const noteNoWords = (span: Span) => {
    if (span.toStep - span.fromStep >= SURELY_WORDS_STEPS) withoutWords = [...withoutWords, span];
  };

  const hearPiece = async (ask: () => Promise<string>, span: Span, overUs: Hold.SaidOverUs, earlier: Promise<void>): Promise<void> => {
    inTheEars += 1;
    try {
      const words = (await ask()).trim();
      await earlier;
      endedAt = steps();
      if (words === "" || isOftenInvented(words)) noteNoWords(span);
      options.onTurn({ words, ...span, overUs });
    } catch (cause: unknown) {
      await earlier;
      noteNoWords(span);
      options.onTrouble(cause);
    } finally {
      inTheEars -= 1;
    }
  };

  const hearInPieces = (span: Span) => {
    wentIntoTheEarsUntil = Math.max(wentIntoTheEarsUntil, span.toStep);
    turnsBefore = hearPiece(() => askTheEars(span), span, span.fromStep < overUsUntil ? "PartlyOverUs" : "NotOverUs", turnsBefore);
  };

  const hearPieceBehindUs = ({ sound, stepsAgo, isWhole }: PieceBehindUs) => {
    const toStep = steps() - stepsAgo;
    const ask = () => askAbout(sound, { fromStep: toStep - Math.round(sound.length / samplesAStep), toStep });
    turnsBefore = hearPiece(ask, { fromStep: steps(), toStep: steps() }, isWhole ? "WhollyOverUs" : "PartlyOverUs", turnsBefore);
  };

  // spec/call/hold.md, "Story: Wait on hold and get through a menu / The ears are open whenever somebody may talk, and rest while the same sound goes on"
  const goOnInPieces = (cause: unknown) => {
    const since = openSince;
    const voiceSince = options.voiceSince();
    const fromStep = Math.min(since ?? Number.POSITIVE_INFINITY, ...unheard.takeAll().map((piece) => piece.fromStep));
    const toStep = voiceSince ?? steps();
    live = undefined;
    mayBeLive = false;
    isAwake = false;
    if (taken !== "" && since !== undefined) wentIntoTheEarsUntil = Math.max(wentIntoTheEarsUntil, since);
    voiceTheyHeardAt = voiceSince === undefined ? undefined : since;
    openSince = undefined;
    draft = undefined;
    taken = "";
    wasToldToEnd = false;
    if (!isRefusal(cause)) {
      triesAgainAt = steps() + Hold.secondsUntilTheEarsAreTriedAgain(triesBefore) * STEPS_A_SECOND;
      options.onGone();
    }
    triesBefore += 1;
    const behindUs = missedBehindUs;
    missedBehindUs = [];
    if (isOutOfMoney(cause)) {
      options.onTrouble(cause);
      return;
    }
    const hearTheOpenTurn = () => {
      if (fromStep < toStep) hearInPieces({ fromStep: Math.max(fromStep, wentIntoTheEarsUntil), toStep });
    };
    if (weSpeak) hearTheOpenTurn();
    for (const piece of behindUs) hearPieceBehindUs(piece);
    if (!weSpeak) hearTheOpenTurn();
  };

  const lookForTheEars = (personIsThere: boolean) => {
    const isBusy = options.voiceSince() !== undefined || inTheEars > 0;
    if (steps() < triesAgainAt || isBusy || !Hold.mayTryTheEarsAgain(triesBefore, personIsThere)) return;
    triesAgainAt = Number.POSITIVE_INFINITY;
    mayBeLive = true;
    options.voiceBegan();
    lateSteps = 0;
    played = kept.written();
  };

  const overUsNow = (): Hold.SaidOverUs => (!beganOverUs ? "NotOverUs" : weSpeak ? "WhollyOverUs" : "PartlyOverUs");

  const take = (heard: LiveHeard) => {
    if (heard.kind === "gone") {
      goOnInPieces(heard.cause);
      return;
    }
    triesBefore = 0;
    unheard.earsAnswered(openSince ?? steps() - lateSteps - THE_EARS_HAD_THEIR_CHANCE_STEPS);
    if (heard.kind === "began") {
      wasToldToEnd = false;
      const voiceBegan = options.voiceBegan();
      if (voiceBegan !== undefined) lateSteps = Math.min(MOST_LATE_STEPS, Math.max(0, steps() - voiceBegan - USUALLY_NOTICED_WITHIN_STEPS));
      openSince = Math.max(0, steps() - THEY_BEGAN_BEFORE_STEPS - lateSteps);
      turnBeganAt = openSince;
      beganOverUs = weSpeak;
      taken = "";
      return;
    }
    const words = heard.kind === "nothing" ? "" : heard.words.slice(heard.words.startsWith(taken) ? taken.length : 0).trim();
    if (heard.kind === "draft") {
      draft = words === "" ? undefined : { words, atStep: steps(), cameWhileTheyTalked: options.theyStillTalk(openSince ?? steps()) };
      return;
    }
    const fromStep = openSince ?? steps();
    openSince = undefined;
    draft = undefined;
    taken = "";
    endedAt = steps();
    unheard.turnIsOver(endedAt - lateSteps);
    missedBehindUs = [];
    if (words !== "") options.onTurn({ words, fromStep, toStep: Math.max(fromStep + 1, endedAt - lateSteps), overUs: overUsNow() });
  };

  const playOn = () => {
    const upTo = kept.written();
    const from = Math.max(played, upTo - (rate * BEFORE_THE_WAKING_MS) / 1000);
    live ??= options.listen?.(take);
    live?.play(kept.between(from, upTo));
    heardSamples += upTo - from;
    played = upTo;
  };

  return {
    keep: kept.add,
    soundSince: (step: number) => kept.between(Math.max(step, wentIntoTheEarsUntil) * samplesAStep, kept.written()),
    weBegin: () => {
      weSpeak = true;
    },
    weAreDone: () => {
      weSpeak = false;
      overUsUntil = steps();
    },
    isLive: () => mayBeLive,
    playBehindUs: (sound: Int16Array) => {
      if (!mayBeLive) return;
      live ??= options.listen?.(take);
      live?.play(sound);
      heardSamples += sound.length;
    },
    takeBehindUs: (piece: PieceBehindUs) => {
      if (mayBeLive) missedBehindUs = [...missedBehindUs, piece].slice(-MOST_PIECES_MISSED);
      else hearPieceBehindUs(piece);
    },
    getReady: () => {
      if (mayBeLive) live ??= options.listen?.(take);
    },
    follow: (personIsThere: boolean, soundIsNew: boolean) => {
      if (!mayBeLive) lookForTheEars(personIsThere);
      if (!mayBeLive) return;
      if (soundIsNew || openSince !== undefined) listenedForAReasonAt = steps();
      const seconds = (since: number) => Math.floor(((steps() - since) * MS_A_STEP) / 1000);
      if (Hold.earsHaveRestedEnough(seconds(listenedForAReasonAt))) listenedForAReasonAt = steps();
      const listens = Hold.earsListen(personIsThere, seconds(listenedForAReasonAt), seconds(endedAt));
      if (listens) playOn();
      else if (isAwake) live?.rest();
      isAwake = listens;
    },
    take: ({ fromStep, toStep, isMusic }: Piece) => {
      const isTheirs = voiceTheyHeardAt !== undefined && voiceTheyHeardAt < toStep;
      if (!mayBeLive) voiceTheyHeardAt = undefined;
      if (isMusic && !isTheirs) return;
      if (mayBeLive) unheard.add({ fromStep, toStep });
      else if (wentIntoTheEarsUntil < toStep) hearInPieces({ fromStep: Math.max(fromStep, wentIntoTheEarsUntil), toStep });
    },
    hasMissedWords: ({ fromStep, toStep }: Span): boolean => withoutWords.some((span) => span.fromStep < toStep && fromStep < span.toStep + STEPS_RIGHT_BEFORE),
    hearAgain: async (span: Span): Promise<string> => {
      const { toStep } = span;
      const fromStep = withoutWords.reduceRight((from, silent) => (silent.fromStep < from && from - silent.toStep < STEPS_RIGHT_BEFORE ? silent.fromStep : from), span.fromStep);
      withoutWords = withoutWords.filter((silent) => silent.toStep > toStep);
      return (await askTheEars({ fromStep: Math.max(fromStep, steps() - KEPT_SECONDS * STEPS_A_SECOND), toStep })).trim();
    },
    draft: () => (openSince === undefined ? undefined : draft),
    takeTheDraft: () => {
      if (draft === undefined || openSince === undefined) return;
      const { words, atStep, cameWhileTheyTalked } = draft;
      const fromStep = openSince;
      taken = `${taken} ${words}`.trim();
      draft = undefined;
      openSince = cameWhileTheyTalked ? fromStep : atStep;
      endedAt = steps();
      options.onTurn({ words, fromStep, toStep: atStep, overUs: overUsNow() });
    },
    endTheTurn: () => {
      if (live === undefined || openSince === undefined || wasToldToEnd) return;
      wasToldToEnd = true;
      live.rest();
    },
    areLate: () => (mayBeLive ? (live?.lateMs?.() ?? 0) >= Hold.earsAreLateAfterMillis : inTheEars > 0),
    unheardVoiceMs: unheard.voiceMs,
    forgetWhatWasNotHeard: () => void unheard.takeAll(),
    hasTakenWords: () => taken !== "",
    lateMs: () => (mayBeLive ? lateSteps * MS_A_STEP : 0),
    haveHeardAllUntil: (step: number) => !mayBeLive || openSince === undefined || turnBeganAt >= step,
    openSince: () => (mayBeLive ? openSince : options.voiceSince()),
    isBusy: () => inTheEars > 0 || (mayBeLive ? openSince : options.voiceSince()) !== undefined,
    quietMs: () => (steps() - endedAt) * MS_A_STEP,
    heardSeconds: () => heardSamples / rate,
    close: () => {
      live?.close();
      live = undefined;
      mayBeLive = false;
    },
  };
}
