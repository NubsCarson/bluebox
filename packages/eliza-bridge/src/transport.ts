import fs from "node:fs";
import { DEFAULT_VOICE_ID, toErrorMessage } from "@bluebox/core";
import { CARTESIA_DEFAULT_VERSION } from "@bluebox/voice";

export interface BlueboxBridgeInvocationResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly error?: string;
}

export interface RemoteHttpClientOptions {
  readonly baseUrl: string;
  readonly bearerToken?: string;
  readonly apiKey?: string;
  readonly defaultVoiceId?: string;
}

let nextRequestId = 1;

function authHeaders(options: RemoteHttpClientOptions): Record<string, string> {
  const headers: Record<string, string> = {
    "cartesia-version": CARTESIA_DEFAULT_VERSION,
  };
  if (options.bearerToken) {
    headers.authorization = `Bearer ${options.bearerToken}`;
  }
  if (options.apiKey) {
    headers["x-api-key"] = options.apiKey;
  }
  return headers;
}

/** @throws {never} */
export function toNodeBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** @throws {never} */
export function makeSingleChunkAudioStream(bytes: Uint8Array, mimeType: string): {
  readonly audioStream: AsyncIterable<Uint8Array>;
  readonly bytes: Promise<Uint8Array>;
  readonly mimeType: string;
} {
  return {
    audioStream: {
      [Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
        let emitted = false;
        return {
          next: (): Promise<IteratorResult<Uint8Array>> => {
            if (emitted) {
              return Promise.resolve({ done: true, value: undefined });
            }
            emitted = true;
            return Promise.resolve({ done: false, value: bytes });
          },
        };
      },
    },
    bytes: Promise.resolve(bytes),
    mimeType,
  };
}

function decodeDataAudioUri(uri: string): Uint8Array {
  const commaIdx = uri.indexOf(",");
  if (commaIdx < 0) {
    throw new Error("Invalid data: audio URI (missing comma separator)");
  }
  const meta = uri.slice(5, commaIdx);
  const payload = uri.slice(commaIdx + 1);
  if (/;base64$/i.test(meta) || meta.toLowerCase().includes(";base64;")) {
    return new Uint8Array(Buffer.from(payload, "base64"));
  }
  return new Uint8Array(Buffer.from(decodeURIComponent(payload), "utf8"));
}

export async function readAudioInputBytes(
  input: string | Uint8Array | ArrayBuffer | NodeJS.ReadableStream,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.length === 0) {
      throw new Error("Audio input URL or path must be non-empty");
    }
    if (trimmed.startsWith("data:")) {
      return decodeDataAudioUri(trimmed);
    }
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const res = await fetch(trimmed, { signal: signal ?? AbortSignal.timeout(30_000) });
      if (!res.ok) {
        throw new Error(`Failed to fetch audio URL (${String(res.status)})`);
      }
      return new Uint8Array(await res.arrayBuffer());
    }
    const filePath = trimmed.startsWith("file://") ? new URL(trimmed) : trimmed;
    return new Uint8Array(fs.readFileSync(filePath));
  }
  const chunks: Uint8Array[] = [];
  for await (const chunk of input) {
    if (typeof chunk === "string") {
      chunks.push(Buffer.from(chunk, "utf8"));
    } else if (chunk instanceof Uint8Array) {
      chunks.push(chunk);
    }
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export async function callRemoteMcpTool(
  options: RemoteHttpClientOptions,
  toolName: string,
  args: Record<string, unknown>,
): Promise<BlueboxBridgeInvocationResult> {
  const endpointUrl = options.baseUrl.endsWith("/mcp")
    ? options.baseUrl
    : `${options.baseUrl.replace(/\/$/, "")}/mcp`;
  let response: Response;
  let raw: string;
  try {
    response = await fetch(endpointUrl, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...authHeaders(options),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: nextRequestId++,
        method: "tools/call",
        params: { name: toolName, arguments: args },
      }),
    });
    raw = await response.text();
  } catch (cause) {
    return { ok: false, error: `MCP request failed: ${toErrorMessage(cause)}` };
  }
  if (!response.ok) {
    return { ok: false, error: `HTTP ${String(response.status)}: ${raw.slice(0, 300)}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, error: `Invalid JSON response from MCP endpoint: ${raw.slice(0, 120)}` };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "Invalid JSON-RPC response" };
  }
  const envelope = parsed as {
    readonly error?: { readonly message?: string };
    readonly result?: {
      readonly isError?: boolean;
      readonly content?: readonly { readonly text?: string }[];
    };
  };
  if (envelope.error) {
    return { ok: false, error: envelope.error.message ?? "JSON-RPC error" };
  }
  if (envelope.result === undefined) {
    return { ok: false, error: "JSON-RPC response missing result" };
  }
  const text = envelope.result.content?.[0]?.text ?? "{}";
  let payload: unknown;
  try {
    payload = JSON.parse(text) as unknown;
  } catch {
    payload = text;
  }
  if (envelope.result.isError === true) {
    const errMsg =
      typeof payload === "object" && payload !== null && "message" in payload
        ? String((payload as { readonly message: unknown }).message)
        : text;
    return { ok: false, error: errMsg, data: payload };
  }
  return { ok: true, data: payload };
}

export async function callRemoteTtsBytes(
  options: RemoteHttpClientOptions,
  input: {
    readonly text: string;
    readonly voiceId?: string;
    readonly speed?: number;
    readonly modelId?: string;
    readonly signal?: AbortSignal;
  },
): Promise<Uint8Array> {
  const base = options.baseUrl.replace(/\/mcp$/, "").replace(/\/$/, "");
  const response = await fetch(`${base}/tts/bytes`, {
    method: "POST",
    signal: input.signal ?? AbortSignal.timeout(30_000),
    headers: {
      "content-type": "application/json",
      ...authHeaders(options),
    },
    body: JSON.stringify({
      model_id: input.modelId ?? "paradee-8m",
      transcript: input.text,
      voice: { mode: "id", id: input.voiceId ?? options.defaultVoiceId ?? DEFAULT_VOICE_ID },
      output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 24000 },
      ...(input.speed !== undefined ? { generation_config: { speed: input.speed } } : {}),
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Bluebox TTS failed (HTTP ${String(response.status)}): ${detail.slice(0, 200)}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function callRemoteTranscribe(
  options: RemoteHttpClientOptions,
  input: {
    readonly audioBytes: Uint8Array;
    readonly mimeType?: string;
    readonly language?: string;
    readonly signal?: AbortSignal;
  },
): Promise<{ readonly text: string; readonly language?: string; readonly duration?: number }> {
  const base = options.baseUrl.replace(/\/mcp$/, "").replace(/\/$/, "");
  const params = new URLSearchParams();
  if (input.language) {
    params.set("language", input.language);
  }
  const qs = params.toString();
  const url = qs.length > 0 ? `${base}/stt/transcribe?${qs}` : `${base}/stt/transcribe`;
  const response = await fetch(url, {
    method: "POST",
    signal: input.signal ?? AbortSignal.timeout(30_000),
    headers: {
      "content-type": input.mimeType ?? "audio/wav",
      ...authHeaders(options),
    },
    body: toNodeBuffer(input.audioBytes),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Bluebox STT failed (HTTP ${String(response.status)}): ${detail.slice(0, 200)}`);
  }
  const json = (await response.json()) as {
    readonly text?: unknown;
    readonly language?: unknown;
    readonly duration?: unknown;
  };
  return {
    text: typeof json.text === "string" ? json.text : "",
    ...(typeof json.language === "string" ? { language: json.language } : {}),
    ...(typeof json.duration === "number" ? { duration: json.duration } : {}),
  };
}

export async function callRemoteVoices(
  options: RemoteHttpClientOptions,
): Promise<readonly { readonly id: string; readonly name: string; readonly language: string }[]> {
  const base = options.baseUrl.replace(/\/mcp$/, "").replace(/\/$/, "");
  const response = await fetch(`${base}/voices`, {
    method: "GET",
    signal: AbortSignal.timeout(15_000),
    headers: authHeaders(options),
  });
  if (!response.ok) {
    throw new Error(`Bluebox voices request failed (HTTP ${String(response.status)})`);
  }
  const json = (await response.json()) as {
    readonly data?: readonly { readonly id?: string; readonly voiceId?: string; readonly name?: string; readonly language?: string }[];
  };
  return (json.data ?? []).map((entry) => ({
    id: entry.id ?? entry.voiceId ?? "",
    name: entry.name ?? entry.id ?? "",
    language: entry.language ?? "en-US",
  }));
}

export async function callRemoteHealth(
  options: RemoteHttpClientOptions,
): Promise<Readonly<Record<string, unknown>>> {
  const base = options.baseUrl.replace(/\/mcp$/, "").replace(/\/$/, "");
  const response = await fetch(`${base}/health`, {
    method: "GET",
    signal: AbortSignal.timeout(10_000),
    headers: authHeaders(options),
  });
  if (!response.ok) {
    throw new Error(`Bluebox health check failed (HTTP ${String(response.status)})`);
  }
  return (await response.json()) as Readonly<Record<string, unknown>>;
}
