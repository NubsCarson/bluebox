// spec/call/hold.md, "Story: Wait on hold and get through a menu"; spec/call/quick.md, "Story: Answer at once, and only when they are done"
import { Effect } from "effect";
import { vi } from "vitest";
import { openWith, sayOnlyWhoItIs } from "../src/first-words.ts";
import { answerInSentences, type HostedCall } from "../src/hosted-call.ts";
import { HostedTrouble, ANSWER_IN_A_CALL_MS } from "../src/hosted.ts";
import { LINES_OF_A_TALK } from "../src/live-call.ts";
import type { LiveNews } from "../src/live-ears.ts";
import { holdLiveConversation, type LiveConversation, type LiveLineEvent } from "../src/live-mac.ts";
import { pause } from "./harness.ts";
import { RATE, TALKERS, holdTune, madeSpeech, type Talker } from "./hold-sounds.ts";

const STEP_MS = 10;
const PIECE_MS = 100;
const SOUND_RATE = 24_000;
const MS_A_LETTER = 60;
const LONGEST_MS = 400_000;
const EARS_NOTICE_MS = 300;
const WORD_IS_WRITTEN_MS = 150;
const DRAFT_AFTER_MS = 150;
const UNFINISHED_AFTER_MS = 450;
const SAID_AFTER_MS = 300;
const LINE_CLOSES_MS = 250;

export const WISH = "Ask what time they are open tomorrow.";
export const ROBOT_FIRST = openWith("Rose", "What time are you open tomorrow?");
export const PRIYA = "Hi, Oak Street Dental, this is Priya. How can I help you?";
export const OPEN = "Tomorrow we are open from nine to four.";
export const MENU = "Thank you for calling Oak Street Dental. Please listen closely, as our menu has changed. For billing, press one. For opening hours and appointments, press two. To hear this again, press nine.";

const PREPARED: ReadonlySet<string> = new Set([ROBOT_FIRST.words, sayOnlyWhoItIs(ROBOT_FIRST.callerName).words, ...Object.values(LINES_OF_A_TALK)]);

interface SpokenWord {
  readonly word: string;
  readonly fromMs: number;
  readonly toMs: number;
  readonly isTheLast: boolean;
}

export interface EarsNews {
  readonly atMs: number;
  readonly kind: "began" | "words" | "draft" | "draft_off" | "said" | "nothing" | "pause" | "gone";
  readonly words: string;
}

export interface OurWords {
  readonly words: string;
  readonly fromMs: number;
  toMs: number;
  isWhole: boolean;
}

export interface TheirLine {
  readonly say: (words: string, how?: { readonly by?: Talker; readonly holes?: readonly (readonly [number, number])[] }) => Promise<void>;
  readonly play: (sound: Int16Array) => Promise<void>;
  readonly music: (seconds: number) => Promise<void>;
  readonly wait: (ms: number) => Promise<void>;
  readonly key: () => Promise<string>;
  readonly untilWeSpeak: (mostMs: number) => Promise<string>;
  readonly now: () => number;
}

export interface RobotCall {
  readonly other: (line: TheirLine) => Promise<void>;
  readonly brain?: (heard: string, asked: number) => { readonly afterMs?: number; readonly says?: string };
  readonly menu?: (said: string) => string;
  readonly earsLateMs?: (atMs: number) => number;
  readonly earsTell?: readonly EarsNews[];
  readonly voice?: (words: string, asked: number) => number;
}

export interface RobotReport {
  readonly ours: readonly OurWords[];
  readonly theirs: readonly { readonly words: string; readonly fromMs: number; readonly toMs: number }[];
  readonly shown: readonly { readonly atMs: number; readonly line: string }[];
  readonly news: readonly EarsNews[];
  readonly written: readonly string[];
  readonly asked: readonly { readonly atMs: number; readonly heard: string }[];
  readonly outcome: string;
  readonly isHungUpByUs: boolean;
}

function wordsIn(text: string, sound: Int16Array, { made }: Talker, atMs: number): readonly SpokenWord[] {
  const words = text.split(" ");
  const ends = words.map((_, at) => (madeSpeech(words.slice(0, at + 1).join(" "), made).length * 1000) / RATE);
  const whole = (sound.length * 1000) / RATE;
  const pauseAfter = (word = "") => (/[.?!]$/.test(word) ? 280 : word.endsWith(",") ? 140 : 0);
  return words.map((word, at) => ({ word, fromMs: atMs + (ends[at - 1] ?? 0) + pauseAfter(words[at - 1]), toMs: atMs + Math.min(whole, ends[at] ?? whole), isTheLast: /[.?!]$/.test(word) }));
}

function createInk(options: { readonly now: () => number; readonly spoken: () => readonly SpokenWord[]; readonly lateMs: (atMs: number) => number; readonly script: readonly EarsNews[] | undefined; readonly note: (news: EarsNews) => void }) {
  const { now, spoken, note } = options;
  const waiting: ({ readonly at: number; readonly fromMs: number; readonly toMs: number } | "pause")[] = [];
  let news: LiveNews | undefined;
  let arrivedAt = 0;
  let told: readonly { readonly at: number; readonly run: () => void }[] = [];
  let isOpen = false;
  let words: readonly SpokenWord[] = [];
  let written = 0;
  let voiceMs = 0;
  let quietMs = 0;
  let hasDraft = false;
  let deafUntil = 0;
  let read = 0;

  const say = (kind: EarsNews["kind"], text: string, run: (tell: LiveNews) => void) => {
    told = [
      ...told,
      {
        at: now(),
        run: () => {
          note({ atMs: now(), kind, words: text });
          if (news !== undefined) run(news);
        },
      },
    ];
  };
  const text = (count = words.length) => words.slice(0, count).map(({ word }) => word).join(" ");
  const draft = () => {
    hasDraft = true;
    const heard = text();
    if (written < words.length) {
      written = words.length;
      say("words", heard, (tell) => tell.onWords?.(heard));
    }
    say("draft", heard, (tell) => tell.onDraft(heard));
  };
  const over = () => {
    const heard = text();
    [isOpen, hasDraft, words, written, voiceMs] = [false, false, [], 0, 0];
    if (heard === "") say("nothing", "", (tell) => tell.onNothing());
    else say("said", heard, (tell) => tell.onSaid(heard));
  };
  const hear = (at: number) => {
    if (now() < deafUntil) return;
    const word = spoken().find(({ fromMs, toMs }) => at >= fromMs && at < toMs);
    if (word === undefined) {
      quietMs += STEP_MS;
      if (!isOpen) voiceMs = quietMs > EARS_NOTICE_MS ? 0 : voiceMs;
    } else {
      quietMs = 0;
      voiceMs += STEP_MS;
      if (!words.includes(word) && at >= (word.fromMs + word.toMs) / 2) words = [...words, word];
      if (hasDraft) say("draft_off", "", (tell) => tell.onDraftOff());
      hasDraft = false;
    }
    if (!isOpen && voiceMs >= EARS_NOTICE_MS) {
      isOpen = true;
      say("began", "", (tell) => tell.onBegan());
    }
    if (!isOpen) return;
    const done = words.filter(({ toMs }) => at >= toMs + WORD_IS_WRITTEN_MS).length;
    if (done > written) {
      written = done;
      const heard = text(done);
      say("words", heard, (tell) => tell.onWords?.(heard));
    }
    const isFinished = words.at(-1)?.isTheLast === true;
    const draftAfter = isFinished ? DRAFT_AFTER_MS : UNFINISHED_AFTER_MS;
    if (!hasDraft && words.length > 0 && quietMs >= draftAfter) draft();
    if (quietMs >= draftAfter + SAID_AFTER_MS) over();
  };
  return {
    open: (tell: LiveNews) => {
      news = tell;
      return {
        hear: (sound: Int16Array) => waiting.push({ at: now(), fromMs: now() - (sound.length * 1000) / 16_000, toMs: now() }),
        rest: () => {
          note({ atMs: now(), kind: "pause", words: "" });
          waiting.push("pause");
        },
        close: () => {
          news = undefined;
        },
        lateMs: () => options.lateMs(now()),
      };
    },
    step: () => {
      if (options.script !== undefined) {
        while (read < options.script.length && (options.script[read]?.atMs ?? 0) <= now()) {
          const { kind, words: heard } = options.script[read] ?? { kind: "nothing", words: "" };
          read += 1;
          note({ atMs: now(), kind, words: heard });
          if (kind === "began") news?.onBegan();
          if (kind === "words") news?.onWords?.(heard);
          if (kind === "draft") news?.onDraft(heard);
          if (kind === "draft_off") news?.onDraftOff();
          if (kind === "said") news?.onSaid(heard);
          if (kind === "nothing") news?.onNothing();
        }
        return;
      }
      for (let next = waiting[0]; next !== undefined; next = waiting[0]) {
        if (next === "pause") {
          waiting.shift();
          if (isOpen) {
            if (words.length > 0 && !hasDraft) draft();
            over();
          }
          deafUntil = now() + LINE_CLOSES_MS;
          continue;
        }
        arrivedAt = Math.max(arrivedAt, next.at + options.lateMs(next.at));
        if (arrivedAt > now()) break;
        waiting.shift();
        for (let at = next.fromMs; at < next.toMs; at += STEP_MS) hear(at);
      }
      const due = told;
      told = [];
      for (const { run } of due) run();
    },
  };
}

export async function callTheRobot(call: RobotCall): Promise<RobotReport> {
  const wasFaked = vi.isFakeTimers();
  if (!wasFaked) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
  const began = performance.now();
  const now = () => Math.round(performance.now() - began);
  const shown: { atMs: number; line: string }[] = [];
  const written: string[] = [];
  const news: EarsNews[] = [];
  const asked: { atMs: number; heard: string }[] = [];
  const ours: OurWords[] = [];
  const fetched: string[] = [];
  const theirs: { words: string; fromMs: number; toMs: number }[] = [];
  let spoken: readonly SpokenWord[] = [];
  let onTheLine: Int16Array = new Int16Array(0);
  let keys = "";
  let isOver = false;
  let isHungUpByUs = false;
  let outcome = "";
  let isSaid = false;
  let playing: { readonly id: string; readonly words: string; isWhole: boolean; ms: number; since: number | undefined }[] = [];
  const show = (line: string) => void shown.push({ atMs: now(), line: line.trim() });

  const ink = createInk({ now, spoken: () => spoken, lateMs: call.earsLateMs ?? (() => 0), script: call.earsTell, note: (one) => news.push(one) });

  const think: HostedCall["think"] = async (messages, _, onText, __, signal) => {
    const prompt = messages[0]?.content ?? "";
    const heard = messages.at(-1)?.content ?? "";
    if (prompt.startsWith("You are on a phone call for somebody.")) {
      await pause(400);
      onText(call.menu?.(heard) ?? (/opening hours and appointments, press (?:2|two)/.test(heard) ? "[KEYS 2]" : "[WAIT]"));
      return;
    }
    asked.push({ atMs: now(), heard });
    const { afterMs = 300, says = "What time are you open tomorrow?" } = call.brain?.(heard, asked.length) ?? {};
    const stopped = new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new Error("This question was stopped.")), { once: true });
    });
    await Promise.race([pause(Math.min(afterMs, ANSWER_IN_A_CALL_MS)), stopped]);
    if (afterMs > ANSWER_IN_A_CALL_MS) throw new HostedTrouble("NO_ANSWER", "The hosted service does not answer.");
    onText(says);
  };
  const hosted: HostedCall = {
    address: "http://127.0.0.1",
    voiceId: "voice",
    first: ROBOT_FIRST,
    say: async (text, onSound, signal) => {
      if (!PREPARED.has(text)) {
        fetched.push(text);
        await pause(call.voice?.(text, fetched.filter((one) => one === text).length) ?? 150);
        signal?.throwIfAborted();
      }
      onSound(new Uint8Array(Math.round((text.length * MS_A_LETTER * SOUND_RATE) / 1000) * 2).fill(30));
    },
    hear: () => Promise.resolve(""),
    hearLive: (_, tell) => ink.open(tell),
    think,
    answer: (prompt, history, onSentence, task, signal) => answerInSentences({ think }, ROBOT_FIRST, prompt, history, onSentence, task, signal),
    close: () => undefined,
  };

  const take = (event: LiveLineEvent) => conversation.take(event);
  const send = (message: Readonly<Record<string, unknown>>) => {
    const { type, id = "", text = "", pcm = "" } = message as { readonly type: string; readonly id?: string; readonly text?: string; readonly pcm?: string };
    const speech = playing.find((one) => one.id === id);
    if (type === "speak") playing.push({ id, words: text, isWhole: false, ms: 0, since: undefined });
    if (type === "sound" && speech !== undefined) speech.ms += (Buffer.from(pcm, "base64").length / 2 / SOUND_RATE) * 1000;
    if (type === "said" && speech !== undefined) speech.isWhole = true;
    if (type !== "hush") return;
    const gone = playing;
    playing = [];
    const last = ours.at(-1);
    if (last !== undefined && last.toMs === Number.POSITIVE_INFINITY) last.toMs = now();
    void pause(5).then(() => {
      for (const one of gone) take({ type: "unsaid", id: one.id });
    });
  };
  const play = () => {
    const [speech] = playing;
    if (speech === undefined || speech.ms === 0) return;
    if (speech.since === undefined) {
      speech.since = now();
      ours.push({ words: speech.words, fromMs: now(), toMs: Number.POSITIVE_INFINITY, isWhole: false });
      take({ type: "sounding", id: speech.id });
      return;
    }
    if (!speech.isWhole || now() - speech.since < speech.ms) return;
    playing = playing.slice(1);
    Object.assign(ours.at(-1) ?? {}, { toMs: now(), isWhole: true });
    take({ type: "spoke", id: speech.id });
  };

  const nothing = () => Effect.void;
  const conversation = holdLiveConversation({
    store: { recordCallTurn: nothing, noteOnCall: nothing } as unknown as LiveConversation["store"],
    options: { objective: WISH, outputDevice: "none" },
    ctx: { json: false, io: { writeOut: show, writeErr: show } } as unknown as LiveConversation["ctx"],
    callId: "call-1",
    brain: { kind: "hosted", label: "Bluebox", baseUrl: "", model: "" },
    hosted,
    relayHub: { activeAgentCount: () => Effect.succeed(0) } as unknown as LiveConversation["relayHub"],
    first: ROBOT_FIRST,
    keypad: async (pressed) => {
      await pause(1500);
      keys += pressed;
      return "AllPressed";
    },
    speech: {
      goodbye: {
        isSaid: () => isSaid,
        say: () => {
          isSaid = true;
          isHungUpByUs = true;
          isOver = true;
        },
        spoken: () => undefined,
      },
      recordTurn: (speaker, text) => written.push(`${speaker === "TurnCaller" ? "They" : "We"}: ${text}`),
      speak: (text) => conversation.bridge.speak(text),
    },
    isOver: () => isOver,
    send,
    onEnding: (how) => {
      outcome = how;
    },
    stopNow: () => undefined,
  });

  const feed = () => {
    const samples = (RATE * PIECE_MS) / 1000;
    const sound = Float32Array.from({ length: samples }, (_, i) => ((onTheLine[i] ?? 0) + (i % 5) - 2) / 32_768);
    onTheLine = onTheLine.slice(samples);
    take({ type: "line", rate: RATE, sound: Buffer.from(sound.buffer).toString("base64") });
  };

  const put = async (sound: Int16Array) => {
    onTheLine = sound;
    await pause((sound.length * 1000) / RATE);
  };
  const line: TheirLine = {
    now,
    wait: (ms) => pause(ms),
    play: put,
    music: (seconds) => put(holdTune(seconds)),
    say: async (words, { by = TALKERS.desk, holes = [] } = {}) => {
      const from = Math.ceil(now() / PIECE_MS) * PIECE_MS;
      await pause(from - now());
      const sound = madeSpeech(words, by.made);
      for (const [start, end] of holes) sound.fill(0, (start * RATE) / 1000, (end * RATE) / 1000);
      const isHeard = ({ fromMs, toMs }: SpokenWord) => holes.every(([start, end]) => (fromMs + toMs) / 2 - from < start || (fromMs + toMs) / 2 - from >= end);
      spoken = [...spoken, ...wordsIn(words, sound, by, from).filter(isHeard)];
      const one = { words, fromMs: from, toMs: from + (sound.length * 1000) / RATE };
      theirs.push(one);
      await put(sound);
    },
    key: async () => {
      while (keys === "" && !isOver) await pause(20);
      return keys;
    },
    untilWeSpeak: async (mostMs) => {
      const before = ours.length;
      const until = now() + mostMs;
      while (!isOver && now() < until && (ours.length === before || ours.at(-1)?.toMs === Number.POSITIVE_INFINITY)) await pause(20);
      return ours.slice(before).map(({ words }) => words).join(" ");
    },
  };

  let failure: unknown;
  conversation.pickedUp();
  void call
    .other(line)
    .catch((cause: unknown) => {
      failure = cause;
    })
    .finally(() => {
      isOver = true;
    });
  while (!isOver && now() < LONGEST_MS) {
    await vi.advanceTimersByTimeAsync(STEP_MS);
    if (now() % PIECE_MS === 0) feed();
    ink.step();
    play();
    await Effect.runPromise(Effect.yieldNow);
  }
  isOver = true;
  await vi.advanceTimersByTimeAsync(500);
  if (!wasFaked) vi.useRealTimers();
  if (failure !== undefined) throw new Error("The other side of the pretend call broke.", { cause: failure });
  return { ours, theirs, shown, news, written, asked, outcome, isHungUpByUs };
}

export async function robotOffice(line: TheirLine, { musicSeconds = 12, startsAfterMs = 1000, holes }: { readonly musicSeconds?: number; readonly startsAfterMs?: number; readonly holes?: readonly (readonly [number, number])[] } = {}): Promise<void> {
  const by = TALKERS.announcer;
  await line.wait(startsAfterMs);
  await line.say(MENU, { by });
  await line.key();
  await line.wait(2000);
  await line.say("Please hold. Somebody will be with you shortly.", { by });
  await line.music(musicSeconds);
  await line.say("Your call is important to us. Please stay on the line.", { by });
  await line.music(musicSeconds);
  await line.wait(1000);
  await line.say(PRIYA);
  await line.wait(10_000);
  await line.say(OPEN, holes === undefined ? {} : { holes });
  await line.wait(8000);
  await line.say("You are very welcome! Bye! Okay, bye now! Have a good one! Bye bye!");
  await line.wait(8000);
}

export function longestWait({ ours, theirs }: RobotReport, fromMs = 0): number {
  const all = [...ours, ...theirs].toSorted((a, b) => a.fromMs - b.fromMs);
  return Math.max(
    0,
    ...theirs
      .filter((one) => one.fromMs >= fromMs)
      .map(({ toMs }) => {
        const isCovered = all.some((one) => one.fromMs <= toMs && one.toMs > toMs);
        const next = all.find((one) => one.fromMs > toMs);
        return isCovered || next === undefined ? 0 : Math.round(next.fromMs - toMs);
      }),
  );
}

export function told({ ours, theirs, shown, news, asked }: RobotReport): string {
  const all = [
    ...ours.map(({ words, fromMs, toMs, isWhole }) => ({ at: fromMs, what: `                        BLUEBOX ${words}${isWhole ? "" : " [cut]"} (until ${String(toMs)})` })),
    ...theirs.map(({ words, fromMs, toMs }) => ({ at: fromMs, what: `THEY ${words} (until ${String(Math.round(toMs))})` })),
    ...shown.map(({ line, atMs }) => ({ at: atMs, what: `            ${line}` })),
    ...news.map(({ kind, words, atMs }) => ({ at: atMs, what: `      ears ${kind} ${words}` })),
    ...asked.map(({ heard, atMs }) => ({ at: atMs, what: `            brain asked: ${heard}` })),
  ];
  return all.sort((a, b) => a.at - b.at).map(({ at, what }) => `${(at / 1000).toFixed(2).padStart(7)} ${what}`).join("\n");
}
