// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/voice/index.md, "Story: Speak, listen and think with my own Bluebox key"
import fs from "node:fs";
import path from "node:path";
import { CLOUD_ADDRESS, CLOUD_BRAIN_MODEL, CLOUD_LIMITS, Call, DEFAULT_LOCAL_VOICES, HomeRules, sha256Hex } from "@bluebox/core";
import { computePcm16Rms, encodePcm16ToWav, writePrivateFile } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import type { ChatTurnMessage } from "./commands/brain.ts";
import { GENERAL_QUESTION, madeUpIn, openWith, questionPrompt, readQuestion, sayOnlyWhoItIs, type FirstWords } from "./first-words.ts";
import {
  ANSWER_IN_A_CALL_MS,
  ANSWER_MS,
  HostedTrouble,
  connectHosted,
  isRefusal,
  needHostedAccess,
  notForACall,
  readPickedVoice,
  thinkWhole,
  type HostedAccess,
  type HostedEngines,
  type HostedVoiceEntry,
} from "./hosted.ts";
import { openLiveEars, type LiveEars, type LiveNews } from "./live-ears.ts";
import { isOnlyAGoodbye } from "./live-words.ts";
import { isOftenInvented } from "./hold/words.ts";
import { onlyWhatFits, whenNothingFits } from "./only-what-fits.ts";
import { createSentenceCutter } from "./sentences.ts";
import { inTheirOwnWords, lostFrom } from "./their-message.ts";
import { FREE_CALL_GOODBYE } from "./free-call.ts";
import { KEEPS_NO_RECORDING, noItIsAnAi, yesItIsAnAi } from "./the-truth.ts";
import { keepToTheWish, whatDoesNotFit } from "./wish-fit.ts";

export const SOUND_RATE = CLOUD_LIMITS.speechSampleRate;
export const SORRY_GOODBYE = "I am sorry, I have to hang up now. Goodbye.";
export const SAY_AGAIN = "Sorry, I did not catch that. Could you say it again?";
export const ONE_MOMENT = "One moment, please.";
export const THANKS_GOODBYE = "Thank you. Goodbye.";

const MADE_BY_AI = "This sound was made by AI (Bluebox).";
export const VOICE_LINES_FOLDER = "voice-lines";
const STANDARD_NAMES: ReadonlySet<string> = new Set([
  "",
  "alloy",
  "echo",
  "fable",
  "onyx",
  "nova",
  "shimmer",
  ...DEFAULT_LOCAL_VOICES.map(({ voiceId }) => voiceId),
]);
const MOST_REPLY_TOKENS = 600;
const QUESTION_TRIES = 2;
const WRITE_IT_NOW = "Write the question now.";
const LINES_AT_ONCE = 2;
const LATER_TRIES = 5;
const LATER_AFTER_MS = 2_000;
const WE_WAIT = /\b(?:I['\u2019]ll|I will|I can) (?:wait|hold)\b/i;
const EARS_RATE = 16_000;
const LEAST_BYTES_A_LETTER = 960;
const SOFTEST_LINE = 0.001;

export interface HostedCall {
  readonly address: string;
  readonly voiceId: string;
  readonly first: FirstWords;
  readonly say: (text: string, onSound: (pcm: Uint8Array) => void, signal?: AbortSignal) => Promise<void>;
  readonly hear: (wav: Uint8Array) => Promise<string>;
  readonly hearLive?: (rate: number, news: LiveNews) => LiveEars;
  readonly think: HostedEngines["think"];
  readonly answer: (
    systemPrompt: string,
    history: readonly ChatTurnMessage[],
    onSentence: (sentence: string) => void,
    task: string,
    signal?: AbortSignal,
  ) => Promise<{ readonly spoken: string; readonly endCall: boolean; readonly latencyMs: number }>;
  readonly isFree?: boolean;
  readonly close: () => void;
}

export function forgetFetchedLines(dataDir: string): void {
  fs.rmSync(path.join(dataDir, VOICE_LINES_FOLDER), { recursive: true, force: true });
}

// spec/core/home.md, "Story: Pick who speaks for me and see what I have left / The picked voice speaks while it is there, and there is always one that speaks if there is any"
function usualVoice(voices: readonly HostedVoiceEntry[], picked: string): HostedVoiceEntry | undefined {
  const chosen = voices.find(({ id }) => id === picked);
  const [newest] = voices.filter(({ kind }) => kind === "own").sort((a, b) => b.createdAt - a.createdAt);
  const ready = voices.find(({ kind }) => kind === "ready");
  const speaker = HomeRules.whoSpeaks(chosen !== undefined, newest !== undefined, ready !== undefined);
  return { ThePickedVoice: chosen, TheNewestOwnVoice: newest, TheFirstReadyVoice: ready, NoVoiceYet: undefined }[speaker];
}

export function pickVoice(voices: readonly HostedVoiceEntry[], wanted: string, picked = ""): HostedVoiceEntry {
  const named = voices.find(({ id }) => id === wanted);
  if (named !== undefined) return named;
  const usual = usualVoice(voices.filter(({ needsPlan }) => needsPlan !== true), picked) ?? usualVoice(voices, picked);
  if (usual === undefined) {
    throw new HostedTrouble("NOT_FOUND", `You have no voice yet. Make one on ${CLOUD_ADDRESS}/voice first.`);
  }
  if (!STANDARD_NAMES.has(wanted)) {
    throw new HostedTrouble("NOT_FOUND", `You have no voice with the id "${wanted}". Your voices: ${voices.map(({ id, name }) => `${id} (${name})`).join(", ")}`);
  }
  return usual;
}

export function samplesOf(pcm: Uint8Array): Int16Array {
  const copy = new Uint8Array(pcm);
  return new Int16Array(copy.buffer, 0, Math.floor(copy.byteLength / 2));
}

export function wavMadeByAi(samples: Int16Array, rate: number): Uint8Array {
  const words = Buffer.from(`${MADE_BY_AI}${"\0".repeat(2 - (MADE_BY_AI.length % 2))}`, "latin1");
  const head = Buffer.alloc(20);
  head.write("LIST", 0, "latin1");
  head.writeUInt32LE(words.length + 12, 4);
  head.write("INFOICMT", 8, "latin1");
  head.writeUInt32LE(words.length, 16);
  const file = Buffer.concat([encodePcm16ToWav(samples, rate, 1), head, words]);
  file.writeUInt32LE(file.length - 8, 4);
  return new Uint8Array(file);
}

function isWholeLine(text: string, pcm: Uint8Array): boolean {
  if (pcm.byteLength % 2 !== 0 || pcm.byteLength < text.length * LEAST_BYTES_A_LETTER) return false;
  return computePcm16Rms(samplesOf(pcm)) >= SOFTEST_LINE;
}

async function onceMore<A>(ask: () => Promise<A>): Promise<A> {
  try {
    return await ask();
  } catch (cause: unknown) {
    if (isRefusal(cause)) throw cause;
    return ask();
  }
}

async function fetchSound(engines: HostedEngines, text: string, voiceId: string): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  await engines.speak(text, voiceId, (part) => parts.push(part));
  const pcm = new Uint8Array(Buffer.concat(parts));
  if (!isWholeLine(text, pcm)) throw new HostedTrouble("NO_ANSWER", "The hosted voice sent no usable sound.");
  return pcm;
}

function fileOfALine(address: string, dataDir: string, text: string, voiceId: string): string {
  return path.join(dataDir, VOICE_LINES_FOLDER, `${sha256Hex(`${address}|${voiceId}|${text}`)}.pcm`);
}

export function isFetchedLine(address: string, dataDir: string, text: string, voiceId: string): boolean {
  return fs.existsSync(fileOfALine(address, dataDir, text, voiceId));
}

export async function fetchLine(engines: HostedEngines, dataDir: string, text: string, voiceId: string): Promise<Uint8Array> {
  const file = fileOfALine(engines.address, dataDir, text, voiceId);
  if (fs.existsSync(file)) {
    const kept = new Uint8Array(fs.readFileSync(file));
    if (isWholeLine(text, kept)) return kept;
  }
  const pcm = await fetchSound(engines, text, voiceId);
  writePrivateFile(file, pcm);
  return pcm;
}

function inQuotes(words: readonly string[], between: "or" | "and"): string {
  return words.map((word) => `"${word}"`).join(` ${between} `);
}

export async function askInOneBreath(engines: HostedEngines, callerName: string, task: string): Promise<FirstWords> {
  const theirs = inTheirOwnWords(callerName, task);
  let prompt = questionPrompt(callerName, task);
  for (let triesLeft = QUESTION_TRIES - 1; ; triesLeft -= 1) {
    const answer = await thinkWhole(engines, prompt, WRITE_IT_NOW, MOST_REPLY_TOKENS, 0.2);
    const question = readQuestion({ callerName }, answer, task);
    const lost = question === "" ? [] : lostFrom(question, task);
    const next = Call.firstRequest(theirs !== "", question !== "", lost.length === 0, triesLeft);
    if (next !== "WriteItOnceMore") return openWith(callerName, { TheirOwnWords: theirs, WhatTheBrainWrote: question, AskForHelp: GENERAL_QUESTION }[next]);
    const wrong = madeUpIn(answer, task);
    if (wrong.length > 0) prompt = `${prompt}\nDo not write ${inQuotes(wrong, "or")}: ${callerName} did not write that.`;
    if (lost.length > 0) prompt = `${prompt}\nWrite ${inQuotes(lost, "and")}, too: ${callerName} wrote that.`;
  }
}

export async function onlyIfTheBrainAnswers(engines: HostedEngines, first: FirstWords): Promise<FirstWords> {
  await engines.think([{ role: "user", content: "Say only: ready" }], MOST_REPLY_TOKENS, () => undefined);
  return first;
}

export function answersNothing(history: readonly ChatTurnMessage[]): boolean {
  const { role, content = "" } = history.at(-1) ?? {};
  const ours = history.findLast((turn) => turn.role === "assistant")?.content ?? "";
  return role === "user" && WE_WAIT.test(ours) && content.split(/(?<=[.!?])\s+/).every(isOftenInvented);
}

export async function answerInSentences(
  engines: Pick<HostedEngines, "think">,
  first: FirstWords,
  systemPrompt: string,
  history: readonly ChatTurnMessage[],
  onSentence: (sentence: string) => void,
  task = "",
  signal?: AbortSignal,
): Promise<{ readonly spoken: string; readonly endCall: boolean; readonly latencyMs: number }> {
  if (answersNothing(history)) return { spoken: "", endCall: false, latencyMs: 0 };
  const { role, content: heard = "" } = history.at(-1) ?? {};
  if (role === "user" && isOnlyAGoodbye(heard)) {
    onSentence(THANKS_GOODBYE);
    return { spoken: THANKS_GOODBYE, endCall: true, latencyMs: 0 };
  }
  const startedAt = performance.now();
  let latencyMs: number | undefined;
  const speak = (sentence: string) => {
    latencyMs ??= Math.round(performance.now() - startedAt);
    onSentence(sentence);
  };
  const misfit = whatDoesNotFit(first.callerName, task, history);
  const kept = misfit === undefined ? undefined : keepToTheWish(misfit);
  const fits = onlyWhatFits(first, role === "user" ? heard : "");
  let hadWords = false;
  const cutter = createSentenceCutter(speak, (sentence) => {
    hadWords = true;
    const fitting = fits(sentence);
    return kept === undefined ? fitting : kept.mayBeSaid(fitting);
  });
  const prompt = misfit === undefined ? systemPrompt : `${systemPrompt}\n${misfit.warning}`;
  let isWhole = true;
  try {
    await engines.think([{ role: "system", content: prompt }, ...history], MOST_REPLY_TOKENS, cutter.add, undefined, signal);
  } catch (cause: unknown) {
    if (latencyMs === undefined) throw cause;
    isWhole = false;
  }
  const { spoken, endCall } = cutter.finish(isWhole);
  const isSilent = spoken === "" && !endCall && hadWords && kept === undefined;
  const missing = kept?.stillToSay() ?? (isSilent ? whenNothingFits(first, SAY_AGAIN) : "");
  if (missing !== "") speak(missing);
  const all = [spoken, missing].filter((words) => words !== "").join(" ");
  const isOver = kept?.endCall(endCall) ?? endCall;
  if (all === "" && !isOver) throw new HostedTrouble("NO_ANSWER", "The brain gave an empty answer.");
  return { spoken: all, endCall: isOver, latencyMs: latencyMs ?? Math.round(performance.now() - startedAt) };
}

function withVoice(engines: HostedEngines, voiceId: string, first: FirstWords, lines: ReadonlyMap<string, Uint8Array>): HostedCall {
  return {
    address: engines.address,
    voiceId,
    first,
    say: async (text, onSound, signal) => {
      const fetched = lines.get(text);
      if (fetched === undefined) await engines.speak(text, voiceId, onSound, signal);
      else onSound(fetched);
    },
    hear: (wav) => engines.hear(wav),
    think: engines.think,
    answer: (systemPrompt, history, onSentence, task, signal) => answerInSentences(engines, first, systemPrompt, history, onSentence, task, signal),
    close: engines.close,
  };
}

export async function openHostedTalk(access: HostedAccess, voiceId: string, picked = ""): Promise<HostedCall> {
  const engines = connectHosted(notForACall(access));
  try {
    return withVoice(engines, pickVoice(await engines.voices(), voiceId, picked).id, sayOnlyWhoItIs(""), new Map());
  } catch (cause: unknown) {
    engines.close();
    throw cause;
  }
}

export async function fetchOpening(dataDir: string, access: HostedAccess, text: string): Promise<Uint8Array> {
  const engines = connectHosted(access);
  try {
    const { id } = pickVoice(await engines.voices(), "", readPickedVoice(dataDir));
    return wavMadeByAi(samplesOf(await fetchLine(engines, dataDir, text, id)), SOUND_RATE);
  } finally {
    engines.close();
  }
}

export async function openHostedCall(options: {
  readonly dataDir: string;
  readonly access?: HostedAccess;
  readonly voiceId: string;
  readonly begin: (engines: HostedEngines) => Promise<FirstWords>;
  readonly callerName: string;
  readonly goodbyes: readonly string[];
}): Promise<HostedCall> {
  let mostWaitMs = ANSWER_MS;
  const { access = needHostedAccess(options.dataDir) } = options;
  const engines = connectHosted(access, () => mostWaitMs);
  const lines = new Map<string, Uint8Array>();
  try {
    const [voices, money] = await Promise.all([engines.voices(), engines.money()]);
    const isFree = money?.hasPlan === false && money.freeCall?.answer === "ItIsThere";
    const { id: voiceId } = pickVoice(voices, options.voiceId, readPickedVoice(options.dataDir));
    const { callerName } = options;
    const wanted = [SORRY_GOODBYE, ...(isFree ? [FREE_CALL_GOODBYE] : []), ...options.goodbyes, sayOnlyWhoItIs(callerName).words, SAY_AGAIN, ONE_MOMENT, THANKS_GOODBYE, yesItIsAnAi({ callerName }), noItIsAnAi({ callerName }), KEEPS_NO_RECORDING];
    const missing: string[] = [];
    let isOver = false;
    const fetchOne = async (text: string) => lines.set(text, await fetchLine(engines, options.dataDir, text, voiceId));
    const fetchNext = async (): Promise<void> => {
      for (let text = wanted.shift(); text !== undefined; text = wanted.shift()) {
        const line = text;
        try {
          await onceMore(() => fetchOne(line));
        } catch (cause: unknown) {
          if (isRefusal(cause) || line === SORRY_GOODBYE) throw cause;
          missing.push(line);
        }
      }
    };
    const fetchLater = async (text: string): Promise<void> => {
      for (let tries = 0; tries < LATER_TRIES && !lines.has(text); tries += 1) {
        await Effect.runPromise(Effect.sleep(Duration.millis(LATER_AFTER_MS)));
        if (isOver) return;
        await fetchOne(text).catch(() => undefined);
      }
    };
    const fetchOpeningWords = async (): Promise<FirstWords> => {
      const first = await onceMore(() => options.begin(engines));
      lines.set(first.words, await onceMore(() => fetchSound(engines, first.words, voiceId)));
      return first;
    };
    const [first] = await Promise.all([
      fetchOpeningWords(),
      onceMore(() => engines.hear(encodePcm16ToWav(new Int16Array(EARS_RATE / 2), EARS_RATE, 1))),
      ...Array.from({ length: LINES_AT_ONCE }, fetchNext),
    ]);
    mostWaitMs = ANSWER_IN_A_CALL_MS;
    for (const line of missing) void fetchLater(line);
    const names = callerName === "" ? [] : [callerName];
    const close = () => {
      isOver = true;
      engines.close();
    };
    return { ...withVoice(engines, voiceId, first, lines), close, isFree, hearLive: (rate, news) => openLiveEars(access, { rate, names }, news) };
  } catch (cause: unknown) {
    engines.close();
    throw cause;
  }
}

export interface Turn {
  readonly start: () => void;
  readonly done: () => void;
  readonly wordsAfter: (cause: unknown) => "nothing" | "ask-again" | "goodbye";
}

export function createTroubleCounter(): () => Turn {
  let failedInARow = 0;
  let lastWentWell = false;
  const lookBack = () => {
    if (lastWentWell) failedInARow = 0;
  };
  return () => {
    let hasFailed = false;
    lookBack();
    return {
      start: lookBack,
      done: () => {
        if (!hasFailed) lastWentWell = true;
      },
      wordsAfter: (cause) => {
        if (hasFailed && !isRefusal(cause)) return "nothing";
        const words = Call.wordsAfterTurn(isRefusal(cause) ? "TurnRefused" : "TurnFailed", failedInARow);
        if (!hasFailed) failedInARow += 1;
        hasFailed = true;
        lastWentWell = false;
        return words === "AskAgain" ? "ask-again" : "goodbye";
      },
    };
  };
}

export function describeHostedBrain(address: string) {
  return { kind: "hosted", label: "Bluebox", baseUrl: address, model: CLOUD_BRAIN_MODEL } as const;
}
