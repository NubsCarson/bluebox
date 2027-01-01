// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { PickUpRules, toErrorMessage } from "@bluebox/core";
import { computePcm16Rms, encodePcm16ToWav } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import { KEEPER_RATE, createLineReader, type LineEvent } from "../hold/line-sound.ts";
import { hasWords, isSurelyRecorded, whoSaid } from "../hold/words.ts";
import { SOUND_RATE, createTroubleCounter, type HostedCall } from "../hosted-call.ts";
import { createBridgeVoice, type BridgeEvent } from "../hosted-mac.ts";
import { isOutOfMoney } from "../hosted.ts";
import { LINES_OF_A_TALK, isLiveSpeech, keepTime, mouthOverTheBridge } from "../live-call.ts";
import type { LiveEars, LiveNews } from "../live-ears.ts";
import { createLiveTalk } from "../live-talk.ts";
import { createTurnTimes } from "../live-times.ts";
import { answerACaller, promptForACaller, type CallerShown, type WhoItSeems } from "./answer.ts";
import type { SpokenTurn } from "./message.ts";
import { GOODBYE_TO_A_SELLER, NOT_INTERESTED, firstWordsForACaller, type PhoneOwner } from "./words.ts";

const LOOK_MS = 250;
const LISTEN_AGAIN_AFTER_MS = 3_000;
const MOST_TIMES_LISTENED_AGAIN = 5;
const QUIET_BEFORE_LISTENING_AGAIN_MS = 600;
const LONGEST_GAP_MS = 1_000;
const SOFTEST_WORDS = 0.004;
const SPEAKING_IS_OVER: ReadonlySet<string | undefined> = new Set(["spoke", "unsaid", "error"]);
export const TIME_IS_OVER_FOR_A_CALLER = "I have to hang up now, but I'll pass on what you said. Goodbye.";
const GOODBYE = "Goodbye.";
export const LINES_FOR_A_CALLER = { ...LINES_OF_A_TALK, isItSettled: "Is there anything else that I should pass on?", goodbye: "Thank you for calling. Goodbye." } as const;

export interface CallerTalkHost {
  readonly hosted: Pick<HostedCall, "say" | "hear" | "hearLive" | "think">;
  readonly owner: PhoneOwner;
  readonly caller: CallerShown;
  readonly send: (message: Readonly<Record<string, unknown>>) => void;
  readonly isOver: () => boolean;
  readonly hangUp: () => void;
  readonly wrote: (turn: SpokenTurn) => void;
  readonly progress: (text: string) => void;
  readonly onTrouble: (cause: unknown, endsTheCall: boolean) => void;
}

export interface LineOfACaller extends BridgeEvent, LineEvent {
  readonly type?: string;
  readonly detail?: string;
}

export interface CallerTalk {
  readonly open: () => void;
  readonly take: (event: LineOfACaller) => void;
  readonly leave: (words: string) => void;
  readonly fallSilent: () => void;
  readonly isOpen: () => boolean;
  readonly seems: () => WhoItSeems;
}

export function talkWithACaller(host: CallerTalkHost): CallerTalk {
  const { hosted, owner, progress } = host;
  const prompt = promptForACaller(owner, host.caller);
  const beginTurn = createTroubleCounter();
  const times = createTurnTimes(() => performance.now());
  let turn = beginTurn();
  let ears: LiveEars | undefined;
  let listenedAgain = 0;
  let listenAgainAt = Number.POSITIVE_INFINITY;
  let isSounding = false;
  let isRecording = false;
  let hasSaidNo = false;
  let lastWordsAt = performance.now();
  let seems: WhoItSeems = "Ordinary";

  const wordsAfterTrouble = (cause: unknown): "nothing" | "ask-again" | "goodbye" => {
    if (host.isOver()) return "nothing";
    const next = turn.wordsAfter(cause);
    if (next !== "nothing") host.onTrouble(cause, next === "goodbye");
    return next;
  };

  const talk = createLiveTalk({
    now: () => performance.now(),
    opening: { after: () => firstWordsForACaller(owner.name), answersThem: false },
    lines: LINES_FOR_A_CALLER,
    lineRate: KEEPER_RATE,
    voiceRate: SOUND_RATE,
    makesDrafts: () => true,
    mouth: mouthOverTheBridge(host.send),
    think: async (ask) => {
      const thought = await answerACaller(hosted, owner, prompt, ask);
      if (!ask.isDropped() && thought.caller !== "Ordinary" && !PickUpRules.isUrgent(seems, false)) seems = thought.caller;
      return thought;
    },
    fetchSound: (words, onSound, signal) => hosted.say(words, onSound, signal),
    theySaid: (words) => {
      host.wrote({ who: "Caller", text: words });
      turn = beginTurn();
      times.theyWait();
    },
    weSaid: (words) => {
      host.wrote({ who: "Bluebox", text: words });
      lastWordsAt = performance.now();
      if (!words.includes(NOT_INTERESTED)) return;
      hasSaidNo = true;
      talk.leave(GOODBYE_TO_A_SELLER);
    },
    wordsAfterTrouble,
    answered: () => turn.done(),
    hangUp: host.hangUp,
    tell: (what) => {
      times.take(what);
      const shown = what === "sounds" ? times.inWords(talk.theirQuietMs()) : "";
      if (shown !== "") progress(shown);
    },
  });

  const isOver = () => host.isOver() || talk.isOver();

  // spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer"
  const said = (words: string) => {
    if (!hasWords(words)) {
      talk.nothing();
      return;
    }
    lastWordsAt = performance.now();
    const isRecorded = isSurelyRecorded(words) || (isRecording && whoSaid(words) !== "person");
    if (isRecorded) {
      isRecording = true;
      seems = "IsARecording";
      host.wrote({ who: "Caller", text: words });
      talk.nothing();
      talk.hold();
      return;
    }
    if (isRecording) {
      isRecording = false;
      seems = "Ordinary";
      talk.somebodyNew(words, "");
      return;
    }
    if (hasSaidNo) talk.leave(GOODBYE_TO_A_SELLER);
    talk.said(words);
  };

  const hearPiece = async (sound: Int16Array): Promise<void> => {
    if (computePcm16Rms(sound) < SOFTEST_WORDS) return;
    try {
      const words = await hosted.hear(encodePcm16ToWav(sound, KEEPER_RATE, 1));
      if (!isOver()) said(words);
    } catch (cause: unknown) {
      if (wordsAfterTrouble(cause) === "goodbye") talk.leave(LINES_FOR_A_CALLER.sorryGoodbye);
    }
  };

  const news: LiveNews = {
    onBegan: () => {
      if (!isRecording) talk.began();
    },
    onWords: (words) => {
      if (!isRecording) talk.words(words);
    },
    onDraft: (words) => {
      if (!isRecording && !isSurelyRecorded(words)) talk.draft(words);
    },
    onDraftOff: () => talk.draftOff(),
    onSaid: said,
    onNothing: () => talk.nothing(),
    onGone: (trouble, notSaidYet) => {
      ears = undefined;
      talk.earsAreGone();
      if (isOutOfMoney(trouble)) {
        host.onTrouble(trouble, true);
        talk.leave(LINES_FOR_A_CALLER.sorryGoodbye);
        return;
      }
      progress(`The live ears are gone: ${toErrorMessage(trouble)}`);
      listenAgainAt = listenedAgain < MOST_TIMES_LISTENED_AGAIN ? performance.now() + LISTEN_AGAIN_AFTER_MS : Number.POSITIVE_INFINITY;
      void hearPiece(notSaidYet);
    },
  };

  const listen = () => {
    listenAgainAt = Number.POSITIVE_INFINITY;
    ears = hosted.hearLive?.(KEEPER_RATE, news);
  };

  const inPieces = createBridgeVoice({
    hosted,
    send: host.send,
    onHeard: ({ text }) => {
      if (!isOver()) said(text);
    },
    onTrouble: (cause) => {
      if (wordsAfterTrouble(cause) === "goodbye") talk.leave(LINES_FOR_A_CALLER.sorryGoodbye);
    },
    onFirstSound: () => undefined,
  });

  const quietSeconds = () => (isSounding ? 0 : Math.floor(Math.min(talk.theirQuietMs(), performance.now() - lastWordsAt) / 1000));

  const look = async (): Promise<void> => {
    while (!isOver()) {
      if (talk.isOpen() && PickUpRules.nobodyIsThere(quietSeconds())) talk.leave(isRecording ? "" : GOODBYE);
      if (performance.now() >= listenAgainAt && talk.theirQuietMs() >= QUIET_BEFORE_LISTENING_AGAIN_MS) {
        listenedAgain += 1;
        listen();
      }
      await Effect.runPromise(Effect.sleep(Duration.millis(LOOK_MS)));
    }
    ears?.close();
  };

  let lineSoundedAt = performance.now();
  const readLine = createLineReader((sound) => {
    const now = performance.now();
    if (now - lineSoundedAt > LONGEST_GAP_MS) ears?.rest();
    lineSoundedAt = now;
    talk.lineSound(sound);
    ears?.hear(sound);
  });

  listen();
  void keepTime(talk, host.isOver);
  void look();

  return {
    open: () => {
      lastWordsAt = performance.now();
      talk.open("");
    },
    take: (event) => {
      if (event.type === "sounding") isSounding = true;
      if (SPEAKING_IS_OVER.has(event.type)) {
        isSounding = false;
        lastWordsAt = performance.now();
      }
      if (readLine(event)) return;
      if (event.type === "pause" || event.type === "utterance") {
        if (ears === undefined) inPieces.take(event);
        return;
      }
      if (isLiveSpeech(event.id)) talk.take(event);
    },
    leave: talk.leave,
    fallSilent: () => {
      host.send({ type: "hush" });
      talk.close();
    },
    isOpen: talk.isOpen,
    seems: () => seems,
  };
}
