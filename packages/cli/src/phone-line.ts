// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import { Call } from "@bluebox/core";
import type { BlueboxStoreHandle } from "@bluebox/phone";
import {
  computePcm16Rms,
  concatPcm16,
  decodeMulaw,
  decodeWavToPcm16,
  encodeMulaw,
  encodePcm16ToWav,
  resamplePcm16,
  type VoiceClient,
} from "@bluebox/voice";
import { Duration, Effect } from "effect";
import {
  discoverLiveBrain,
  generateBrainReply,
  type ChatTurnMessage,
  type DiscoverBrainOptions,
  type DiscoveredBrain,
} from "./commands/brain.ts";
import { createLineNote } from "./call-note.ts";
import { recordCallTrouble } from "./context.ts";
import { callPrompt, openingAfter, sayOnlyWhoItIs, taskAlone, taskForAnAgent, type FirstWords } from "./first-words.ts";
import { CARRIER_TONE_LOUDNESS, holdTheLine, promptAfter, talkWhileTheyListen, type HeldLine, type HoldLine } from "./hold/attach.ts";
import type { HoldKeeper } from "./hold/keeper.ts";
import { Hold } from "./hold/rules.ts";
import { isPartOf } from "./live-words.ts";
import { ONE_MOMENT, SAY_AGAIN, SORRY_GOODBYE, SOUND_RATE, createTroubleCounter, describeHostedBrain, type HostedCall } from "./hosted-call.ts";
import { onlyFittingText, theTruthFirst } from "./only-what-fits.ts";
import { askConnectedAgent, type CallerRelay } from "./relay.ts";
import { createSpeechQueue } from "./speech-queue.ts";
import { theTruthFor } from "./the-truth.ts";

const LINE_RATE = 8000;
const LISTEN_RATE = 16_000;
const LOWEST_WAV_RATE = 8000;
const HIGHEST_WAV_RATE = 96_000;
const SPEECH_LOUDNESS = 0.015;
const SHORTEST_UTTERANCE = 1600;
const LONGEST_UTTERANCE = 120_000;
const SILENCE_AFTER_UTTERANCE = 4400;
const SILENCE_BEFORE_HOSTED_ANSWER = 3040;
const MAX_WAITING_UTTERANCES = 4;
const MAX_HISTORY_TURNS = 14;
const FAILED_TURNS_BEFORE_HANGUP = 2;
const SAMPLES_AT_ONCE = (SOUND_RATE * 20) / 1000;
const FIRST_MOVE_LOOK_MS = 50;
const BETWEEN_TWO_PARTS_MS = 100;
const SENTENCES_THAT_COME_BACK = 3;

export interface PhoneLine {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly openHosted?: () => Promise<HostedCall>;
  readonly first: FirstWords;
  readonly relayHub: CallerRelay | undefined;
  readonly call: { readonly callId: string; readonly voiceId: string; readonly objective: string };
  readonly brain?: DiscoverBrainOptions;
  readonly holdMinutes?: number;
  readonly onOutcome?: (outcome: string) => void;
  readonly isOpen: () => boolean;
  readonly sendAudio: (ulaw: Uint8Array) => Promise<void> | void;
  readonly giveUp: (trouble: string, wordsAreOnTheLine?: boolean) => void;
  readonly onGoodbye: () => void;
  readonly onOpen?: () => Promise<void>;
  readonly onTurn?: (speaker: "TurnAgent" | "TurnCaller", text: string) => void;
  readonly onTrouble: (trouble: string) => void;
}

export interface PhoneConversation {
  readonly open: () => void;
  readonly hear: (ulaw: Uint8Array) => void;
  readonly forgetSpeech: () => void;
  readonly sayGoodbye: (text: string) => void;
  readonly turnCount: () => number;
  readonly close: () => void;
}

function wavToLineAudio(wav: Uint8Array): Uint8Array {
  const decoded = decodeWavToPcm16(wav);
  if (decoded === undefined || decoded.sampleRate < LOWEST_WAV_RATE || decoded.sampleRate > HIGHEST_WAV_RATE) {
    return new Uint8Array(0);
  }
  return encodeMulaw(resamplePcm16(decoded.samples, decoded.sampleRate, LINE_RATE));
}

function toLineSound(send: (ulaw: Uint8Array) => Promise<void> | void) {
  let kept = new Uint8Array(0);
  let before = 0;
  const encode = (bytes: Uint8Array) => {
    const pcm = new Int16Array(new Uint8Array(bytes).buffer);
    const smooth = Int16Array.from(pcm, (sample, at) => Math.round(((pcm[at - 1] ?? before) + sample + (pcm[at + 1] ?? sample)) / 3));
    before = pcm.at(-1) ?? 0;
    return encodeMulaw(resamplePcm16(smooth, SOUND_RATE, LINE_RATE));
  };
  return {
    sound: async (part: Uint8Array) => {
      const all = new Uint8Array(kept.byteLength + part.byteLength);
      all.set(kept);
      all.set(part, kept.byteLength);
      const whole = all.byteLength - (all.byteLength % (SAMPLES_AT_ONCE * 2));
      kept = all.slice(whole);
      if (whole > 0) await send(encode(all.slice(0, whole)));
    },
    end: async () => {
      const rest = kept.slice(0, kept.byteLength - (kept.byteLength % 6));
      kept = new Uint8Array(0);
      if (rest.byteLength > 0) await send(encode(rest));
    },
  };
}

// spec/call/hold.md, "Story: Wait on hold and get through a menu"
type Waiting = Pick<HoldLine, "isSpeaking" | "isOurEcho" | "isOver" | "greet" | "introduce" | "answer" | "say" | "sayGoodbye" | "finish" | "trouble">;

function waitOnTheLine({ store, call, holdMinutes = 0 }: PhoneLine, hosted: HostedCall, waiting: Waiting): HeldLine {
  return holdTheLine({
    ...waiting,
    hosted,
    holdMinutes,
    objective: call.objective,
    soundRate: SOUND_RATE,
    toneLoudness: CARRIER_TONE_LOUDNESS,
    openAfterMs: Call.quietSecondsBeforeTheOpening * 1000,
    rate: LINE_RATE,
    show: createLineNote(store, call.callId),
    note: (text) => void Effect.runPromise(store.recordCallTurn({ callId: call.callId, speaker: "TurnSystem", text })).catch(() => undefined),
  });
}

function createMouth(line: Pick<PhoneLine, "sendAudio">) {
  let speakingUntil = 0;
  return {
    isSpeaking: () => performance.now() < speakingUntil + BETWEEN_TWO_PARTS_MS,
    send: (ulaw: Uint8Array) => {
      speakingUntil = Math.max(performance.now(), speakingUntil) + (ulaw.byteLength / LINE_RATE) * 1000;
      return line.sendAudio(ulaw);
    },
  };
}

// spec/call/hold.md, "Story: Wait on hold and get through a menu / Whoever talks while Bluebox speaks is heard from the first word"
function createOwnWords() {
  let latest: readonly string[] = [];
  return {
    note: (words: string): string => {
      latest = [...latest, words].slice(-SENTENCES_THAT_COME_BACK);
      return words;
    },
    comeBack: (words: string): boolean => isPartOf(words, latest.join(" "), Hold.leastWordsOfAnEcho),
  };
}

function createTurnQueue(
  takeTurn: (pcm8k: Int16Array) => Promise<void>,
  onFailure: (error: unknown, inARow: number) => Promise<void>,
): { readonly start: (work: () => Promise<void>) => void; readonly hear: (pcm8k: Int16Array) => void } {
  let busy = false;
  let waiting: Int16Array[] = [];
  let failures = 0;
  const run = async (work: () => Promise<void>): Promise<void> => {
    busy = true;
    try {
      await work();
      failures = 0;
    } catch (error: unknown) {
      failures += 1;
      await onFailure(error, failures);
    }
    busy = false;
    if (waiting.length > 0) {
      const next = concatPcm16(waiting);
      waiting = [];
      await run(() => takeTurn(next));
    }
  };
  return {
    start: (work) => {
      if (!busy) void run(work);
    },
    hear: (pcm8k) => {
      if (busy) {
        waiting = [...waiting, pcm8k].slice(-MAX_WAITING_UTTERANCES);
      } else {
        void run(() => takeTurn(pcm8k));
      }
    },
  };
}

interface PhoneTalker {
  readonly hosted: () => HostedCall | undefined;
  readonly history: () => readonly ChatTurnMessage[];
  readonly remember: (role: "user" | "assistant", content: string) => void;
  readonly recordTurn: (speaker: "TurnAgent" | "TurnCaller", text: string) => Promise<void>;
  readonly say: (text: string) => Promise<void>;
  readonly sayHosted: (voice: HostedCall, text: string) => Promise<void>;
  readonly mayTalk: () => boolean;
}

interface PhoneAnswer {
  readonly spoken: string;
  readonly endCall: boolean;
  readonly saying?: Promise<void>;
}

function createPhoneBrain(line: PhoneLine, talker: PhoneTalker): (heard: string, hello: string) => Promise<PhoneAnswer> {
  const { call, first } = line;
  let brain: DiscoveredBrain | undefined;
  return async (heard, hello) => {
    const hosted = talker.hosted();
    const { callId, objective } = call;
    brain ??= hosted === undefined ? (await discoverLiveBrain(line.brain)).selected : describeHostedBrain(hosted.address);
    const sentences: Promise<void>[] = [];
    const speakSoon = (words: string) => {
      const said = hosted === undefined ? talker.say(words) : talker.sayHosted(hosted, words);
      void said.catch(() => undefined);
      sentences.push(said);
    };
    const talk = talkWhileTheyListen(talker.mayTalk, speakSoon);
    let isTheTruth = true;
    const truth = theTruthFirst(first, { heard, hello }, (words) => {
      if (isTheTruth) void talker.say(words).catch(() => undefined);
      else talk.say(words);
    });
    isTheTruth = false;
    const fitting = (spoken: string) => truth.rest(onlyFittingText(first, heard, spoken, SAY_AGAIN));
    const agentReply = await askConnectedAgent({ relayHub: line.relayHub, brain, callId, heard, objective: taskForAnAgent(first, objective) });
    if (agentReply !== undefined) return { ...agentReply, spoken: fitting(agentReply.spoken) };
    talker.remember("user", heard);
    const systemPrompt = promptAfter(callPrompt(first, taskAlone(objective)), truth.said, hello !== "");
    if (hosted !== undefined) {
      const answered = await hosted.answer(systemPrompt, talker.history(), truth.say, taskAlone(objective));
      truth.finish();
      const reply = talk.over(answered.endCall);
      if (reply.spoken !== "" || truth.said !== "") talker.remember("assistant", `${truth.said} ${reply.spoken}`.trim());
      if (reply.spoken !== "") await talker.recordTurn("TurnAgent", reply.spoken);
      return { ...reply, saying: Promise.all(sentences).then(() => undefined) };
    }
    const reply = await generateBrainReply(brain, systemPrompt, talker.history());
    const spoken = fitting(reply.spoken);
    if (spoken) talker.remember("assistant", spoken);
    return { ...reply, spoken };
  };
}

async function untilTheFirstMove(isOpen: () => boolean, theyTalk: () => boolean, theyHaveTalked: () => boolean): Promise<void> {
  const since = performance.now();
  const move = () => Call.firstMove(true, theyTalk(), theyHaveTalked(), Math.floor((performance.now() - since) / 1000));
  while (isOpen() && move() === "KeepListening") await Effect.runPromise(Effect.sleep(Duration.millis(FIRST_MOVE_LOOK_MS)));
}

export function createPhoneConversation(line: PhoneLine): PhoneConversation {
  const { store, voiceClient, call, first } = line;
  let history: readonly ChatTurnMessage[] = [];
  let turnCount = 0;
  let opened = false;
  let theyHaveTalked = false;
  let leaving = false;
  let saying: Promise<void> = Promise.resolve();
  let speech: Int16Array[] = [];
  let speechSamples = 0;
  let silentSamples = 0;

  const forgetSpeech = () => {
    speech = [];
    speechSamples = 0;
    silentSamples = 0;
  };

  const remember = (role: "user" | "assistant", content: string) => {
    history = [...history, { role, content }].slice(-MAX_HISTORY_TURNS);
  };

  const recordTurn = async (speaker: "TurnAgent" | "TurnCaller", text: string) => {
    turnCount += 1;
    line.onTurn?.(speaker, text);
    await Effect.runPromise(store.recordCallTurn({ callId: call.callId, speaker, text })).catch(() => undefined);
  };

  let hosted: HostedCall | undefined;
  let keeper: HoldKeeper | undefined;
  let hasSaidWhy = false;
  let hasMetSomebody = false;
  const waitingWords: { readonly heard: string; readonly hello: string }[] = [];
  const mouth = createMouth(line);
  const mayTalk = () => line.isOpen() && !leaving && keeper?.mayTalk() !== false;
  const speechQueue = createSpeechQueue();
  const beginTurn = createTroubleCounter();
  let turn = beginTurn();
  let [silentSince, hasFilled] = [0, false];
  let filling: Promise<unknown> = Promise.resolve();
  const ours = createOwnWords();

  const sayHosted = (voice: HostedCall, text: string): Promise<void> =>
    speechQueue((onSound) => voice.say(ours.note(text), onSound), () => {
      const place = toLineSound((ulaw) => (line.isOpen() ? mouth.send(ulaw) : undefined));
      const sound = async (pcm: Uint8Array) => {
        silentSince = performance.now();
        hasFilled = false;
        await filling;
        await place.sound(pcm);
      };
      return { sound, end: place.end };
    });

  const speak = async (text: string) => {
    const tts = await Effect.runPromise(
      voiceClient.synthesize({
        text,
        voiceId: call.voiceId,
        modelId: "paradee-8m",
        sampleRate: 24000,
        container: "wav",
        encoding: "pcm_s16le",
      }),
    );
    if (!line.isOpen()) return;
    await recordTurn("TurnAgent", text);
    await line.sendAudio(wavToLineAudio(tts.audio));
  };

  const say = (text: string): Promise<void> => {
    if (hosted !== undefined) {
      void recordTurn("TurnAgent", text);
      saying = sayHosted(hosted, text);
      void saying.catch(() => undefined);
      return saying;
    }
    const said = saying.then(() => speak(text));
    saying = said.catch(() => undefined);
    return said;
  };

  const sayGoodbye = (text: string) => {
    if (leaving) return;
    leaving = true;
    forgetSpeech();
    void (turnCount > 0 ? say(text) : Promise.resolve()).catch(() => undefined).then(line.onGoodbye);
  };

  const openCall = async () => {
    if (opened) return;
    await line.onOpen?.();
    hosted ??= await line.openHosted?.();
    if (hosted !== undefined && line.holdMinutes !== undefined) {
      keeper = keepTheLine(hosted);
      keeper.pickedUp();
      opened = true;
      return;
    }
    if (first.asks) await untilTheFirstMove(line.isOpen, () => speech.length > 0, () => theyHaveTalked);
    if (!line.isOpen()) return;
    await say(first.words);
    if (first.asks) remember("assistant", first.words);
    opened = true;
  };

  const writeDownWhatTheySaidMeanwhile = async (wav: Uint8Array) => {
    const heard = await hosted?.hear(wav).catch(() => "");
    if (heard === undefined || heard.replace(/[^a-zA-Z0-9]/g, "").length < 2) return;
    if (theTruthFor(first, heard) !== "") {
      answerThem(heard);
      return;
    }
    remember("user", heard);
    await recordTurn("TurnCaller", heard);
  };

  const askBrain = createPhoneBrain(line, {
    hosted: () => hosted,
    history: () => history,
    remember,
    recordTurn,
    say,
    sayHosted,
    mayTalk,
  });

  // spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely / Nobody on a real line is left in silence when the hosted service stops answering"
  const askForAMoment = async (asked: typeof turn, askedAt: number) => {
    await Effect.runPromise(Effect.sleep(Duration.seconds(Call.secondsUntilAMoment)));
    if (hosted === undefined || turn !== asked || silentSince >= askedAt || !mayTalk()) return;
    const theyTalk = keeper === undefined ? speech.length > 0 : keeper.line() !== "QuietLine";
    if (!Call.saysOneMoment(Math.round((performance.now() - askedAt) / 1000), theyTalk, hasFilled)) return;
    hasFilled = true;
    void recordTurn("TurnAgent", ONE_MOMENT);
    const place = toLineSound((ulaw) => (line.isOpen() ? mouth.send(ulaw) : undefined));
    const parts: Promise<void>[] = [];
    filling = hosted.say(ONE_MOMENT, (pcm) => parts.push(place.sound(pcm))).then(() => Promise.all(parts)).then(place.end).catch(() => undefined);
  };

  const takeTurn = async (pcm8k: Int16Array) => {
    if (pcm8k.length < SHORTEST_UTTERANCE || !line.isOpen()) return;
    await openCall();
    turn = beginTurn();
    void askForAMoment(turn, performance.now());
    const wav = encodePcm16ToWav(resamplePcm16(pcm8k, LINE_RATE, LISTEN_RATE), LISTEN_RATE);
    const heard =
      hosted === undefined
        ? (await Effect.runPromise(voiceClient.transcribe({ audio: wav, sampleRate: LISTEN_RATE, language: "en" }))).text.trim()
        : await hosted.hear(wav);
    if (heard.replace(/[^a-zA-Z0-9]/g, "").length < 2) {
      silentSince = performance.now();
      return;
    }
    await answerWords(heard);
  };

  const answerWords = async (heard: string, hello = "") => {
    await recordTurn("TurnCaller", heard);
    const { spoken, endCall, saying: saidMeanwhile } = await askBrain(heard, hello);
    if (saidMeanwhile !== undefined) await saidMeanwhile;
    if (!spoken) silentSince = performance.now();
    if ((!spoken && !endCall) || !line.isOpen() || leaving) return;
    if (saidMeanwhile === undefined) await say(spoken);
    turn.done();
    if (endCall && !leaving) line.onGoodbye();
  };

  const takeTrouble = async (error: unknown, inARow: number) => {
    if (hosted !== undefined && opened) {
      if (!line.isOpen() || leaving) return;
      const next = keeper?.personIsThere() === false ? "goodbye" : turn.wordsAfter(error);
      const trouble = await recordCallTrouble(store, call.callId, error);
      line.onTrouble(trouble);
      if (next === "goodbye") leaving = true;
      await say(next === "goodbye" ? SORRY_GOODBYE : SAY_AGAIN).catch(() => undefined);
      if (next === "goodbye") line.giveUp(trouble, true);
      return;
    }
    const trouble = await recordCallTrouble(store, call.callId, error);
    line.onTrouble(trouble);
    if (!opened || inARow >= FAILED_TURNS_BEFORE_HANGUP) line.giveUp(trouble);
  };
  const turns = createTurnQueue(takeTurn, takeTrouble);

  const answerThem = (heard: string, hello = "") => {
    waitingWords.push({ heard, hello });
    turns.start(async () => {
      for (let next = waitingWords.shift(); next !== undefined; next = waitingWords.shift()) {
        turn = beginTurn();
        void askForAMoment(turn, performance.now());
        await answerWords(next.heard, next.hello);
      }
    });
  };

  const sayWhyWeCall = (heard = "") => {
    const words = openingAfter(first, heard);
    hasSaidWhy = true;
    remember("assistant", words);
    void say(words).catch(() => undefined);
  };

  const keepTheLine = (voice: HostedCall): HoldKeeper => {
    const held = waitOnTheLine(line, voice, {
      isSpeaking: mouth.isSpeaking,
      isOurEcho: ours.comeBack,
      isOver: () => leaving || !line.isOpen(),
      greet: (heard) => {
        const beginsAgain = !hasSaidWhy || (!hasMetSomebody && first.asks);
        hasMetSomebody ||= heard !== "";
        if (heard !== "" && (!beginsAgain || !first.asks)) answerThem(heard, hasSaidWhy ? sayOnlyWhoItIs(first.callerName).words : "");
        else if (heard !== "") {
          history = [{ role: "user", content: heard }];
          void recordTurn("TurnCaller", heard);
        }
        if (beginsAgain) sayWhyWeCall(heard);
      },
      introduce: sayWhyWeCall,
      answer: (heard) => {
        hasMetSomebody = true;
        answerThem(heard);
      },
      say: (words) => void sayHosted(held.voice, words).catch(() => undefined),
      sayGoodbye: (words) => void say(words).catch(() => undefined),
      finish: (outcome, words) => {
        line.onOutcome?.(outcome);
        leaving = true;
        void (words === "" || !hasSaidWhy ? Promise.resolve() : say(words)).catch(() => undefined).then(line.onGoodbye);
      },
      trouble: (cause) => {
        turn = beginTurn();
        void takeTrouble(cause, 1);
      },
    });
    hosted = held.voice;
    return held.keeper;
  };

  return {
    open: () => turns.start(openCall),
    hear: (ulaw) => {
      if (leaving) return;
      const pcm = decodeMulaw(ulaw);
      if (keeper !== undefined) {
        keeper.sound(pcm);
        return;
      }
      const isLoud = computePcm16Rms(pcm) >= SPEECH_LOUDNESS;
      if (!isLoud && speech.length === 0) return;
      speech.push(pcm);
      speechSamples += pcm.length;
      silentSamples = isLoud ? 0 : silentSamples + pcm.length;
      if (speechSamples >= LONGEST_UTTERANCE || silentSamples >= (hosted === undefined ? SILENCE_AFTER_UTTERANCE : SILENCE_BEFORE_HOSTED_ANSWER)) {
        const utterance = concatPcm16(speech);
        forgetSpeech();
        if (opened || !first.asks) {
          turns.hear(utterance);
        } else if (utterance.length >= SHORTEST_UTTERANCE) {
          theyHaveTalked = true;
          void writeDownWhatTheySaidMeanwhile(encodePcm16ToWav(resamplePcm16(utterance, LINE_RATE, LISTEN_RATE), LISTEN_RATE));
        }
      }
    },
    forgetSpeech,
    sayGoodbye,
    turnCount: () => turnCount,
    close: () => hosted?.close(),
  };
}
