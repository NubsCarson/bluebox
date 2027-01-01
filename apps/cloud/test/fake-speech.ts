import { randomBytes } from "node:crypto";
import { Effect } from "effect";
import { PLAIN_WORDS } from "../src/voices/words.ts";
import { standIn, type Heard, type Said, type StandIn } from "./stand-in.ts";

export type Mood = "well" | "refuses" | "says nothing" | "is slow" | "breaks halfway";

type Fields = Readonly<Record<string, unknown>>;

export const VOICE_KEY = "fake-voice-key";
export const SOUND_BYTES = 4_800;
export const ANY_SENTENCE = [
  "My name is my own, this is my voice, and I agree that Bluebox makes a copy of it. My words are",
  ...PLAIN_WORDS,
  ...PLAIN_WORDS,
  ...PLAIN_WORDS,
].join(" ");

const NOVA = "@cf/deepgram/nova-3";
const PARTS = 3;
const tone = new Uint8Array(Int16Array.from({ length: SOUND_BYTES / PARTS / 2 }, (_, at) => 8_000 * Math.sin(at / 8)).buffer);

export interface FakeSpeech extends StandIn {
  readonly asked: readonly { readonly model: string; readonly input: Fields }[];
  readonly voices: ReadonlyMap<string, Buffer>;
  readonly spoken: () => number;
  readonly feel: (mood: Mood) => void;
  readonly hear: (words: string | ((input: Fields) => string)) => void;
}

export function voiceVars(speech: FakeSpeech): Readonly<Record<string, string>> {
  return { CLOUD_SPEECH_API: speech.url, CLOUD_VOICE_KIND: "own", CLOUD_VOICE_API: speech.url, CLOUD_VOICE_KEY: VOICE_KEY };
}

function askedInAddress(path: string): Fields {
  return Object.fromEntries(new URL(path, "http://127.0.0.1").searchParams);
}

const pause = () => Effect.runPromise(Effect.sleep("700 millis"));

export async function startSpeech(port = 0): Promise<FakeSpeech> {
  const asked: { readonly model: string; readonly input: Fields }[] = [];
  const voices = new Map<string, Buffer>();
  let mood: Mood = "well";
  let wordsIn: (input: Fields) => string = () => "Hello from the file.";
  let spoken = 0;

  async function* sound(feeling: Mood): AsyncGenerator<Uint8Array> {
    for (let part = 0; part < PARTS; part += 1) {
      if (part > 0 && feeling === "is slow") await pause();
      if (part > 0 && feeling === "breaks halfway") {
        await Effect.runPromise(Effect.sleep("50 millis"));
        throw new Error("The voice service broke off");
      }
      yield tone;
    }
    spoken += 1;
  }

  const voiceService = ({ method, path, body, bearer }: Heard): Said => {
    if (bearer !== VOICE_KEY) return { status: 401 };
    const [, , id = ""] = path.split("/");
    if (path === "/health") return { body: JSON.stringify({ ok: true, engine: "fake", sample_rate: 24_000, mark: "off" }) };
    if (path === "/voices/clone") {
      if (mood === "says nothing") return {};
      const made = randomBytes(16).toString("hex");
      voices.set(made, body);
      return { body: JSON.stringify({ id: made }) };
    }
    if (method === "DELETE") {
      voices.delete(id);
      return { status: 204, body: "" };
    }
    const { voice } = JSON.parse(body.toString("utf8")) as { readonly voice: { readonly id: string } };
    if (!voices.has(voice.id)) return { status: 404 };
    return { type: "audio/pcm", body: mood === "says nothing" ? new Uint8Array(0) : sound(mood) };
  };

  const server = await standIn(async (heard) => {
    const model = heard.path.slice(1);
    const isJson = heard.body[0] === 123;
    const input = isJson ? (JSON.parse(heard.body.toString("utf8")) as Fields) : askedInAddress(heard.path);
    asked.push({ model, input });
    if (mood === "is slow") await pause();
    if (mood === "refuses") return { status: 500 };
    if (model.startsWith(NOVA)) {
      const results = { channels: [{ alternatives: [{ transcript: wordsIn(input), confidence: 0.99, words: [] }] }] };
      return { body: JSON.stringify(mood === "says nothing" ? {} : { results }) };
    }
    if (model.includes("whisper")) {
      return { body: JSON.stringify(mood === "says nothing" ? {} : { text: ` ${wordsIn(input)} `, word_count: 4 }) };
    }
    return voiceService(heard);
  }, port);
  return {
    ...server,
    asked,
    voices,
    spoken: () => spoken,
    feel: (next) => {
      mood = next;
    },
    hear: (next) => {
      wordsIn = typeof next === "string" ? () => next : next;
    },
  };
}
