import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { CoreSpec, DEFAULT_VOICE_ID, normalizePhoneNumber } from "@bluebox/core";
import type { HttpResponseSpec, RawHttpRequest } from "@bluebox/mcp";
import type { BlueboxStoreHandle, ChatRelayHub } from "@bluebox/phone";
import type { VoiceClient } from "@bluebox/voice";
import { Effect } from "effect";
import { WebSocket, WebSocketServer } from "ws";
import { discoverLiveBrain, generateBrainReply, type ChatTurnMessage } from "./commands/brain.ts";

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
}

export interface DialTwilioCallInput {
  readonly accountSid: string;
  readonly authToken: string;
  readonly fromNumber: string;
  readonly toNumber: string;
  readonly twimlUrl: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildTwimlResponse(options: TwimlOptions): string {
  const voice = options.voiceId ?? DEFAULT_VOICE_ID;
  const objective = options.objective ?? "Hold a helpful, natural local-voice phone conversation.";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<Response>",
    "  <Connect>",
    `    <Stream url="${escapeXml(options.streamUrl)}">`,
    `      <Parameter name="callId" value="${escapeXml(options.callId)}" />`,
    `      <Parameter name="voiceId" value="${escapeXml(voice)}" />`,
    `      <Parameter name="objective" value="${escapeXml(objective)}" />`,
    "    </Stream>",
    "  </Connect>",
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
  const dstLen = Math.max(1, Math.round((samples.length * dstRate) / srcRate));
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
  const sampleRate = view.getUint32(24, true) || 24000;
  let offset = 12;
  while (offset + 8 <= wavBytes.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    const size = view.getUint32(offset + 4, true);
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

function frameRms(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const norm = (pcm[i] ?? 0) / 32768;
    sum += norm * norm;
  }
  return Math.sqrt(sum / pcm.length);
}

function concatInt16(chunks: readonly Int16Array[]): Int16Array {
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

export async function dialTwilioCall(
  store: BlueboxStoreHandle,
  input: DialTwilioCallInput,
  humanConfirmed: boolean,
): Promise<{ readonly ok: true; readonly callSid: string; readonly status: string } | { readonly ok: false; readonly message: string }> {
  const normalized = normalizePhoneNumber(input.toNumber);
  if (!normalized) {
    return { ok: false, message: `Invalid destination phone number: ${input.toNumber}` };
  }
  const policy = await Effect.runPromise(store.policyMachine.get());
  const allowed = CoreSpec.liveDialAllowedByPolicy(
    policy.posture,
    policy.killSwitch,
    policy.allowlist,
    normalized,
    humanConfirmed,
    "Carrier",
  );
  if (!allowed) {
    return { ok: false, message: `Twilio dial to ${normalized} denied by Bluebox policy (${policy.posture}).` };
  }
  const form = new URLSearchParams({
    To: normalized,
    From: input.fromNumber,
    Url: input.twimlUrl,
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
    },
  );
  if (!res.ok) {
    return { ok: false, message: `Twilio API returned HTTP ${String(res.status)}: ${await res.text()}` };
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
  const voice = options.voiceId ?? DEFAULT_VOICE_ID;
  const objective = options.objective ?? "Hold a helpful, natural local-voice phone conversation.";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<Response>",
    "  <Connect>",
    `    <Stream url="${escapeXml(options.streamUrl)}" bidirectionalMode="rtp" bidirectionalCodec="PCMU">`,
    `      <Parameter name="callId" value="${escapeXml(options.callId)}" />`,
    `      <Parameter name="voiceId" value="${escapeXml(voice)}" />`,
    `      <Parameter name="objective" value="${escapeXml(objective)}" />`,
    "    </Stream>",
    "  </Connect>",
    "</Response>",
  ].join("\n");
}

export async function dialTelnyxCall(
  store: BlueboxStoreHandle,
  input: DialTelnyxCallInput,
  humanConfirmed: boolean,
): Promise<{ readonly ok: true; readonly callSid: string; readonly status: string } | { readonly ok: false; readonly message: string }> {
  const normalized = normalizePhoneNumber(input.toNumber);
  if (!normalized) {
    return { ok: false, message: `Invalid destination phone number: ${input.toNumber}` };
  }
  const policy = await Effect.runPromise(store.policyMachine.get());
  const allowed = CoreSpec.liveDialAllowedByPolicy(
    policy.posture,
    policy.killSwitch,
    policy.allowlist,
    normalized,
    humanConfirmed,
    "Carrier",
  );
  if (!allowed) {
    return { ok: false, message: `Telnyx dial to ${normalized} denied by Bluebox policy (${policy.posture}).` };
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
        From: input.fromNumber,
        Url: input.texmlUrl,
      }),
    },
  );
  if (!res.ok) {
    return { ok: false, message: `Telnyx API returned HTTP ${String(res.status)}: ${await res.text()}` };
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
    readonly callSid?: string;
    readonly call_control_id?: string;
    readonly customParameters?: Readonly<Record<string, string>>;
    readonly custom_parameters?: Readonly<Record<string, string>>;
  };
  readonly media?: {
    readonly payload?: string;
    readonly track?: string;
  };
}

export function createTelephonyStreamHandler(options: TelephonyStreamHandlerOptions) {
  const wss = new WebSocketServer({ noServer: true });

  const handleHttp = (request: Pick<RawHttpRequest, "pathname" | "searchParams">): HttpResponseSpec | undefined => {
    if (request.pathname !== "/api/telephony/twiml" && request.pathname !== "/api/telephony/texml") return undefined;
    const baseUrl = options.getBaseUrl().replace(/\/+$/, "");
    const wsUrl = baseUrl.replace(/^http/i, "ws") + "/api/telephony/stream";
    const callId = request.searchParams.callId ?? `carrier-${String(Date.now()).slice(-6)}`;
    const voiceId = request.searchParams.voiceId ?? DEFAULT_VOICE_ID;
    const objective = request.searchParams.objective ?? "Handle an automated Bluebox local-voice phone call.";
    const xml =
      request.pathname === "/api/telephony/texml"
        ? buildTexmlResponse({ streamUrl: wsUrl, callId, voiceId, objective })
        : buildTwimlResponse({ streamUrl: wsUrl, callId, voiceId, objective });
    return {
      status: 200,
      headers: { "content-type": "application/xml; charset=utf-8" },
      body: xml,
    };
  };

  const attachSocket = (ws: WebSocket) => {
    let streamSid = "";
    let callId = `stream-${String(Date.now()).slice(-6)}`;
    let voiceId = DEFAULT_VOICE_ID;
    let objective = "Hold a concise, helpful phone conversation.";
    let turnCount = 0;
    let busy = false;
    let voiced = false;
    let silentMs = 0;
    let speechChunks: Int16Array[] = [];
    const history: ChatTurnMessage[] = [];

    const flushUtterance = async (pcm8k: Int16Array) => {
      if (busy || pcm8k.length < 1600) return;
      busy = true;
      try {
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
        const discovery = activeAgents > 0 ? undefined : await discoverLiveBrain();
        let replyText = "";
        if (activeAgents > 0 || discovery?.selected.kind === "chat-relay") {
          const relayRes = await Effect.runPromise(
            options.relayHub.submitCallerTurn({ callId, heard, objective, timeoutMs: 25_000 }),
          );
          if (relayRes.status === "replied") replyText = relayRes.reply;
        } else if (discovery) {
          history.push({ role: "user", content: heard });
          const policy = await Effect.runPromise(options.store.policyMachine.get());
          const sys = [
            `You are an AI voice assistant on a live phone call. Objective: ${objective}`,
            policy.requireDisclosure ? "Disclose upfront on the first turn that you are an AI assistant." : "",
            "Reply naturally in 1-2 short sentences (under 180 chars).",
          ]
            .filter(Boolean)
            .join(" ");
          const gen = await generateBrainReply(discovery.selected, sys, history.slice(-14));
          replyText = gen.spoken;
          if (replyText) history.push({ role: "assistant", content: replyText });
        }

        if (!replyText || ws.readyState !== WebSocket.OPEN) return;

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

    ws.on("message", (raw) => {
      let msg: TwilioWireMessage;
      try {
        msg = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw as Buffer).toString("utf8")) as TwilioWireMessage;
      } catch {
        return;
      }
      if (msg.event === "start") {
        streamSid = msg.start?.streamSid ?? msg.start?.stream_id ?? msg.streamSid ?? msg.stream_id ?? streamSid;
        const params = msg.start?.customParameters ?? msg.start?.custom_parameters ?? {};
        callId = params.callId ?? msg.start?.callSid ?? msg.start?.call_control_id ?? callId;
        voiceId = params.voiceId ?? voiceId;
        objective = params.objective ?? objective;
        return;
      }
      if (msg.event === "media" && typeof msg.media?.payload === "string") {
        const ulaw = Buffer.from(msg.media.payload, "base64");
        const pcm = decodeUlawToPcm16(ulaw);
        const rms = frameRms(pcm);
        const chunkMs = (pcm.length / 8000) * 1000;
        if (rms >= 0.015) {
          voiced = true;
          silentMs = 0;
          speechChunks.push(pcm);
        } else if (voiced) {
          speechChunks.push(pcm);
          silentMs += chunkMs;
          if (silentMs >= 550) {
            const full = concatInt16(speechChunks);
            speechChunks = [];
            voiced = false;
            silentMs = 0;
            void flushUtterance(full);
          }
        }
        return;
      }
      if (msg.event === "stop") {
        speechChunks = [];
        voiced = false;
      }
    });
  };

  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): boolean => {
    const pathname = (req.url ?? "/").split("?")[0] ?? "/";
    if (pathname !== "/api/telephony/stream") return false;
    wss.handleUpgrade(req, socket, head, (ws) => attachSocket(ws));
    return true;
  };

  return { handleHttp, handleUpgrade };
}
