import { standIn, type StandIn } from "./stand-in.ts";

export type Mood = "well" | "refuses" | "says nothing" | "is slow";

export interface FakeSpeech extends StandIn {
  readonly asked: readonly { readonly model: string; readonly input: Readonly<Record<string, unknown>> }[];
  readonly feel: (mood: Mood) => void;
}

export async function startSpeech(port = 0): Promise<FakeSpeech> {
  const asked: { readonly model: string; readonly input: Readonly<Record<string, unknown>> }[] = [];
  let mood: Mood = "well";
  let slowness = Promise.withResolvers<void>();
  const server = await standIn(async ({ path, body }) => {
    const model = path.slice(1);
    asked.push({ model, input: JSON.parse(body.toString("utf8")) as Readonly<Record<string, unknown>> });
    if (mood === "is slow") await slowness.promise;
    if (mood === "refuses") return { status: 500 };
    if (model.includes("whisper")) {
      return { body: JSON.stringify(mood === "says nothing" ? {} : { text: " Hello from the file. ", word_count: 4 }) };
    }
    return { type: "audio/mpeg", body: mood === "says nothing" ? new Uint8Array(0) : new Uint8Array(4_800).fill(7) };
  }, port);
  return {
    ...server,
    asked,
    feel: (next) => {
      mood = next;
      slowness.resolve();
      slowness = Promise.withResolvers<void>();
    },
  };
}
