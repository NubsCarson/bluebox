// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import { AI_DISCLOSURE_LINE } from "@bluebox/core";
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
import { Effect } from "effect";
import {
  discoverLiveBrain,
  generateBrainReply,
  type ChatTurnMessage,
  type DiscoverBrainOptions,
  type DiscoveredBrain,
} from "./commands/brain.ts";
import { recordCallTrouble } from "./context.ts";
import { askConnectedAgent, type CallerRelay } from "./relay.ts";

const LINE_RATE = 8000;
const LISTEN_RATE = 16_000;
const LOWEST_WAV_RATE = 8000;
const HIGHEST_WAV_RATE = 96_000;
const SPEECH_LOUDNESS = 0.015;
const SHORTEST_UTTERANCE = 1600;
const LONGEST_UTTERANCE = 120_000;
const SILENCE_AFTER_UTTERANCE = 4400;
const MAX_WAITING_UTTERANCES = 4;
const MAX_HISTORY_TURNS = 14;
const FAILED_TURNS_BEFORE_HANGUP = 2;

export interface PhoneLine {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly relayHub: CallerRelay | undefined;
  readonly call: { readonly callId: string; readonly voiceId: string; readonly objective: string };
  readonly brain?: DiscoverBrainOptions;
  readonly isOpen: () => boolean;
  readonly sendAudio: (ulaw: Uint8Array) => Promise<void> | void;
  readonly giveUp: (trouble: string) => void;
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
}

function wavToLineAudio(wav: Uint8Array): Uint8Array {
  const decoded = decodeWavToPcm16(wav);
  if (decoded === undefined || decoded.sampleRate < LOWEST_WAV_RATE || decoded.sampleRate > HIGHEST_WAV_RATE) {
    return new Uint8Array(0);
  }
  return encodeMulaw(resamplePcm16(decoded.samples, decoded.sampleRate, LINE_RATE));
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

export function createPhoneConversation(line: PhoneLine): PhoneConversation {
  const { store, voiceClient, call } = line;
  let brain: DiscoveredBrain | undefined;
  let history: readonly ChatTurnMessage[] = [];
  let turnCount = 0;
  let opened = false;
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
    const { requireDisclosure } = await Effect.runPromise(store.policyMachine.get());
    if (requireDisclosure) await say(AI_DISCLOSURE_LINE);
    opened = true;
  };

  const askBrain = async (heard: string): Promise<{ readonly spoken: string; readonly endCall: boolean }> => {
    const { callId, objective } = call;
    brain ??= (await discoverLiveBrain(line.brain)).selected;
    const agentReply = await askConnectedAgent({ relayHub: line.relayHub, brain, callId, heard, objective });
    if (agentReply !== undefined) return agentReply;
    remember("user", heard);
    const { requireDisclosure } = await Effect.runPromise(store.policyMachine.get());
    const systemPrompt = [
      `You are an AI voice assistant on a live phone call. Objective: ${objective}`,
      requireDisclosure ? `The call already opened with: "${AI_DISCLOSURE_LINE}" Do not say it again.` : "",
      "Respond naturally in 1-2 short sentences (under 180 characters), zero markdown.",
      "Append [END_CALL] when saying goodbye.",
    ]
      .filter(Boolean)
      .join(" ");
    const reply = await generateBrainReply(brain, systemPrompt, history);
    if (reply.spoken) remember("assistant", reply.spoken);
    return reply;
  };

  const takeTurn = async (pcm8k: Int16Array) => {
    if (pcm8k.length < SHORTEST_UTTERANCE || !line.isOpen()) return;
    await openCall();
    const stt = await Effect.runPromise(
      voiceClient.transcribe({
        audio: encodePcm16ToWav(resamplePcm16(pcm8k, LINE_RATE, LISTEN_RATE), LISTEN_RATE),
        sampleRate: LISTEN_RATE,
        language: "en",
      }),
    );
    const heard = stt.text.trim();
    if (heard.replace(/[^a-zA-Z0-9]/g, "").length < 2) return;
    await recordTurn("TurnCaller", heard);
    const { spoken, endCall } = await askBrain(heard);
    if (!spoken || !line.isOpen() || leaving) return;
    await say(spoken);
    if (endCall && !leaving) line.onGoodbye();
  };

  const turns = createTurnQueue(takeTurn, async (error, inARow) => {
    const trouble = await recordCallTrouble(store, call.callId, error);
    line.onTrouble(trouble);
    if (!opened || inARow >= FAILED_TURNS_BEFORE_HANGUP) line.giveUp(trouble);
  });

  return {
    open: () => turns.start(openCall),
    hear: (ulaw) => {
      if (leaving) return;
      const pcm = decodeMulaw(ulaw);
      const isLoud = computePcm16Rms(pcm) >= SPEECH_LOUDNESS;
      if (!isLoud && speech.length === 0) return;
      speech.push(pcm);
      speechSamples += pcm.length;
      silentSamples = isLoud ? 0 : silentSamples + pcm.length;
      if (speechSamples >= LONGEST_UTTERANCE || silentSamples >= SILENCE_AFTER_UTTERANCE) {
        const utterance = concatPcm16(speech);
        forgetSpeech();
        turns.hear(utterance);
      }
    },
    forgetSpeech,
    sayGoodbye,
    turnCount: () => turnCount,
  };
}
