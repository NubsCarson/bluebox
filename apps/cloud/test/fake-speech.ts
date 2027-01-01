import { standIn, type StandIn } from "./stand-in.ts";

export type Mood = "well" | "refuses" | "says nothing" | "is slow";

export interface FakeSpeech extends StandIn {
  readonly asked: readonly { readonly model: string; readonly input: Readonly<Record<string, unknown>> }[];
  readonly thoughts: Readonly<Record<string, unknown>>[];
  readonly feel: (mood: Mood) => void;
  readonly count: (read: number, written: number) => void;
}

export async function startSpeech(port = 0): Promise<FakeSpeech> {
  const asked: { readonly model: string; readonly input: Readonly<Record<string, unknown>> }[] = [];
  const thoughts: Readonly<Record<string, unknown>>[] = [];
  let mood: Mood = "well";
  let slowness = Promise.withResolvers<void>();
  let usage = { prompt_tokens: 1_200, completion_tokens: 80 };
  const server = await standIn(async ({ path, body }) => {
    const model = path.slice(1);
    asked.push({ model, input: JSON.parse(body.toString("utf8")) as Readonly<Record<string, unknown>> });
    if (mood === "is slow") await slowness.promise;
    if (mood === "refuses") return { status: 500 };
    if (model.includes("llama")) {
      const [tool] = (asked.at(-1)?.input.tools ?? []) as readonly { readonly function: { readonly name: string } }[];
      const thought =
        thoughts.shift() ??
        (tool === undefined
          ? { response: "Hello from the model." }
          : { response: null, tool_calls: [{ name: tool.function.name, arguments: { reason: "done" } }] });
      return { body: JSON.stringify(mood === "says nothing" ? {} : { ...thought, usage }) };
    }
    if (model.includes("whisper")) {
      return { body: JSON.stringify(mood === "says nothing" ? {} : { text: " Hello from the file. ", word_count: 4 }) };
    }
    return { type: "audio/mpeg", body: mood === "says nothing" ? new Uint8Array(0) : new Uint8Array(4_800).fill(7) };
  }, port);
  return {
    ...server,
    asked,
    thoughts,
    feel: (next) => {
      mood = next;
      slowness.resolve();
      slowness = Promise.withResolvers<void>();
    },
    count: (read, written) => {
      usage = { prompt_tokens: read, completion_tokens: written };
    },
  };
}
