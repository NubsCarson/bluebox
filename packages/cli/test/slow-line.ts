// spec/call/hold.md, "Story: Wait on hold and get through a menu / Whoever talks while Bluebox speaks is heard from the first word"
import { createHoldKeeper, type HoldHost, type HoldKeeper } from "../src/hold/keeper.ts";
import type { LiveHeard, LiveLine } from "../src/hold/ears.ts";
import { KEEPER_RATE, createLineReader } from "../src/hold/line-sound.ts";
import { RATE, TALKERS, atLoudness, chance, holdTune, join, madeSpeech, quiet } from "./hold-sounds.ts";
import { thinOut, wordsHeard, type Voice } from "./pretend-ears.ts";

const PIECE = RATE / 10;
const PIECE_MS = 100;
const LOOKS_A_PIECE = 5;
const TURNS_TO_SETTLE = 40;
const HEADER = 44;
const { made } = TALKERS.desk;

export interface Saying {
  readonly atMs: number;
  readonly words: string;
  readonly decibels?: number;
}

export interface SlowCall {
  readonly they: readonly Saying[];
  readonly music?: { readonly fromMs: number; readonly seconds: number };
  readonly we?: readonly { readonly fromMs: number; readonly toMs: number }[];
  readonly lastsMs: number;
  readonly earsMs?: number;
  readonly looksAfterMs?: number;
  readonly lateBy?: (atMs: number) => number;
  readonly liveEarsTell?: readonly { readonly atMs: number; readonly heard: LiveHeard }[];
  readonly isOnTheMac?: boolean;
  readonly host?: Partial<HoldHost>;
}

type What = "greet" | "answer";

export interface SlowReport {
  readonly did: readonly { readonly atMs: number; readonly what: What; readonly words: string }[];
  readonly pieces: readonly string[];
  readonly line: Int16Array;
  readonly playedLive: Int16Array;
  readonly said: (what: What) => readonly string[];
}

export function voiceFor(text: string): Voice {
  const words = text.split(" ");
  return { words, endsAt: words.map((_, at) => madeSpeech(words.slice(0, at + 1).join(" "), made).length / RATE), thin: thinOut(madeSpeech(text, made), RATE) };
}

function lineOf({ they, music, lastsMs }: SlowCall): Int16Array {
  const line = quiet(lastsMs);
  if (music !== undefined) line.set(holdTune(music.seconds), Math.round((music.fromMs * RATE) / 1000));
  for (const { atMs, words, decibels = -20 } of they) line.set(atLoudness(madeSpeech(words, made), decibels), Math.round((atMs * RATE) / 1000));
  const crackle = chance(7);
  return line.map((sample) => sample + Math.round((crackle() - 0.5) * 24));
}

export async function slowCall(call: SlowCall): Promise<SlowReport> {
  const { they, we = [], lastsMs, earsMs = 40, looksAfterMs = 0, lateBy = () => 0 } = call;
  const voices = they.map(({ words }) => voiceFor(words));
  const line = lineOf(call);
  const did: { readonly atMs: number; readonly what: What; readonly words: string }[] = [];
  const pieces: string[] = [];
  const timers: { readonly atMs: number; readonly run: () => void }[] = [];
  let playedLive: Int16Array = new Int16Array(0);
  let whole: Int16Array = new Int16Array(0);
  let now = 0;
  const after = (ms: number) => new Promise<void>((resolve) => timers.push({ atMs: now + ms, run: resolve }));
  const note = (what: What) => (words: string) => did.push({ atMs: now, what, words });
  const nothing = () => undefined;
  const live: LiveLine = {
    play: (sound) => {
      playedLive = join(playedLive, sound);
    },
    rest: nothing,
    close: nothing,
  };
  const keeper: HoldKeeper = createHoldKeeper({
    now: () => now,
    errand: "Ask for a table",
    holdMinutes: 0,
    openAfterMs: lastsMs,
    rate: KEEPER_RATE,
    isOnTheMac: call.isOnTheMac !== false,
    ...(call.liveEarsTell === undefined
      ? {}
      : {
          listen: (tell) => {
            for (const { atMs, heard } of call.liveEarsTell ?? []) timers.push({ atMs, run: () => tell(heard) });
            return live;
          },
        }),
    isTrue: () => true,
    hear: async (wav) => {
      const words = wordsHeard(new Int16Array(wav.slice(HEADER).buffer), KEEPER_RATE, voices);
      pieces.push(words);
      await after(earsMs);
      return words;
    },
    think: () => Promise.resolve("[WAIT]"),
    greet: note("greet"),
    answer: note("answer"),
    introduce: nothing,
    theyStopped: nothing,
    heardNothing: nothing,
    log: nothing,
    say: nothing,
    sayGoodbye: nothing,
    press: () => Promise.resolve("AsSound"),
    show: nothing,
    recorded: nothing,
    finish: nothing,
    trouble: (cause) => {
      throw cause;
    },
    ...call.host,
  });
  const read = createLineReader((pcm) => {
    whole = join(whole, pcm);
    keeper.sound(pcm);
  });
  const settle = async () => {
    for (let turn = 0; turn < TURNS_TO_SETTLE; turn += 1) await Promise.resolve();
  };
  keeper.pickedUp();
  const waiting = Array.from({ length: Math.floor(line.length / PIECE) }, (_, at) => ({
    comesAtMs: (at + 1) * PIECE_MS + lateBy((at + 1) * PIECE_MS),
    sound: Float32Array.from(line.subarray(at * PIECE, (at + 1) * PIECE), (sample) => sample / 32_768),
  }));
  for (now = PIECE_MS / LOOKS_A_PIECE; now <= lastsMs; now += PIECE_MS / LOOKS_A_PIECE) {
    for (const timer of timers.filter(({ atMs }) => atMs <= now)) {
      timers.splice(timers.indexOf(timer), 1);
      timer.run();
    }
    await settle();
    keeper.speaking(we.some(({ fromMs, toMs }) => now > fromMs && now <= toMs));
    if (now % PIECE_MS === looksAfterMs) keeper.tick();
    while (waiting[0] !== undefined && waiting[0].comesAtMs <= now) {
      const sound = waiting.shift()?.sound ?? new Float32Array(0);
      read({ type: "line", rate: RATE, sound: Buffer.from(new Uint8Array(sound.buffer)).toString("base64") });
    }
    await settle();
  }
  keeper.close();
  return { did, pieces, line: whole, playedLive, said: (what) => did.filter((one) => one.what === what).map(({ words }) => words) };
}
