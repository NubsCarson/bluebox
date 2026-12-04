import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_VOICE_ID, scrubSecrets, toErrorMessage } from "@bluebox/core";
import { CARTESIA_DEFAULT_VERSION } from "@bluebox/voice";

export const MAX_AUDIO_INPUT_BYTES = 16 * 1024 * 1024;

export interface ReadAudioInputOptions {
  readonly signal?: AbortSignal;
  readonly allowedAudioRoots?: readonly string[];
}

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
  if (payload.length > Math.ceil((MAX_AUDIO_INPUT_BYTES * 4) / 3) + 64) {
    throw new Error(`Audio data URI exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
  }
  const decoded =
    /;base64$/i.test(meta) || meta.toLowerCase().includes(";base64;")
      ? new Uint8Array(Buffer.from(payload, "base64"))
      : new Uint8Array(Buffer.from(decodeURIComponent(payload), "utf8"));
  if (decoded.byteLength > MAX_AUDIO_INPUT_BYTES) {
    throw new Error(`Audio payload exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
  }
  return decoded;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").toLowerCase();
  const zoneIdx = ip.indexOf("%");
  const clean = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;
  const kind = net.isIP(clean);
  if (kind === 4) {
    return isPrivateIpv4(clean);
  }
  if (kind === 6) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("::ffff:")) {
      const mapped = clean.slice(7);
      if (net.isIP(mapped) === 4) {
        return isPrivateIpv4(mapped);
      }
      const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
      if (hexMatch) {
        const hi = Number.parseInt(hexMatch[1] ?? "0", 16);
        const lo = Number.parseInt(hexMatch[2] ?? "0", 16);
        return isPrivateIpv4(`${String(hi >> 8)}.${String(hi & 0xff)}.${String(lo >> 8)}.${String(lo & 0xff)}`);
      }
      return true;
    }
    if (clean.startsWith("fc") || clean.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(clean)) return true;
    if (clean.startsWith("ff")) return true;
    if (clean.startsWith("100::")) return true;
    return false;
  }
  return true;
}

async function assertSafeRemoteAudioUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid audio URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Remote audio URLs must use https:");
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("Remote audio URLs must not contain credentials");
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    hostname === "" ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname === "metadata" ||
    hostname === "metadata.google.internal"
  ) {
    throw new Error("Refusing to fetch audio from private or local host");
  }
  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error("Refusing to fetch audio from private or reserved IP address");
    }
    return parsed;
  }
  const resolved = await dns.lookup(hostname, { all: true });
  if (resolved.length === 0) {
    throw new Error("Unable to resolve remote audio host");
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("Refusing to fetch audio resolving to private or reserved IP address");
    }
  }
  return parsed;
}

async function readBoundedResponseBytes(res: Response): Promise<Uint8Array> {
  const lenHeader = res.headers.get("content-length");
  if (lenHeader !== null) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > MAX_AUDIO_INPUT_BYTES) {
      throw new Error(`Remote audio response exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
    }
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_AUDIO_INPUT_BYTES) {
      throw new Error(`Remote audio response exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
    }
    return buf;
  }
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for await (const chunk of res.body as AsyncIterable<unknown>) {
    if (!(chunk instanceof Uint8Array)) continue;
    totalBytes += chunk.byteLength;
    if (totalBytes > MAX_AUDIO_INPUT_BYTES) {
      throw new Error(`Remote audio response exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
    }
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function readContainedLocalAudioFile(rawPath: string, allowedRoots: readonly string[] | undefined): Uint8Array {
  if (!allowedRoots || allowedRoots.length === 0) {
    throw new Error(
      "Local audio file paths are disabled by default; pass Uint8Array, ArrayBuffer, data: URI, or configure allowedAudioRoots",
    );
  }
  const resolvedCandidate = rawPath.startsWith("file://")
    ? fileURLToPath(new URL(rawPath))
    : path.resolve(rawPath);
  const realTarget = fs.realpathSync(resolvedCandidate);
  const allowed = allowedRoots.some((root) => {
    try {
      const realRoot = fs.realpathSync(root);
      return realTarget === realRoot || realTarget.startsWith(`${realRoot}${path.sep}`);
    } catch {
      return false;
    }
  });
  if (!allowed) {
    throw new Error("Refusing to read audio file outside allowedAudioRoots");
  }
  const stat = fs.statSync(realTarget);
  if (!stat.isFile()) {
    throw new Error("Audio path must refer to a regular file");
  }
  if (stat.size > MAX_AUDIO_INPUT_BYTES) {
    throw new Error(`Local audio file exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
  }
  return new Uint8Array(fs.readFileSync(realTarget));
}

export async function readAudioInputBytes(
  input: string | Uint8Array | ArrayBuffer | NodeJS.ReadableStream,
  signalOrOptions?: AbortSignal | ReadAudioInputOptions,
): Promise<Uint8Array> {
  const signal =
    signalOrOptions !== undefined && "aborted" in signalOrOptions
      ? signalOrOptions
      : signalOrOptions?.signal;
  const allowedAudioRoots =
    signalOrOptions !== undefined && !("aborted" in signalOrOptions)
      ? signalOrOptions.allowedAudioRoots
      : undefined;

  if (input instanceof Uint8Array) {
    if (input.byteLength > MAX_AUDIO_INPUT_BYTES) {
      throw new Error(`Audio buffer exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
    }
    return input;
  }
  if (input instanceof ArrayBuffer) {
    if (input.byteLength > MAX_AUDIO_INPUT_BYTES) {
      throw new Error(`Audio buffer exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
    }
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
      const safeUrl = await assertSafeRemoteAudioUrl(trimmed);
      const res = await fetch(safeUrl.toString(), {
        redirect: "error",
        signal: signal ?? AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch audio URL (${String(res.status)})`);
      }
      return readBoundedResponseBytes(res);
    }
    return readContainedLocalAudioFile(trimmed, allowedAudioRoots);
  }
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for await (const chunk of input) {
    const buf =
      typeof chunk === "string"
        ? Buffer.from(chunk, "utf8")
        : chunk instanceof Uint8Array
          ? chunk
          : undefined;
    if (!buf) continue;
    totalBytes += buf.byteLength;
    if (totalBytes > MAX_AUDIO_INPUT_BYTES) {
      throw new Error(`Audio stream exceeds ${String(MAX_AUDIO_INPUT_BYTES)} byte limit`);
    }
    chunks.push(buf);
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
    return { ok: false, error: `MCP request failed: ${scrubSecrets(toErrorMessage(cause)).text}` };
  }
  if (!response.ok) {
    return { ok: false, error: `HTTP ${String(response.status)}: ${scrubSecrets(raw.slice(0, 300)).text}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, error: `Invalid JSON response from MCP endpoint: ${scrubSecrets(raw.slice(0, 120)).text}` };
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
    throw new Error(`Bluebox TTS failed (HTTP ${String(response.status)}): ${scrubSecrets(detail.slice(0, 200)).text}`);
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
    throw new Error(`Bluebox STT failed (HTTP ${String(response.status)}): ${scrubSecrets(detail.slice(0, 200)).text}`);
  }
  const raw = await response.text();
  let json: { readonly text?: unknown; readonly language?: unknown; readonly duration?: unknown };
  try {
    json = JSON.parse(raw) as { readonly text?: unknown; readonly language?: unknown; readonly duration?: unknown };
  } catch {
    throw new Error(`Bluebox STT returned invalid JSON: ${scrubSecrets(raw.slice(0, 120)).text}`);
  }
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
  const raw = await response.text();
  let json: {
    readonly data?: readonly { readonly id?: string; readonly voiceId?: string; readonly name?: string; readonly language?: string }[];
  };
  try {
    json = JSON.parse(raw) as {
      readonly data?: readonly { readonly id?: string; readonly voiceId?: string; readonly name?: string; readonly language?: string }[];
    };
  } catch {
    throw new Error(`Bluebox voices returned invalid JSON: ${scrubSecrets(raw.slice(0, 120)).text}`);
  }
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
  const raw = await response.text();
  try {
    return JSON.parse(raw) as Readonly<Record<string, unknown>>;
  } catch {
    throw new Error(`Bluebox health returned invalid JSON: ${scrubSecrets(raw.slice(0, 120)).text}`);
  }
}
