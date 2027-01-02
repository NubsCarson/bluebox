// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { PickUpRules, toErrorMessage } from "@bluebox/core";
import { encodePcm16ToWav } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import { KEEPER_RATE, createLineReader, type LineEvent } from "../hold/line-sound.ts";
import { hasWords, isOftenInvented, isSurelyRecorded, whoSaid } from "../hold/words.ts";
import { SOUND_RATE, createTroubleCounter, type HostedCall } from "../hosted-call.ts";
import type { BridgeEvent } from "../hosted-mac.ts";
import { isOutOfMoney } from "../hosted.ts";
import { LINES_OF_A_TALK, isLiveSpeech, keepTime, mouthOverTheBridge } from "../live-call.ts";
import type { LiveEars, LiveNews } from "../live-ears.ts";
import { createLiveTalk } from "../live-talk.ts";
import { createTurnTimes } from "../live-times.ts";
import { answerACaller, type CallerShown, type WhoItSeems } from "./answer.ts";
import type { SpokenTurn } from "./message.ts";
import { cutTheLineIntoPieces, type PieceOfTheLine } from "./pieces.ts";
import { EVERY_SENTENCE, whatWeSaid } from "./sentences.ts";
import { firstWordsForACaller, type PhoneOwner } from "./words.ts";

const LOOK_MS = 250;
const QUIET_BEFORE_LISTENING_AGAIN_MS = 600;
const LONGEST_GAP_MS = 1_000;
const SPEAKING_IS_OVER: ReadonlySet<string | undefined> = new Set(["spoke", "unsaid", "error"]);
export const TIME_IS_OVER_FOR_A_CALLER = "I have to hang up now, but I'll pass on what you said. Goodbye.";
const GOODBYE = "Goodbye.";
export const GOODBYE_TO_A_SELLER = "Have a good day. Goodbye.";
export const LINES_FOR_A_CALLER = { ...LINES_OF_A_TALK, isItSettled: EVERY_SENTENCE.AsksWhetherThereIsMore[0], goodbye: EVERY_SENTENCE.SaysGoodbye[0] } as const;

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
  const beginTurn = createTroubleCounter();
  const times = createTurnTimes(() => performance.now());
  let turn = beginTurn();
  let ears: LiveEars | undefined;
  let listenedAgain = 0;
  let earsWentAt = Number.POSITIVE_INFINITY;
  let piecesOnTheirWay = 0;
  let pieceBefore: Promise<void> = Promise.resolve();
  let theyBegan = false;
  let isSounding = false;
  let isRecording = false;
  let noesInARow = 0;
  let waitsForASeller = false;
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
      const thought = await answerACaller(hosted, owner, host.caller, ask);
      if (!ask.isDropped() && !PickUpRules.isUrgent(seems, false)) seems = thought.caller;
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
      waitsForASeller = whatWeSaid(owner.name, [words]).times("SaysNoToASeller") > 0;
      noesInARow = waitsForASeller ? noesInARow + 1 : 0;
      if (waitsForASeller && PickUpRules.sendsASellerAway(noesInARow, 0)) talk.leave(GOODBYE_TO_A_SELLER);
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
    waitsForASeller = false;
    talk.said(words);
  };

  // spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go"
  const pieceWasNotHeard = (cause: unknown) => {
    turn = beginTurn();
    const next = wordsAfterTrouble(cause);
    if (next === "goodbye") talk.leave(LINES_FOR_A_CALLER.sorryGoodbye);
    if (next === "ask-again") talk.askAgain();
  };

  const hearPiece = async ({ sound, isMusic }: PieceOfTheLine, before: Promise<void>): Promise<void> => {
    piecesOnTheirWay += 1;
    try {
      const words = await hosted.hear(encodePcm16ToWav(sound, KEEPER_RATE, 1));
      await before;
      if (!isOver()) said(isMusic && isOftenInvented(words) ? "" : words);
    } catch (cause: unknown) {
      await before;
      pieceWasNotHeard(cause);
    } finally {
      piecesOnTheirWay -= 1;
      theyBegan = false;
    }
  };

  const pieces = cutTheLineIntoPieces((piece) => {
    pieceBefore = hearPiece(piece, pieceBefore);
  });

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
      earsWentAt = performance.now();
      pieces.goOnBehind(notSaidYet);
    },
  };

  const listen = () => {
    earsWentAt = Number.POSITIVE_INFINITY;
    ears = hosted.hearLive?.(KEEPER_RATE, news);
    if (ears !== undefined) pieces.leaveItToTheLiveEars();
  };

  const mayListenAgain = () => {
    const goneSeconds = Number.isFinite(earsWentAt) ? Math.floor((performance.now() - earsWentAt) / 1000) : 0;
    const theyTalk = pieces.theyTalk() || talk.theirQuietMs() < QUIET_BEFORE_LISTENING_AGAIN_MS;
    return PickUpRules.opensTheLiveEarsAgain(goneSeconds, listenedAgain, theyTalk, piecesOnTheirWay > 0);
  };

  const hearTheLine = (sound: Int16Array) => {
    pieces.hear(sound);
    if (PickUpRules.whoListens(ears !== undefined) === "TheLiveEars") {
      ears?.hear(sound);
      return;
    }
    if (pieces.theyTalk() && !theyBegan && !isRecording) talk.began();
    theyBegan = pieces.theyTalk();
  };

  let lineSoundedAt = performance.now();
  const endTheirSentenceWhenTheLineIsSilent = () => {
    const isSilent = performance.now() - lineSoundedAt > LONGEST_GAP_MS;
    if (isSilent && ears === undefined && pieces.theyTalk()) pieces.hear(new Int16Array(KEEPER_RATE));
  };

  const quietSeconds = () => (isSounding ? 0 : Math.floor(Math.min(talk.theirQuietMs(), performance.now() - lastWordsAt) / 1000));

  const look = async (): Promise<void> => {
    while (!isOver()) {
      if (talk.isOpen() && PickUpRules.nobodyIsThere(quietSeconds())) talk.leave(isRecording ? "" : GOODBYE);
      if (waitsForASeller && PickUpRules.sendsASellerAway(noesInARow, quietSeconds())) talk.leave(GOODBYE_TO_A_SELLER);
      endTheirSentenceWhenTheLineIsSilent();
      if (mayListenAgain()) {
        listenedAgain += 1;
        listen();
      }
      await Effect.runPromise(Effect.sleep(Duration.millis(LOOK_MS)));
    }
    ears?.close();
  };

  const readLine = createLineReader((sound) => {
    const now = performance.now();
    if (now - lineSoundedAt > LONGEST_GAP_MS) ears?.rest();
    lineSoundedAt = now;
    talk.lineSound(sound);
    hearTheLine(sound);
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
      if (!readLine(event) && isLiveSpeech(event.id)) talk.take(event);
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
