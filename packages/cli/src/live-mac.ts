// spec/call/quick.md, "Story: Answer at once, and only when they are done"
import { Call, toErrorMessage } from "@bluebox/core";
import type { BlueboxStoreHandle } from "@bluebox/phone";
import { Duration, Effect } from "effect";
import { createLineNote } from "./call-note.ts";
import type { DiscoveredBrain } from "./commands/brain.ts";
import { FREE_CALL_OVER_OUTCOME, recordCallTrouble } from "./context.ts";
import { openingAfter, sayOnlyWhoItIs, taskAlone, taskForAnAgent, type FirstWords } from "./first-words.ts";
import { holdTheMacLine, isPassing, type MacHold } from "./hold/attach.ts";
import type { Keypad } from "./hold/keypad.ts";
import { KEEPER_RATE, createLineReader, type LineEvent } from "./hold/line-sound.ts";
import { hasWords, isSurelyRecorded, passesTheCallOn, whoSaid } from "./hold/words.ts";
import { SORRY_GOODBYE, SOUND_RATE, createTroubleCounter, type HostedCall, type Turn } from "./hosted-call.ts";
import { createBridgeVoice, type BridgeEvent } from "./hosted-mac.ts";
import { FREE_CALL_GOODBYE, whyItEnded } from "./free-call.ts";
import { isRefusal } from "./hosted.ts";
import { isLiveSpeech, startLiveCall } from "./live-call.ts";
import type { LiveEars, LiveNews } from "./live-ears.ts";
import { createTurnTimes } from "./live-times.ts";
import type { LiveTalk } from "./live-talk.ts";
import { askConnectedAgent, type CallerRelay } from "./relay.ts";
import type { CliContext } from "./runner.ts";
import { theTruthFor } from "./the-truth.ts";

const SHORTEST_HELLO_MS = 220;
const PASSED_ON_AFTER_QUIET_MS = 4000;
const LOOK_FOR_AN_AGENT_MS = 1000;
const SPEAKING_IS_OVER: ReadonlySet<string | undefined> = new Set(["spoke", "unsaid", "error"]);
const OPENING_FAILED = "the first sentence could not be spoken";

type WhileOpening = "before-the-opening" | "during-the-opening";

export interface LiveConversation {
  readonly store: BlueboxStoreHandle;
  readonly options: { readonly objective: string; readonly holdMinutes?: number; readonly outputDevice: string };
  readonly ctx: CliContext;
  readonly callId: string;
  readonly brain: DiscoveredBrain;
  readonly hosted: HostedCall;
  readonly relayHub: CallerRelay;
  readonly first: FirstWords;
  readonly speech: {
    readonly goodbye: { readonly isSaid: () => boolean; readonly say: () => void; readonly spoken: () => void };
    readonly recordTurn: (speaker: "TurnAgent" | "TurnCaller", text: string) => void;
    readonly speak: (text: string) => string;
  };
  readonly keypad: Keypad;
  readonly isOver: () => boolean;
  readonly isOnItsWay?: () => boolean;
  readonly send: (message: Readonly<Record<string, unknown>>) => void;
  readonly onEnding: (outcome: string) => void;
  readonly stopNow: (why: string) => void;
}

export interface LiveLineEvent extends BridgeEvent, LineEvent {
  readonly type?: string;
  readonly stage?: string;
  readonly detail?: string;
  readonly inputSource?: string;
  readonly outputDevice?: string;
}

function wordsBehind(taken: readonly string[], whole: string): string {
  const count = taken.join(" ").split(/\s+/).filter(Boolean).length;
  return whole.split(/\s+/).filter(Boolean).slice(count).join(" ");
}

function createTurnBook() {
  let given = "";
  let taken: readonly string[] = [];
  return {
    give: (words: string) => {
      given = words;
    },
    take: (words: string) => {
      taken = [...taken, words];
    },
    hasTaken: () => taken.length > 0,
    forget: () => {
      taken = [];
    },
    notYetGiven: (words: string): string => (words.startsWith(given) ? words.slice(given.length).trim() : words),
    notYetTaken: (whole: string): string => {
      const rest = wordsBehind(taken, whole);
      taken = [];
      given = whole;
      return rest;
    },
  };
}

async function lookForAnAgent(call: LiveConversation, isOver: () => boolean, agent: { isThere: boolean }): Promise<void> {
  while (!isOver() && !call.isOver()) {
    agent.isThere = (await Effect.runPromise(call.relayHub.activeAgentCount(call.callId).pipe(Effect.catch(() => Effect.succeed(0))))) > 0;
    await Effect.runPromise(Effect.sleep(Duration.millis(LOOK_FOR_AN_AGENT_MS)));
  }
}

function mayBeginAfter(event: LiveLineEvent, isPickedUp: boolean): boolean {
  const isAHello = event.type === "utterance" && (event.audioMs ?? 0) >= SHORTEST_HELLO_MS && event.quietMs !== 0;
  return isAHello && Call.firstMove(isPickedUp, false, true, 0) === "SayTheOpening";
}

function isAnsweredByTheOpening(first: FirstWords, talk: LiveTalk, words: string, mark: WhileOpening | undefined): boolean {
  const wasSaidByThen = mark === "before-the-opening" ? talk.isOpen() || talk.isOpening() : mark === "during-the-opening" && talk.isOpen();
  return wasSaidByThen && hasWords(words) && theTruthFor(first, words) === "";
}

function takeAPiece(talk: LiveTalk, words: string): void {
  if (!hasWords(words)) talk.nothing();
  else if (talk.isOpen()) talk.said(words);
  else talk.open(words);
}

type WordsAfterTrouble = ReturnType<Turn["wordsAfter"]>;

function whatToSayAfter({ store, ctx, callId, isOver, speech, onEnding }: LiveConversation, cause: unknown, next: WordsAfterTrouble, onFailure: (why: string) => void): WordsAfterTrouble {
  if (isOver() || speech.goodbye.isSaid()) return "nothing";
  const why = toErrorMessage(cause);
  ctx.io.writeErr(`[bluebox] ${why}\n`);
  if (next === "nothing") return next;
  void recordCallTrouble(store, callId, cause);
  if (next === "goodbye") {
    onFailure(`The call ended early. ${why}`);
    onEnding(`${whyItEnded(cause)}: ${why}`);
  }
  return next;
}

function logOf({ store, ctx, callId }: LiveConversation) {
  return {
    progress: (text: string) => (ctx.json ? ctx.io.writeErr : ctx.io.writeOut)(`${text}\n`),
    note: (text: string) => void Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnSystem", text })).catch(() => undefined),
  };
}

function timesInTheLog(progress: (text: string) => void, theirQuietMs: () => number) {
  const { theyWait, take, inWords } = createTurnTimes(() => performance.now());
  const tell = (what: string) => {
    take(what);
    const shown = what === "sounds" ? inWords(theirQuietMs()) : "";
    if (shown !== "") progress(`[bluebox] ${shown}`);
  };
  return { theyWait, tell };
}

export function holdLiveConversation(call: LiveConversation) {
  const { store, options, callId, first, hosted } = call;
  const { goodbye, recordTurn, speak } = call.speech;
  const showLine = createLineNote(store, callId);
  const beginTurn = createTroubleCounter();
  let turn = beginTurn();
  let failure = "";
  let ears: LiveEars | undefined;
  let [isHeld, wasThere, isAccepted, hasMetSomebody] = [false, false, false, false];
  let mayBePassedOnSince: number | undefined;
  let pickedUpAt: number | undefined;
  let lastWords: string | undefined;

  const { progress, note } = logOf(call);
  const book = createTurnBook();
  const agent = { isThere: false };
  const times = timesInTheLog(progress, () => talk.theirQuietMs());

  const wordsAfterTrouble = (cause: unknown) =>
    whatToSayAfter(call, cause, isHeld ? "goodbye" : turn.wordsAfter(cause), (why) => {
      failure = why;
    });

  const writeDown = (speaker: "TurnAgent" | "TurnCaller", words: string) => {
    progress(`[${speaker === "TurnCaller" ? "CALLER" : "AI"}] ${words}`);
    recordTurn(speaker, words);
  };

  const talk = startLiveCall({
    hosted,
    first,
    task: taskAlone(options.objective),
    lineRate: KEEPER_RATE,
    send: call.send,
    isOver: call.isOver,
    hasAnAgent: () => agent.isThere,
    earsAreLate: () => line.earsAreLate(),
    askAgent: async (heard, isADraft) =>
      isADraft && !agent.isThere ? undefined : askConnectedAgent({ relayHub: call.relayHub, brain: call.brain, callId, heard, objective: taskForAnAgent(first, options.objective) }),
    theySaid: (words) => {
      writeDown("TurnCaller", words);
      turn = beginTurn();
      times.theyWait();
    },
    weSaid: (words) => writeDown("TurnAgent", words),
    wordsAfterTrouble,
    answered: () => turn.done(),
    hangUp: () => {
      if (!goodbye.isSaid()) goodbye.say();
    },
    tell: times.tell,
  });

  void lookForAnAgent(call, talk.isOver, agent);

  const sayInstead = (words: string) => {
    const mayBeSaid = talk.isOpen();
    talk.close();
    if (mayBeSaid && words !== "") lastWords = speak(words);
  };

  const sayTheLastWords = (words: string) => {
    sayInstead(words);
    goodbye.say();
  };

  const theyWereNotHeard = (cause: unknown, mark?: WhileOpening) => {
    if (mark !== undefined && !isRefusal(cause)) {
      talk.open("");
      return;
    }
    turn = beginTurn();
    const next = wordsAfterTrouble(cause);
    if (next === "goodbye") sayTheLastWords(SORRY_GOODBYE);
    else if (next === "ask-again" && !line.isWaiting()) talk.askAgain();
  };

  const hold = () => {
    if (isHeld || !talk.isOpen()) return;
    isHeld = true;
    wasThere = false;
    talk.hold();
  };

  const theyBeginAgain = (answerThem: () => void) => {
    isHeld = false;
    book.forget();
    answerThem();
  };

  // spec/call/quick.md, "Story: Answer at once, and only when they are done / A draft may be made early, but only a turn that is over is answered, and only once"
  const greet = (heard: string) => {
    book.give(heard);
    const isTheFirst = !hasMetSomebody;
    hasMetSomebody ||= heard !== "";
    if (!talk.isOpen()) talk.open(heard);
    else if (isTheFirst || heard === "") theyBeginAgain(() => talk.beginAgain(heard, isTheFirst));
    else theyBeginAgain(() => talk.somebodyNew(heard, sayOnlyWhoItIs(first.callerName).words));
  };

  const isTheirAnswer = (words: string): boolean => {
    if (isHeld || !talk.isOpen()) return false;
    if (mayBePassedOnSince !== undefined && performance.now() - mayBePassedOnSince >= PASSED_ON_AFTER_QUIET_MS) return false;
    const by = whoSaid(words);
    return isAccepted || (line.isWaiting() && !isSurelyRecorded(words) && (by === "person" || by === "unclear"));
  };

  const takeLive = (words: string) => {
    book.take(words);
    mayBePassedOnSince = passesTheCallOn(words) ? performance.now() : undefined;
    talk.said(words);
  };

  // spec/call/hold.md, "Story: Wait on hold and get through a menu"
  const hearLive = (open: NonNullable<HostedCall["hearLive"]>) => (rate: number, keeper: LiveNews): LiveEars => {
    const forTheTalk = (tell: () => void, words?: string) => {
      if (!isHeld && !line.isOld(words)) tell();
    };
    ears = open(rate, {
      onBegan: () => {
        book.give("");
        keeper.onBegan();
        forTheTalk(talk.began);
      },
      onWords: (words) => forTheTalk(() => talk.words(book.notYetGiven(words)), words),
      onDraft: (words) => {
        keeper.onDraft(words);
        forTheTalk(() => talk.draft(book.notYetGiven(words)), words);
      },
      onDraftOff: () => {
        keeper.onDraftOff();
        talk.draftOff();
      },
      onSaid: (whole) => {
        const words = book.notYetGiven(whole);
        isAccepted = book.hasTaken() && !line.isOld(whole);
        const isAnswered = talk.isAnsweredByTheOpening() && hasWords(words) && !line.isOld(whole);
        keeper.onSaid(whole);
        if (isAnswered) {
          writeDown("TurnCaller", words);
          book.take(words);
        }
        if (!isAnswered && hasWords(words) && isTheirAnswer(words)) takeLive(words);
        else talk.nothing();
      },
      onNothing: () => {
        keeper.onNothing();
        talk.nothing();
      },
      onTimeIsUp: () => {
        if (call.isOver() || goodbye.isSaid()) return;
        call.onEnding(FREE_CALL_OVER_OUTCOME);
        talk.timeIsUp(FREE_CALL_GOODBYE);
      },
      onGone: (trouble, notSaidYet) => {
        ears = undefined;
        talk.earsAreGone();
        keeper.onGone(trouble, notSaidYet);
      },
    });
    return ears;
  };

  const line: MacHold = holdTheMacLine({
    hosted: { ...hosted, ...(hosted.hearLive === undefined ? {} : { hearLive: hearLive(hosted.hearLive) }) },
    objective: options.objective,
    holdMinutes: options.holdMinutes ?? 0,
    soundRate: SOUND_RATE,
    isOver: () => call.isOver() || goodbye.isSaid(),
    ...(call.isOnItsWay === undefined ? {} : { isOnItsWay: call.isOnItsWay }),
    say: speak,
    keypad: call.keypad,
    log: (text) => progress(`[bluebox] ${text}`),
    show: (shown) => {
      progress(`[LINE] ${shown}`);
      showLine(shown);
      if (isPassing(shown) || shown === "On hold") hold();
    },
    note,
    greet,
    greetUnheard: () => greet(""),
    introduce: (machineSaid) => {
      wasThere = true;
      if (talk.isOpen()) speak(openingAfter(first, machineSaid));
      else talk.open("", machineSaid);
    },
    theyStopped: () => {
      isAccepted = true;
    },
    theyTalkedOverUs: (words) => {
      if (ears === undefined && !isHeld && talk.isOpen()) takeLive(words);
    },
    heardNothing: book.forget,
    answer: (heard) => {
      const rest = book.notYetTaken(heard);
      hasMetSomebody = true;
      if (isHeld) theyBeginAgain(() => talk.somebodyNew(heard, ""));
      else if (rest !== "") talk.said(rest);
    },
    finish: (outcome, words) => {
      call.onEnding(outcome);
      sayTheLastWords(words);
    },
    trouble: theyWereNotHeard,
  });

  const watchTheHold = () => {
    if (!line.isWaiting()) wasThere = true;
    else if (wasThere) hold();
  };

  const bridge = createBridgeVoice<WhileOpening>({
    hosted: line.voice,
    send: call.send,
    onHeard: ({ text, mark }) => {
      if (isAnsweredByTheOpening(first, talk, text, mark)) writeDown("TurnCaller", text);
      else takeAPiece(talk, text);
    },
    onTrouble: theyWereNotHeard,
    onFirstSound: () => undefined,
  });

  const readForTheTalk = createLineReader(talk.lineSound);

  return {
    bridge,
    failure: () => failure,
    hasBegun: talk.isOpen,
    say: sayInstead,
    pickedUp: () => {
      pickedUpAt = performance.now();
      line.pickedUp();
    },
    move: () => {
      if (line.isKept() || pickedUpAt === undefined) return;
      const quietSeconds = Call.quietSecondsAtFirst("MacContinuity") + Math.floor((performance.now() - pickedUpAt) / 1000);
      if (Call.firstMove(true, false, false, quietSeconds) === "SayTheOpening") talk.open("");
    },
    take: (event: LiveLineEvent) => {
      if (event.type === "ready") {
        progress(`[bluebox] Duplex ready (in=${event.inputSource ?? "tap"}, out=${event.outputDevice ?? options.outputDevice})`);
        return;
      }
      readForTheTalk(event);
      const isLineSound = line.take(event);
      watchTheHold();
      if (isLineSound) return;
      if (event.type === "pause" || event.type === "utterance") {
        if (line.isKept()) return;
        if (!talk.isOpen() && mayBeginAfter(event, pickedUpAt !== undefined)) talk.open("");
        bridge.take(event, !first.asks || talk.isOpen() ? undefined : talk.isOpening() ? "during-the-opening" : "before-the-opening");
        return;
      }
      if (!isLiveSpeech(event.id)) {
        const { type, id, text = "" } = event;
        if (type === "sounding" && id === lastWords) recordTurn("TurnAgent", text);
        if (type === "spoke") progress(`[AI] ${text}`);
        if (SPEAKING_IS_OVER.has(type)) goodbye.spoken();
        return;
      }
      if (event.type === "error" && !talk.isOpen()) {
        failure = `The first sentence could not be spoken: ${event.detail ?? "unknown error"}`;
        call.stopNow(OPENING_FAILED);
        return;
      }
      talk.take(event);
    },
  };
}
