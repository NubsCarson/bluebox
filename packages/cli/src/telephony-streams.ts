import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import {
  DEFAULT_VOICE_ID,
  normalizePhoneNumber,
  scrubSecrets,
  timingSafeEqualStrings,
} from "@bluebox/core";
import type { HttpResponseSpec, RawHttpRequest } from "@bluebox/mcp";
import { CARRIER_STILL_ON_THE_LINE, type ApprovalDesk, type BlueboxStoreHandle, type ChatRelayHub } from "@bluebox/phone";
import type { VoiceClient } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import { WebSocket, WebSocketServer } from "ws";
import {
  discoverLiveBrain,
  generateBrainReply,
  type ChatTurnMessage,
  type DiscoveredBrain,
} from "./commands/brain.ts";
import { approveLiveDial, ensureLiveCallRecord, watchCallStop } from "./context.ts";

export interface TwimlOptions {
  readonly streamUrl: string;
  readonly callId: string;
  readonly voiceId?: string;
  readonly objective?: string;
}

export interface TelephonyStreamHandlerOptions {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly relayHub: ChatRelayHub;
  readonly getBaseUrl: () => string;
  readonly webhookSecret?: string;
  readonly twilioAuthToken?: string;
  readonly telnyxPublicKey?: string;
  readonly telnyxApiKey?: string;
  readonly carrierFetch?: typeof fetch;
  readonly onEvent?: (line: string) => void;
}

export interface DialTwilioCallInput {
  readonly accountSid: string;
  readonly authToken: string;
  readonly fromNumber: string;
  readonly toNumber: string;
  readonly twimlUrl: string;
}

const MAX_CALL_ID_LEN = 96;
const MAX_VOICE_ID_LEN = 64;
const MAX_OBJECTIVE_LEN = 400;
const MAX_TELEPHONY_WS_PAYLOAD = 64 * 1024;
const MAX_TELEPHONY_WS_SESSIONS = 8;
const MAX_AUTHORIZED_STREAMS = 64;
const STREAM_TOKEN_TTL_MS = 300_000;
const MAX_SPEECH_SAMPLES_8K = 8000 * 15;
const MAX_HISTORY_TURNS = 24;
const TELNYX_REPLAY_WINDOW_SEC = 300;
const CARRIER_FETCH_TIMEOUT_MS = 15_000;
const CARRIER_HANG_UP_TIMEOUT_MS = 3000;
const CARRIER_HANG_UP_WAITS_MS = [500, 1000, 2000, 4000, 8000];
const STREAM_CLOSE_GRACE_MS = 300;
const SHUTDOWN_HANG_UP_BUDGET_MS = 3000;
const CARRIER_ALREADY_OVER = /"code":\s*"?(21220|90018)"?/;
const MIN_WAV_SAMPLE_RATE = 8000;
const MAX_WAV_SAMPLE_RATE = 96_000;
const MAX_RESAMPLE_OUTPUT_SAMPLES = 96_000 * 60;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function stripIllegalXmlChars(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code !== 0x7f)
    ) {
      out += raw[i] ?? "";
    }
  }
  return out;
}

function escapeXml(raw: string): string {
  return stripIllegalXmlChars(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeCallId(raw: string | undefined, fallback: string): string {
  const cleaned = stripIllegalXmlChars(raw ?? "")
    .trim()
    .replace(/[^A-Za-z0-9._:@-]/g, "")
    .slice(0, MAX_CALL_ID_LEN);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeVoiceId(raw: string | undefined): string {
  const cleaned = stripIllegalXmlChars(raw ?? "")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, MAX_VOICE_ID_LEN);
  return cleaned.length > 0 ? cleaned : DEFAULT_VOICE_ID;
}

function sanitizeObjective(raw: string | undefined, fallback: string): string {
  const cleaned = stripIllegalXmlChars(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_OBJECTIVE_LEN);
  return cleaned.length > 0 ? cleaned : fallback;
}

function validateHttpsWebhookUrl(rawUrl: string): { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, message: "Invalid webhook URL." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, message: "Carrier webhook URL must use https://." };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    host.startsWith("169.254.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { ok: false, message: "Carrier webhook URL must target a public HTTPS host." };
  }
  return { ok: true, url: parsed.toString() };
}

export function buildTwimlResponse(options: TwimlOptions): string {
  const callId = sanitizeCallId(options.callId, "carrier-call");
  const voice = sanitizeVoiceId(options.voiceId);
  const objective = sanitizeObjective(
    options.objective,
    "Hold a helpful, natural local-voice phone conversation.",
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<Response>",
    "  <Connect>",
    `    <Stream url="${escapeXml(options.streamUrl)}">`,
    `      <Parameter name="callId" value="${escapeXml(callId)}" />`,
    `      <Parameter name="voiceId" value="${escapeXml(voice)}" />`,
    `      <Parameter name="objective" value="${escapeXml(objective)}" />`,
    "    </Stream>",
    "  </Connect>",
    "  <Hangup />",
    "</Response>",
  ].join("\n");
}

const ULAW_BIAS = 0x84;
const ULAW_CLIP = 32635;

export function ulawByteToPcm16(ulawByte: number): number {
  const inverted = ~ulawByte & 0xff;
  const sign = inverted & 0x80;
  const exponent = (inverted >> 4) & 0x07;
  const mantissa = inverted & 0x0f;
  let sample = ((mantissa << 3) + ULAW_BIAS) << exponent;
  sample -= ULAW_BIAS;
  return sign !== 0 ? -sample : sample;
}

export function pcm16SampleToUlaw(sample: number): number {
  let clamped = Math.max(-ULAW_CLIP, Math.min(ULAW_CLIP, sample | 0));
  let sign = 0;
  if (clamped < 0) {
    sign = 0x80;
    clamped = -clamped;
  }
  clamped += ULAW_BIAS;
  let exponent = 7;
  for (let expMask = 0x4000; (clamped & expMask) === 0 && exponent > 0; expMask >>= 1) {
    exponent -= 1;
  }
  const mantissa = (clamped >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

export function decodeUlawToPcm16(ulaw: Uint8Array): Int16Array {
  const out = new Int16Array(ulaw.length);
  for (let i = 0; i < ulaw.length; i += 1) {
    out[i] = ulawByteToPcm16(ulaw[i] ?? 0xff);
  }
  return out;
}

export function encodePcm16ToUlaw(pcm: Int16Array): Uint8Array {
  const out = new Uint8Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    out[i] = pcm16SampleToUlaw(pcm[i] ?? 0);
  }
  return out;
}

export function resamplePcm16(samples: Int16Array, srcRate: number, dstRate: number): Int16Array {
  if (srcRate === dstRate || samples.length === 0) return samples;
  if (!Number.isFinite(srcRate) || !Number.isFinite(dstRate) || srcRate <= 0 || dstRate <= 0) {
    return new Int16Array(0);
  }
  const rawDstLen = Math.round((samples.length * dstRate) / srcRate);
  const dstLen = Math.max(1, Math.min(MAX_RESAMPLE_OUTPUT_SAMPLES, rawDstLen));
  const out = new Int16Array(dstLen);
  const ratio = srcRate / dstRate;
  for (let i = 0; i < dstLen; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = samples[Math.min(idx, samples.length - 1)] ?? 0;
    const b = samples[Math.min(idx + 1, samples.length - 1)] ?? a;
    out[i] = Math.round(a + (b - a) * frac);
  }
  return out;
}

export function encodeWavPcm16(pcm: Int16Array, sampleRate: number): Uint8Array {
  const byteLen = pcm.length * 2;
  const buf = new ArrayBuffer(44 + byteLen);
  const view = new DataView(buf);
  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + byteLen, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, byteLen, true);
  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(44 + i * 2, pcm[i] ?? 0, true);
  }
  return new Uint8Array(buf);
}

export function decodeWavToPcm16(wavBytes: Uint8Array): { readonly pcm: Int16Array; readonly sampleRate: number } {
  if (wavBytes.byteLength < 44) {
    return { pcm: new Int16Array(0), sampleRate: 8000 };
  }
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const readTag = (offset: number) =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
  if (readTag(0) !== "RIFF" || readTag(8) !== "WAVE") {
    return { pcm: new Int16Array(0), sampleRate: 8000 };
  }
  let sampleRate = 24000;
  let offset = 12;
  while (offset + 8 <= wavBytes.byteLength) {
    const id = readTag(offset);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && size >= 16 && offset + 8 + 16 <= wavBytes.byteLength) {
      const parsedRate = view.getUint32(offset + 12, true);
      if (parsedRate >= MIN_WAV_SAMPLE_RATE && parsedRate <= MAX_WAV_SAMPLE_RATE) {
        sampleRate = parsedRate;
      } else {
        return { pcm: new Int16Array(0), sampleRate: 8000 };
      }
    }
    if (id === "data") {
      const start = offset + 8;
      const available = Math.min(size, wavBytes.byteLength - start);
      const count = Math.floor(available / 2);
      const pcm = new Int16Array(count);
      for (let i = 0; i < count; i += 1) {
        pcm[i] = view.getInt16(start + i * 2, true);
      }
      return { pcm, sampleRate };
    }
    offset += 8 + size + (size % 2);
  }
  return { pcm: new Int16Array(0), sampleRate };
}

export function pcm16Rms(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const norm = (pcm[i] ?? 0) / 32768;
    sum += norm * norm;
  }
  return Math.sqrt(sum / pcm.length);
}

export function concatInt16(chunks: readonly Int16Array[]): Int16Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function computeTwilioWebhookSignature(
  authToken: string,
  fullUrl: string,
  formParams?: Readonly<Record<string, string>>,
): string {
  let payload = fullUrl;
  if (formParams) {
    for (const key of Object.keys(formParams).sort()) {
      payload += `${key}${formParams[key] ?? ""}`;
    }
  }
  return crypto.createHmac("sha1", authToken).update(payload, "utf8").digest("base64");
}

function parseFormRecord(rawBody: string): Record<string, string> {
  const record: Record<string, string> = {};
  if (rawBody.trim() === "") return record;
  const params = new URLSearchParams(rawBody);
  params.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

function verifyTelnyxSignature(
  publicKeyRaw: string,
  signatureB64: string,
  timestampRaw: string,
  rawBody: string,
): boolean {
  const ts = Number.parseInt(timestampRaw.trim(), 10);
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > TELNYX_REPLAY_WINDOW_SEC) return false;
  try {
    const keyObj = publicKeyRaw.includes("BEGIN PUBLIC KEY")
      ? crypto.createPublicKey(publicKeyRaw)
      : crypto.createPublicKey({
          key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyRaw, "base64")]),
          format: "der",
          type: "spki",
        });
    const sig = Buffer.from(signatureB64.trim(), "base64");
    const signedBytes = Buffer.from(`${timestampRaw.trim()}|${rawBody}`, "utf8");
    return crypto.verify(null, signedBytes, keyObj, sig);
  } catch {
    return false;
  }
}

export async function dialTwilioCall(
  store: BlueboxStoreHandle,
  input: DialTwilioCallInput,
  approvals: ApprovalDesk,
): Promise<{ readonly ok: true; readonly callSid: string; readonly status: string } | { readonly ok: false; readonly message: string }> {
  const normalized = normalizePhoneNumber(input.toNumber);
  if (!normalized) {
    return { ok: false, message: `Invalid destination phone number: ${input.toNumber}` };
  }
  const normalizedFrom = normalizePhoneNumber(input.fromNumber);
  if (!normalizedFrom) {
    return { ok: false, message: `Invalid sender phone number: ${input.fromNumber}` };
  }
  const urlCheck = validateHttpsWebhookUrl(input.twimlUrl);
  if (!urlCheck.ok) {
    return { ok: false, message: urlCheck.message };
  }
  const decision = await approveLiveDial(store, approvals, normalized, urlCheck.url);
  if (!decision.allowed) {
    return { ok: false, message: `Twilio dial to ${normalized} blocked by policy: ${decision.reason}` };
  }
  const form = new URLSearchParams({
    To: normalized,
    From: normalizedFrom,
    Url: urlCheck.url,
  });
  const auth = Buffer.from(`${input.accountSid}:${input.authToken}`, "utf8").toString("base64");
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(input.accountSid)}/Calls.json`,
    {
      method: "POST",
      headers: {
        authorization: `Basic ${auth}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(CARRIER_FETCH_TIMEOUT_MS),
    },
  );
  if (!res.ok) {
    const errSnippet = scrubSecrets((await res.text()).slice(0, 300)).text;
    return { ok: false, message: `Twilio API returned HTTP ${String(res.status)}: ${errSnippet}` };
  }
  const json = (await res.json()) as { readonly sid?: string; readonly status?: string };
  return { ok: true, callSid: json.sid ?? "", status: json.status ?? "queued" };
}

export interface DialTelnyxCallInput {
  readonly apiKey: string;
  readonly applicationId: string;
  readonly fromNumber: string;
  readonly toNumber: string;
  readonly texmlUrl: string;
}

export function buildTexmlResponse(options: TwimlOptions): string {
  const callId = sanitizeCallId(options.callId, "carrier-call");
  const voice = sanitizeVoiceId(options.voiceId);
  const objective = sanitizeObjective(
    options.objective,
    "Hold a helpful, natural local-voice phone conversation.",
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<Response>",
    "  <Connect>",
    `    <Stream url="${escapeXml(options.streamUrl)}" bidirectionalMode="rtp" bidirectionalCodec="PCMU">`,
    `      <Parameter name="callId" value="${escapeXml(callId)}" />`,
    `      <Parameter name="voiceId" value="${escapeXml(voice)}" />`,
    `      <Parameter name="objective" value="${escapeXml(objective)}" />`,
    "    </Stream>",
    "  </Connect>",
    "  <Hangup />",
    "</Response>",
  ].join("\n");
}

export async function dialTelnyxCall(
  store: BlueboxStoreHandle,
  input: DialTelnyxCallInput,
  approvals: ApprovalDesk,
): Promise<{ readonly ok: true; readonly callSid: string; readonly status: string } | { readonly ok: false; readonly message: string }> {
  const normalized = normalizePhoneNumber(input.toNumber);
  if (!normalized) {
    return { ok: false, message: `Invalid destination phone number: ${input.toNumber}` };
  }
  const normalizedFrom = normalizePhoneNumber(input.fromNumber);
  if (!normalizedFrom) {
    return { ok: false, message: `Invalid sender phone number: ${input.fromNumber}` };
  }
  const urlCheck = validateHttpsWebhookUrl(input.texmlUrl);
  if (!urlCheck.ok) {
    return { ok: false, message: urlCheck.message };
  }
  const decision = await approveLiveDial(store, approvals, normalized, urlCheck.url);
  if (!decision.allowed) {
    return { ok: false, message: `Telnyx dial to ${normalized} blocked by policy: ${decision.reason}` };
  }
  const res = await fetch(
    `https://api.telnyx.com/v2/texml/calls/${encodeURIComponent(input.applicationId)}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        To: normalized,
        From: normalizedFrom,
        Url: urlCheck.url,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(CARRIER_FETCH_TIMEOUT_MS),
    },
  );
  if (!res.ok) {
    const errSnippet = scrubSecrets((await res.text()).slice(0, 300)).text;
    return { ok: false, message: `Telnyx API returned HTTP ${String(res.status)}: ${errSnippet}` };
  }
  const json = (await res.json()) as { readonly sid?: string; readonly status?: string; readonly data?: { readonly call_sid?: string } };
  return { ok: true, callSid: json.sid ?? json.data?.call_sid ?? "", status: json.status ?? "queued" };
}

interface TwilioWireMessage {
  readonly event?: string;
  readonly streamSid?: string;
  readonly stream_id?: string;
  readonly start?: {
    readonly streamSid?: string;
    readonly stream_id?: string;
    readonly accountSid?: string;
    readonly callSid?: string;
    readonly call_control_id?: string;
    readonly customParameters?: Readonly<Record<string, unknown>>;
    readonly custom_parameters?: Readonly<Record<string, unknown>>;
  };
  readonly media?: {
    readonly payload?: string;
    readonly track?: string;
  };
}

interface AuthorizedStreamGrant {
  readonly callId: string;
  readonly voiceId: string;
  readonly objective: string;
  readonly expiresAt: number;
  readonly allowParamOverride: boolean;
}

function readBearerHeader(rawHeader: string | undefined): string {
  if (!rawHeader) return "";
  const match = /^Bearer\s+(.+)$/i.exec(rawHeader.trim());
  return match?.[1]?.trim() ?? "";
}

function extractRequestToken(
  headers: Readonly<Record<string, string | undefined>> | undefined,
  searchParams: Readonly<Record<string, string>>,
): string {
  const fromHeader = headers?.["x-bluebox-telephony-token"]?.trim();
  if (fromHeader) return fromHeader;
  const bearer = readBearerHeader(headers?.authorization);
  if (bearer) return bearer;
  return searchParams.token?.trim() ?? "";
}

function rejectUpgradeSocket(socket: Duplex, statusLine: string): true {
  if (!socket.destroyed) {
    socket.write(`HTTP/1.1 ${statusLine}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }
  return true;
}

function firstHeaderValue(raw: string | readonly string[] | undefined): string | undefined {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    const first: unknown = raw[0];
    return typeof first === "string" ? first : undefined;
  }
  return undefined;
}

function parseOriginOrEmpty(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin.toLowerCase();
  } catch {
    return "";
  }
}

interface CarrierHangUp {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

function carrierHangUpRequest(
  start: NonNullable<TwilioWireMessage["start"]>,
  options: TelephonyStreamHandlerOptions,
): CarrierHangUp | undefined {
  const twilioToken = (options.twilioAuthToken ?? process.env.TWILIO_AUTH_TOKEN ?? "").trim();
  if (start.accountSid && start.callSid && twilioToken !== "") {
    return {
      url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(start.accountSid)}/Calls/${encodeURIComponent(start.callSid)}.json`,
      headers: {
        authorization: `Basic ${Buffer.from(`${start.accountSid}:${twilioToken}`, "utf8").toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "Status=completed",
    };
  }
  const telnyxKey = (options.telnyxApiKey ?? process.env.TELNYX_API_KEY ?? "").trim();
  if (start.call_control_id && telnyxKey !== "") {
    return {
      url: `https://api.telnyx.com/v2/calls/${encodeURIComponent(start.call_control_id)}/actions/hangup`,
      headers: { authorization: `Bearer ${telnyxKey}`, "content-type": "application/json" },
      body: "{}",
    };
  }
  return undefined;
}

async function askCarrierToHangUp(request: CarrierHangUp, carrierFetch: typeof fetch): Promise<boolean> {
  try {
    const res = await carrierFetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      redirect: "error",
      signal: AbortSignal.timeout(CARRIER_HANG_UP_TIMEOUT_MS),
    });
    return res.ok || CARRIER_ALREADY_OVER.test(await res.text());
  } catch {
    return false;
  }
}

function attachTelephonySocket(
  ws: WebSocket,
  grant: AuthorizedStreamGrant,
  options: TelephonyStreamHandlerOptions,
  activeSockets: Map<WebSocket, (reason: string) => Promise<void>>,
): void {
  let streamSid = "";
  let callId = grant.callId;
  let voiceId = grant.voiceId;
  let objective = grant.objective;
  let turnCount = 0;
  let busy = false;
  let voiced = false;
  let silentMs = 0;
  let speechSamples = 0;
  let speechChunks: Int16Array[] = [];
  let callRowCreated = false;
  let rowWork: Promise<void> = Promise.resolve();
  let hangingUp: Promise<void> | undefined;
  let hangUpRequest: CarrierHangUp | undefined;
  let isTelnyx = false;
  let cachedBrain: DiscoveredBrain | undefined;
  const history: ChatTurnMessage[] = [];

  const ensureCallRow = (end?: { readonly status: "CallCompleted" | "CallKilled" | "CallFailed"; readonly outcome: string }) => {
    if (callRowCreated && end === undefined) return rowWork;
    callRowCreated = true;
    rowWork = rowWork.then(() =>
      ensureLiveCallRecord(options.store, {
        callId,
        destination: "+10000000000",
        voiceId,
        mode: "Carrier",
        objective,
        transport: "carrier-stream",
        status: end?.status ?? "CallLive",
        turnCount,
        ...(end ? { outcome: end.outcome, ended: true } : {}),
      }),
    );
    return rowWork;
  };

  const closeCarrierLine = async (): Promise<boolean> => {
    if (hangUpRequest === undefined) return !grant.allowParamOverride && !isTelnyx;
    for (const waitMs of [0, ...CARRIER_HANG_UP_WAITS_MS]) {
      await Effect.runPromise(Effect.sleep(Duration.millis(waitMs)));
      if (await askCarrierToHangUp(hangUpRequest, options.carrierFetch ?? fetch)) return true;
      options.onEvent?.(`[bluebox] ${callId}: ${CARRIER_STILL_ON_THE_LINE} Trying again.`);
    }
    return false;
  };

  const hangUp = (reason: string): Promise<void> => {
    hangingUp ??= (async () => {
      options.onEvent?.(`[bluebox] Hanging up ${callId} (${reason}).`);
      speechChunks = [];
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: "clear", streamSid }));
      }
      ws.close(1000, "call stopped");
      void Effect.runPromise(Effect.sleep(Duration.millis(STREAM_CLOSE_GRACE_MS))).then(() => ws.terminate());
      const confirmed = await closeCarrierLine();
      if (!confirmed) options.onEvent?.(`[bluebox] ${callId}: ${CARRIER_STILL_ON_THE_LINE}`);
      await ensureCallRow(
        confirmed
          ? { status: "CallKilled", outcome: `stopped: ${reason}` }
          : { status: "CallFailed", outcome: CARRIER_STILL_ON_THE_LINE },
      );
    })();
    return hangingUp;
  };

  activeSockets.set(ws, hangUp);
  const stopWatching = watchCallStop(options.store, () => callId, (signal) => {
    void hangUp(signal.reason);
  });

  const cleanupSocket = () => {
    stopWatching();
    activeSockets.delete(ws);
    speechChunks = [];
    speechSamples = 0;
    voiced = false;
    silentMs = 0;
    void Effect.runPromise(options.relayHub.cancelCallTurns(callId)).catch(() => undefined);
    if (callRowCreated && hangingUp === undefined) {
      void ensureCallRow({ status: "CallCompleted", outcome: "completed" }).catch(() => undefined);
    }
  };

  ws.on("error", cleanupSocket);
  ws.on("close", cleanupSocket);

  const flushUtterance = async (pcm8k: Int16Array) => {
    if (busy || hangingUp || pcm8k.length < 1600 || ws.readyState !== WebSocket.OPEN) return;
    busy = true;
    try {
      await ensureCallRow();
      const pcm16k = resamplePcm16(pcm8k, 8000, 16000);
      const wav = encodeWavPcm16(pcm16k, 16000);
      const stt = await Effect.runPromise(
        options.voiceClient.transcribe({
          audio: wav,
          sampleRate: 16000,
          language: "en",
        }),
      );
      const heard = stt.text.trim();
      if (heard.replace(/[^a-zA-Z0-9]/g, "").length < 2) return;

      turnCount += 1;
      await Effect.runPromise(
        options.store.recordCallTurn({ callId, speaker: "TurnCaller", text: heard }),
      ).catch(() => undefined);

      const activeAgents = await Effect.runPromise(options.relayHub.activeAgentCount(callId)).catch(() => 0);
      if (activeAgents === 0 && cachedBrain === undefined) {
        cachedBrain = (await discoverLiveBrain()).selected;
      }
      let replyText = "";
      if (activeAgents > 0 || cachedBrain?.kind === "chat-relay") {
        const relayRes = await Effect.runPromise(
          options.relayHub.submitCallerTurn({ callId, heard, objective, timeoutMs: 25_000 }),
        );
        if (relayRes.status === "replied") replyText = relayRes.reply;
      } else if (cachedBrain) {
        history.push({ role: "user", content: heard });
        if (history.length > MAX_HISTORY_TURNS) {
          history.splice(0, history.length - MAX_HISTORY_TURNS);
        }
        const policy = await Effect.runPromise(options.store.policyMachine.get());
        const sys = [
          `You are an AI voice assistant on a live phone call. Objective: ${objective}`,
          policy.requireDisclosure ? "Disclose upfront on the first turn that you are an AI assistant." : "",
          "Reply naturally in 1-2 short sentences (under 180 chars).",
        ]
          .filter(Boolean)
          .join(" ");
        const gen = await generateBrainReply(cachedBrain, sys, history.slice(-14));
        replyText = gen.spoken;
        if (replyText) {
          history.push({ role: "assistant", content: replyText });
          if (history.length > MAX_HISTORY_TURNS) {
            history.splice(0, history.length - MAX_HISTORY_TURNS);
          }
        }
      }

      if (!replyText || hangingUp || ws.readyState !== WebSocket.OPEN) return;

      turnCount += 1;
      await Effect.runPromise(
        options.store.recordCallTurn({ callId, speaker: "TurnAgent", text: replyText }),
      ).catch(() => undefined);

      const tts = await Effect.runPromise(
        options.voiceClient.synthesize({
          text: replyText,
          voiceId,
          modelId: "paradee-8m",
          sampleRate: 24000,
          container: "wav",
          encoding: "pcm_s16le",
        }),
      );
      const decoded = decodeWavToPcm16(tts.audio);
      const pcm8kOut = resamplePcm16(decoded.pcm, decoded.sampleRate, 8000);
      const ulawOut = encodePcm16ToUlaw(pcm8kOut);

      if (hangingUp) return;
      for (let offset = 0; offset < ulawOut.length && ws.readyState === WebSocket.OPEN; offset += 160) {
        const frame = ulawOut.subarray(offset, Math.min(offset + 160, ulawOut.length));
        ws.send(
          JSON.stringify({
            event: "media",
            streamSid,
            media: { payload: Buffer.from(frame).toString("base64") },
          }),
        );
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: "mark", streamSid, mark: { name: `turn-${String(turnCount)}` } }));
      }
    } catch {
      return;
    } finally {
      busy = false;
    }
  };

  const flushCurrentSpeech = () => {
    if (speechChunks.length === 0) return;
    const full = concatInt16(speechChunks);
    speechChunks = [];
    speechSamples = 0;
    voiced = false;
    silentMs = 0;
    void flushUtterance(full);
  };

  ws.on("message", (raw) => {
    let msg: TwilioWireMessage;
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw as Buffer).toString("utf8")) as TwilioWireMessage;
    } catch {
      return;
    }
    if (msg.event === "start") {
      const rawSid = msg.start?.streamSid ?? msg.start?.stream_id ?? msg.streamSid ?? msg.stream_id;
      if (typeof rawSid === "string" && rawSid.trim() !== "") {
        streamSid = sanitizeCallId(rawSid, streamSid);
      }
      if (grant.allowParamOverride) {
        const params = msg.start?.customParameters ?? msg.start?.custom_parameters ?? {};
        const pCallId = typeof params.callId === "string" ? params.callId : undefined;
        const pVoiceId = typeof params.voiceId === "string" ? params.voiceId : undefined;
        const pObjective = typeof params.objective === "string" ? params.objective : undefined;
        callId = sanitizeCallId(pCallId ?? msg.start?.callSid ?? msg.start?.call_control_id, callId);
        voiceId = sanitizeVoiceId(pVoiceId ?? voiceId);
        objective = sanitizeObjective(pObjective, objective);
      }
      isTelnyx = msg.start?.call_control_id !== undefined;
      hangUpRequest = carrierHangUpRequest(msg.start ?? {}, options);
      if (!hangingUp) void ensureCallRow().catch(() => undefined);
      return;
    }
    if (msg.event === "media" && typeof msg.media?.payload === "string") {
      if (msg.media.payload.length > 32_768) {
        return;
      }
      const ulaw = Buffer.from(msg.media.payload, "base64");
      const pcm = decodeUlawToPcm16(ulaw);
      if (pcm.length === 0) return;
      const rms = pcm16Rms(pcm);
      const chunkMs = (pcm.length / 8000) * 1000;
      if (rms >= 0.015) {
        voiced = true;
        silentMs = 0;
        speechChunks.push(pcm);
        speechSamples += pcm.length;
        if (speechSamples >= MAX_SPEECH_SAMPLES_8K) {
          flushCurrentSpeech();
        }
      } else if (voiced) {
        speechChunks.push(pcm);
        speechSamples += pcm.length;
        silentMs += chunkMs;
        if (silentMs >= 550 || speechSamples >= MAX_SPEECH_SAMPLES_8K) {
          flushCurrentSpeech();
        }
      }
      return;
    }
    if (msg.event === "stop") {
      speechChunks = [];
      speechSamples = 0;
      voiced = false;
      silentMs = 0;
      if (callRowCreated && hangingUp === undefined) {
        void ensureCallRow({ status: "CallCompleted", outcome: "completed" }).catch(() => undefined);
      }
    }
  });
}

export function createTelephonyStreamHandler(options: TelephonyStreamHandlerOptions) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_TELEPHONY_WS_PAYLOAD });
  const signingKey = crypto.randomBytes(32);
  const authorizedStreams = new Map<string, AuthorizedStreamGrant>();
  const activeSockets = new Map<WebSocket, (reason: string) => Promise<void>>();
  const isStopped = () => Effect.runSync(options.store.policyMachine.get()).killSwitch;

  const getSharedSecret = (): string =>
    (options.webhookSecret ?? process.env.BLUEBOX_TELEPHONY_SECRET ?? "").trim();
  const getTwilioAuthToken = (): string =>
    (options.twilioAuthToken ?? process.env.TWILIO_AUTH_TOKEN ?? "").trim();
  const getTelnyxPublicKey = (): string =>
    (options.telnyxPublicKey ?? process.env.TELNYX_PUBLIC_KEY ?? "").trim();

  const pruneExpiredStreams = (now: number) => {
    for (const [id, grant] of authorizedStreams) {
      if (grant.expiresAt <= now) {
        authorizedStreams.delete(id);
      }
    }
    while (authorizedStreams.size >= MAX_AUTHORIZED_STREAMS) {
      const oldest = authorizedStreams.keys().next().value;
      if (oldest === undefined) break;
      authorizedStreams.delete(oldest);
    }
  };

  const mintStreamToken = (callId: string, voiceId: string, objective: string): string => {
    const now = Date.now();
    pruneExpiredStreams(now);
    const id = crypto.randomBytes(16).toString("base64url");
    const sig = crypto.createHmac("sha256", signingKey).update(id, "utf8").digest("base64url");
    authorizedStreams.set(id, {
      callId,
      voiceId,
      objective,
      expiresAt: now + STREAM_TOKEN_TTL_MS,
      allowParamOverride: false,
    });
    return `${id}.${sig}`;
  };

  const consumeStreamToken = (token: string): AuthorizedStreamGrant | undefined => {
    const dot = token.indexOf(".");
    if (dot <= 0 || dot >= token.length - 1) return undefined;
    const id = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = crypto.createHmac("sha256", signingKey).update(id, "utf8").digest("base64url");
    if (!timingSafeEqualStrings(sig, expected)) return undefined;
    const grant = authorizedStreams.get(id);
    if (!grant) return undefined;
    authorizedStreams.delete(id);
    if (grant.expiresAt <= Date.now()) return undefined;
    return grant;
  };

  const isAuthorizedWebhook = (
    request: Pick<RawHttpRequest, "pathname" | "searchParams"> &
      Partial<Pick<RawHttpRequest, "method" | "headers" | "rawBody" | "url">>,
  ): boolean => {
    const sharedSecret = getSharedSecret();
    const providedToken = extractRequestToken(request.headers, request.searchParams);
    if (sharedSecret !== "" && providedToken !== "" && timingSafeEqualStrings(providedToken, sharedSecret)) {
      return true;
    }

    const twilioSig = request.headers?.["x-twilio-signature"]?.trim() ?? "";
    const twilioToken = getTwilioAuthToken();
    if (twilioSig !== "" && twilioToken !== "") {
      const baseUrl = options.getBaseUrl().replace(/\/+$/, "");
      const relUrl = request.url && request.url.startsWith("/") ? request.url : request.pathname;
      const fullUrl = `${baseUrl}${relUrl}`;
      const formParams =
        (request.method ?? "GET").toUpperCase() === "POST" &&
        (request.headers?.["content-type"] ?? "").toLowerCase().includes("application/x-www-form-urlencoded")
          ? parseFormRecord(request.rawBody ?? "")
          : undefined;
      const expected = computeTwilioWebhookSignature(twilioToken, fullUrl, formParams);
      if (timingSafeEqualStrings(twilioSig, expected)) {
        return true;
      }
    }

    const telnyxSig = request.headers?.["telnyx-signature-ed25519"]?.trim() ?? "";
    const telnyxTs = request.headers?.["telnyx-timestamp"]?.trim() ?? "";
    const telnyxKey = getTelnyxPublicKey();
    if (telnyxSig !== "" && telnyxTs !== "" && telnyxKey !== "") {
      if (verifyTelnyxSignature(telnyxKey, telnyxSig, telnyxTs, request.rawBody ?? "")) {
        return true;
      }
    }

    return false;
  };

  const handleHttp = (
    request: Pick<RawHttpRequest, "pathname" | "searchParams"> &
      Partial<Pick<RawHttpRequest, "method" | "headers" | "rawBody" | "url">>,
  ): HttpResponseSpec | undefined => {
    if (request.pathname !== "/api/telephony/twiml" && request.pathname !== "/api/telephony/texml") return undefined;
    const method = (request.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "POST") {
      return {
        status: 405,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
          allow: "GET, POST",
        },
        body: JSON.stringify({ error: "method_not_allowed", message: "Use GET or POST for telephony webhooks." }),
      };
    }
    if (!isAuthorizedWebhook(request)) {
      return {
        status: 401,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
        body: JSON.stringify({
          error: "unauthorized",
          message: "Valid Twilio/Telnyx webhook signature or BLUEBOX_TELEPHONY_SECRET required.",
        }),
      };
    }
    const xmlHeaders = {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };
    if (isStopped()) {
      return {
        status: 200,
        headers: xmlHeaders,
        body: '<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Hangup />\n</Response>',
      };
    }
    const baseUrl = options.getBaseUrl().replace(/\/+$/, "");
    const callId = sanitizeCallId(request.searchParams.callId, `carrier-${String(Date.now()).slice(-6)}`);
    const voiceId = sanitizeVoiceId(request.searchParams.voiceId);
    const objective = sanitizeObjective(
      request.searchParams.objective,
      "Handle an automated Bluebox local-voice phone call.",
    );
    const streamToken = mintStreamToken(callId, voiceId, objective);
    const wsUrl = `${baseUrl.replace(/^http/i, "ws")}/api/telephony/stream?token=${encodeURIComponent(streamToken)}`;
    const xml =
      request.pathname === "/api/telephony/texml"
        ? buildTexmlResponse({ streamUrl: wsUrl, callId, voiceId, objective })
        : buildTwimlResponse({ streamUrl: wsUrl, callId, voiceId, objective });
    return {
      status: 200,
      headers: xmlHeaders,
      body: xml,
    };
  };

  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): boolean => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      return false;
    }
    if (parsedUrl.pathname !== "/api/telephony/stream") return false;

    const originHeader = req.headers.origin;
    if (typeof originHeader === "string" && originHeader.trim() !== "") {
      const allowedOrigin = parseOriginOrEmpty(options.getBaseUrl());
      if (originHeader.trim().toLowerCase() !== allowedOrigin) {
        return rejectUpgradeSocket(socket, "403 Forbidden");
      }
    }

    const searchRecord: Record<string, string> = {};
    parsedUrl.searchParams.forEach((value, key) => {
      searchRecord[key] = value;
    });
    const reqHeaders: Record<string, string | undefined> = {
      authorization: firstHeaderValue(req.headers.authorization),
      "x-bluebox-telephony-token": firstHeaderValue(req.headers["x-bluebox-telephony-token"]),
    };
    const token = extractRequestToken(reqHeaders, searchRecord);
    let grant = token !== "" ? consumeStreamToken(token) : undefined;
    if (!grant) {
      const sharedSecret = getSharedSecret();
      if (sharedSecret !== "" && token !== "" && timingSafeEqualStrings(token, sharedSecret)) {
        grant = {
          callId: `stream-${String(Date.now()).slice(-6)}`,
          voiceId: DEFAULT_VOICE_ID,
          objective: "Hold a concise, helpful phone conversation.",
          expiresAt: Date.now() + STREAM_TOKEN_TTL_MS,
          allowParamOverride: true,
        };
      }
    }
    if (!grant) {
      return rejectUpgradeSocket(socket, "401 Unauthorized");
    }
    if (isStopped() || activeSockets.size >= MAX_TELEPHONY_WS_SESSIONS) {
      return rejectUpgradeSocket(socket, "503 Service Unavailable");
    }

    const verifiedGrant = grant;
    wss.handleUpgrade(req, socket, head, (ws) => attachTelephonySocket(ws, verifiedGrant, options, activeSockets));
    return true;
  };

  const close = async (): Promise<void> => {
    await Promise.race([
      Promise.allSettled([...activeSockets.values()].map((hangUp) => hangUp("Bluebox is shutting down"))),
      Effect.runPromise(Effect.sleep(Duration.millis(SHUTDOWN_HANG_UP_BUDGET_MS))),
    ]);
    activeSockets.clear();
    authorizedStreams.clear();
    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });
  };

  return { handleHttp, handleUpgrade, close };
}
