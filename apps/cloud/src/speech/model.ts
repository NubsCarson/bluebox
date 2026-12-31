import { Effect, type Exit } from "effect";
import { standInAddress, type Env } from "../env.vibe";
import { postJson } from "../reply.ts";

export const SPEAKING_MODEL = "@cf/deepgram/aura-1";
export const LISTENING_MODEL = "@cf/openai/whisper-large-v3-turbo";
export const THINKING_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** @throws {never} */
export function hasModels(env: Env): boolean {
  return env.AI !== undefined || standInAddress(env.CLOUD_SPEECH_API) !== undefined;
}

export async function askModel(env: Env, model: string, input: unknown): Promise<unknown> {
  const standIn = standInAddress(env.CLOUD_SPEECH_API);
  if (standIn === undefined) {
    return env.AI?.run(model, input);
  }
  const answer = await postJson(`${standIn}/${model}`, input);
  if (!answer.ok) {
    throw new Error("The speech model refused");
  }
  return answer.headers.get("content-type") === "application/json" ? answer.json() : answer.body;
}

/** @throws {never} */
export function asJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "null";
  } catch {
    return "null";
  }
}

export async function bytesOf(answer: unknown): Promise<Uint8Array> {
  if (answer instanceof ReadableStream || answer instanceof ArrayBuffer || answer instanceof Uint8Array) {
    return new Uint8Array(await new Response(answer as ArrayBuffer).arrayBuffer());
  }
  if (answer instanceof Response && answer.ok) {
    return new Uint8Array(await answer.arrayBuffer());
  }
  throw new Error("The speech model gave no sound");
}

/** @throws {never} */
export function evenIfTheyLeave<A, E>(later: (work: Promise<unknown>) => void, work: Effect.Effect<A, E>): Effect.Effect<A, E> {
  return Effect.suspend(() => {
    const running: Promise<Exit.Exit<A, E>> = Effect.runPromiseExit(work);
    later(running);
    return Effect.flatten(Effect.promise(() => running));
  });
}

export async function readForm(body: Uint8Array<ArrayBuffer>, contentType: string): Promise<{
  readonly file: Uint8Array | undefined;
  readonly format: string;
  readonly language: string;
}> {
  const form = await new Response(body, { headers: { "content-type": contentType } }).formData();
  const file = form.get("file");
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  return {
    file: file === null || typeof file === "string" ? undefined : new Uint8Array(await file.arrayBuffer()),
    format: text("response_format"),
    language: text("language"),
  };
}
