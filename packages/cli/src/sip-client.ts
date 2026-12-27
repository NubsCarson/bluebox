import crypto from "node:crypto";
import dgram from "node:dgram";
import dns from "node:dns/promises";
import net from "node:net";
import os from "node:os";
import { DEFAULT_VOICE_ID, normalizePhoneNumber } from "@bluebox/core";
import {
  CARRIER_STILL_ON_THE_LINE,
  NOT_APPROVED_MESSAGE,
  takeApprovalToDial,
  type ApprovalDesk,
  type ApprovalSubject,
  type BlueboxStoreHandle,
  type ChatRelayHub,
} from "@bluebox/phone";
import type { VoiceClient } from "@bluebox/voice";
import { Duration, Effect, Fiber } from "effect";
import {
  chosenBrainUrl,
  discoverLiveBrain,
  generateBrainReply,
  type ChatTurnMessage,
  type DiscoveredBrain,
} from "./commands/brain.ts";
import { STOP_SIGNALS, approveLiveDial, endLiveCallRecord, ensureLiveCallRecord, watchCallStop } from "./context.ts";
import {
  concatInt16,
  decodeUlawToPcm16,
  decodeWavToPcm16,
  encodePcm16ToUlaw,
  encodeWavPcm16,
  pcm16Rms,
  resamplePcm16,
} from "./telephony-streams.ts";

export interface SipParsedMessage {
  readonly isResponse: boolean;
  readonly statusCode: number;
  readonly method: string;
  readonly startLine: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface SipDigestChallenge {
  readonly realm: string;
  readonly nonce: string;
  readonly qop?: string;
  readonly opaque?: string;
  readonly algorithm?: string;
}

export interface SipDigestInput {
  readonly username: string;
  readonly password: string;
  readonly method: string;
  readonly uri: string;
  readonly challenge: SipDigestChallenge;
  readonly nc?: string;
  readonly cnonce?: string;
}

export interface SipCallOptions {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly relayHub?: ChatRelayHub;
  readonly sipHost: string;
  readonly hostPickedForThisCall?: boolean;
  readonly sipPort?: number;
  readonly sipUser: string;
  readonly sipPassword: string;
  readonly fromNumber: string;
  readonly toNumber: string;
  readonly voiceId?: string;
  readonly objective?: string;
  readonly approvals: ApprovalDesk;
  readonly llmUrl?: string;
  readonly llmModel?: string;
  readonly answerTimeoutMs?: number;
  readonly maxDurationMs?: number;
  readonly finalAnswerTimeoutMs?: number;
  readonly onEvent?: (line: string) => void;
}

const DEFAULT_SIP_ANSWER_TIMEOUT_MS = 30_000;
const DEFAULT_SIP_MAX_DURATION_MS = 30 * 60_000;
const MAX_RTP_SPEECH_SAMPLES_8K = 8000 * 15;
const MAX_SIP_HISTORY_TURNS = 24;
const FINAL_ANSWER_TIMEOUT_MS = 32_000;
const FIRST_HANG_UP_WAIT_MS = 300;
const LONGEST_HANG_UP_WAIT_MS = 4000;
const QUIET_HANG_UP_TRIES = 2;
const NEVER_ANSWERED_MESSAGE =
  "The phone company did not answer at all, so Bluebox cannot tell whether the phone rang. Check the other phone.";

function assertNoCrlf(value: string, field: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`Invalid SIP ${field}: control characters are not allowed.`);
  }
  return value;
}

function assertSafeSipHost(host: string): string {
  const trimmed = assertNoCrlf(host.trim(), "host");
  if (trimmed === "" || !/^[A-Za-z0-9.-]+$/.test(trimmed)) {
    throw new Error(`Invalid SIP host "${host}".`);
  }
  return trimmed;
}

function assertValidPort(port: number, field: string): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid SIP ${field}: ${String(port)}.`);
  }
  return port;
}

function escapeQuotedParam(value: string, field: string): string {
  return assertNoCrlf(value, field).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function digestHashHex(algorithm: "MD5" | "SHA-256", input: string): string {
  return crypto.createHash(algorithm === "SHA-256" ? "sha256" : "md5").update(input, "utf8").digest("hex");
}

function resolveDigestAlgorithm(raw: string | undefined): "MD5" | "SHA-256" {
  const normalized = (raw ?? "MD5").trim().toUpperCase();
  if (normalized === "MD5") return "MD5";
  if (normalized === "SHA-256" || normalized === "SHA256") return "SHA-256";
  throw new Error(`Unsupported SIP Digest algorithm "${raw ?? ""}".`);
}

function detectLocalIpv4(): string {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && !entry.internal) {
        return entry.address;
      }
    }
  }
  return "127.0.0.1";
}

function isValidIpv4(ip: string): boolean {
  if (net.isIPv4(ip)) {
    return ip !== "0.0.0.0";
  }
  return false;
}

export function parseSipMessage(raw: string): SipParsedMessage {
  const sepMatch = /\r?\n\r?\n/.exec(raw);
  const head = sepMatch ? raw.slice(0, sepMatch.index) : raw;
  const body = sepMatch ? raw.slice(sepMatch.index + sepMatch[0].length) : "";
  const lines = head.split(/\r?\n/);
  const startLine = (lines[0] ?? "").replace(/[\r\n\0]/g, "");
  const headers: Record<string, string> = {};
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).replace(/[\r\n\0]/g, "").trim();
    headers[key] = headers[key] ? `${headers[key]}, ${val}` : val;
  }
  const parts = startLine.split(/\s+/);
  const isResponse = (parts[0] ?? "").toUpperCase().startsWith("SIP/");
  const statusCode = isResponse ? Number.parseInt(parts[1] ?? "0", 10) || 0 : 0;
  const method = isResponse ? "" : (parts[0] ?? "").toUpperCase();
  return { isResponse, statusCode, method, startLine, headers, body };
}

export function parseDigestChallenge(header: string): SipDigestChallenge | undefined {
  if (/[\r\n\0]/.test(header)) return undefined;
  const cleaned = header.replace(/^Digest\s+/i, "");
  const params: Record<string, string> = {};
  const regex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^,\s]+))/g;
  let match = regex.exec(cleaned);
  while (match !== null) {
    const key = (match[1] ?? "").toLowerCase();
    const rawVal = match[2] !== undefined ? match[2].replace(/\\(.)/g, "$1") : (match[3] ?? "");
    if (/[\r\n\0]/.test(rawVal)) return undefined;
    params[key] = rawVal;
    match = regex.exec(cleaned);
  }
  if (!params.realm || !params.nonce) return undefined;
  return {
    realm: params.realm,
    nonce: params.nonce,
    ...(params.qop ? { qop: params.qop } : {}),
    ...(params.opaque ? { opaque: params.opaque } : {}),
    ...(params.algorithm ? { algorithm: params.algorithm } : {}),
  };
}

export function computeSipDigestAuth(input: SipDigestInput): string {
  const username = assertNoCrlf(input.username, "username");
  const method = assertNoCrlf(input.method, "method");
  const uri = assertNoCrlf(input.uri, "uri");
  const realm = assertNoCrlf(input.challenge.realm, "realm");
  const nonce = assertNoCrlf(input.challenge.nonce, "nonce");
  const algo = resolveDigestAlgorithm(input.challenge.algorithm);
  const ha1 = digestHashHex(algo, `${username}:${realm}:${input.password}`);
  const ha2 = digestHashHex(algo, `${method}:${uri}`);
  const useAuthQop =
    typeof input.challenge.qop === "string" &&
    input.challenge.qop.split(",").some((q) => q.trim().toLowerCase() === "auth");
  const nc = input.nc ?? "00000001";
  if (!/^[0-9a-fA-F]{8}$/.test(nc)) {
    throw new Error(`Invalid SIP Digest nc "${nc}".`);
  }
  const cnonce = assertNoCrlf(input.cnonce ?? crypto.randomBytes(8).toString("hex"), "cnonce");
  const response = useAuthQop
    ? digestHashHex(algo, `${ha1}:${nonce}:${nc}:${cnonce}:auth:${ha2}`)
    : digestHashHex(algo, `${ha1}:${nonce}:${ha2}`);
  const parts = [
    `username="${escapeQuotedParam(username, "username")}"`,
    `realm="${escapeQuotedParam(realm, "realm")}"`,
    `nonce="${escapeQuotedParam(nonce, "nonce")}"`,
    `uri="${escapeQuotedParam(uri, "uri")}"`,
    `response="${response}"`,
    `algorithm=${algo}`,
  ];
  if (useAuthQop) {
    parts.push("qop=auth", `nc=${nc}`, `cnonce="${escapeQuotedParam(cnonce, "cnonce")}"`);
  }
  if (input.challenge.opaque) {
    parts.push(`opaque="${escapeQuotedParam(input.challenge.opaque, "opaque")}"`);
  }
  return `Digest ${parts.join(", ")}`;
}

export function buildSdpOffer(localIp: string, rtpPort: number): string {
  const safeIp = assertSafeSipHost(localIp);
  const safePort = assertValidPort(rtpPort, "rtpPort");
  const sessId = String(Math.floor(Date.now() / 1000));
  return [
    "v=0",
    `o=bluebox ${sessId} ${sessId} IN IP4 ${safeIp}`,
    "s=Bluebox Voice OS",
    `c=IN IP4 ${safeIp}`,
    "t=0 0",
    `m=audio ${String(safePort)} RTP/AVP 0 101`,
    "a=rtpmap:0 PCMU/8000",
    "a=rtpmap:101 telephone-event/8000",
    "a=fmtp:101 0-15",
    "a=ptime:20",
    "a=sendrecv",
    "",
  ].join("\r\n");
}

export function parseSdpRemoteMedia(sdp: string): { readonly host: string; readonly port: number } | undefined {
  const lines = sdp.split(/\r?\n/);
  let host = "";
  let port = 0;
  for (const line of lines) {
    const cMatch = /^c=IN\s+IP4\s+([^\s/]+)/.exec(line);
    if (cMatch?.[1]) host = cMatch[1];
    const mMatch = /^m=audio\s+(\d+)\s+/.exec(line);
    if (mMatch?.[1]) port = Number.parseInt(mMatch[1], 10);
  }
  return isValidIpv4(host) && port >= 1 && port <= 65535 ? { host, port } : undefined;
}

export function buildSipRequest(params: {
  readonly method: "INVITE" | "ACK" | "BYE" | "CANCEL";
  readonly uri: string;
  readonly localIp: string;
  readonly localSipPort: number;
  readonly branch: string;
  readonly fromUri: string;
  readonly fromTag: string;
  readonly toUri: string;
  readonly toTag?: string;
  readonly routes?: readonly string[];
  readonly callId: string;
  readonly cseq: number;
  readonly authHeaderName?: "Authorization" | "Proxy-Authorization";
  readonly authHeaderValue?: string;
  readonly body?: string;
}): string {
  const uri = assertNoCrlf(params.uri, "uri");
  const localIp = assertSafeSipHost(params.localIp);
  const localSipPort = assertValidPort(params.localSipPort, "localSipPort");
  const branch = assertNoCrlf(params.branch, "branch");
  const fromUri = assertNoCrlf(params.fromUri, "fromUri");
  const fromTag = assertNoCrlf(params.fromTag, "fromTag");
  const toUri = assertNoCrlf(params.toUri, "toUri");
  const toTag = params.toTag !== undefined ? assertNoCrlf(params.toTag, "toTag") : undefined;
  const callId = assertNoCrlf(params.callId, "callId");
  const toLine = toTag ? `<${toUri}>;tag=${toTag}` : `<${toUri}>`;
  const body = params.body ?? "";
  const lines = [
    `${params.method} ${uri} SIP/2.0`,
    `Via: SIP/2.0/UDP ${localIp}:${String(localSipPort)};branch=${branch};rport`,
    "Max-Forwards: 70",
    `From: <${fromUri}>;tag=${fromTag}`,
    `To: ${toLine}`,
    `Call-ID: ${callId}`,
    `CSeq: ${String(params.cseq)} ${params.method}`,
    `Contact: <sip:bluebox@${localIp}:${String(localSipPort)}>`,
    "User-Agent: Bluebox/0.1.0",
    ...(params.routes ?? []).map((route) => `Route: ${assertNoCrlf(route, "route")}`),
  ];
  if (params.authHeaderName && params.authHeaderValue) {
    lines.push(`${params.authHeaderName}: ${assertNoCrlf(params.authHeaderValue, "authHeaderValue")}`);
  }
  if (body.length > 0) {
    lines.push("Content-Type: application/sdp");
  }
  lines.push(`Content-Length: ${String(Buffer.byteLength(body, "utf8"))}`, "", body);
  return lines.join("\r\n");
}

export function encodeRtpPacket(
  payload: Uint8Array,
  seq: number,
  timestamp: number,
  ssrc: number,
  payloadType = 0,
  marker = false,
): Uint8Array {
  const packet = new Uint8Array(12 + payload.length);
  const view = new DataView(packet.buffer);
  view.setUint8(0, 0x80);
  view.setUint8(1, (marker ? 0x80 : 0) | (payloadType & 0x7f));
  view.setUint16(2, seq & 0xffff, false);
  view.setUint32(4, timestamp >>> 0, false);
  view.setUint32(8, ssrc >>> 0, false);
  packet.set(payload, 12);
  return packet;
}

export function decodeRtpPacket(packet: Uint8Array): {
  readonly version: number;
  readonly payloadType: number;
  readonly seq: number;
  readonly timestamp: number;
  readonly ssrc: number;
  readonly payload: Uint8Array;
} | undefined {
  if (packet.length < 12) return undefined;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const b0 = view.getUint8(0);
  const version = (b0 >> 6) & 0x03;
  if (version !== 2) return undefined;
  const csrcCount = b0 & 0x0f;
  const hasExtension = (b0 & 0x10) !== 0;
  let offset = 12 + csrcCount * 4;
  if (hasExtension) {
    if (offset + 4 > packet.length) return undefined;
    const extWords = view.getUint16(offset + 2, false);
    offset += 4 + extWords * 4;
  }
  if (offset > packet.length) return undefined;
  return {
    version,
    payloadType: view.getUint8(1) & 0x7f,
    seq: view.getUint16(2, false),
    timestamp: view.getUint32(4, false),
    ssrc: view.getUint32(8, false),
    payload: packet.subarray(offset),
  };
}

function extractHeaderTag(headerValue: string | undefined): string | undefined {
  if (!headerValue) return undefined;
  const match = /;tag=([^;\s\r\n]+)/i.exec(headerValue);
  return match?.[1];
}

function bindUdpSocket(socket: dgram.Socket): Promise<number> {
  return new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(0, () => {
      socket.off("error", reject);
      const addr = socket.address();
      resolve(typeof addr === "string" ? 0 : addr.port);
    });
  });
}

function safeCloseUdp(socket: dgram.Socket): void {
  try {
    socket.close();
  } catch {
    return;
  }
}

async function resolveCarrierReply(params: {
  readonly store: BlueboxStoreHandle;
  readonly relayHub?: ChatRelayHub;
  readonly callId: string;
  readonly heard: string;
  readonly objective: string;
  readonly history: ChatTurnMessage[];
  readonly brain: DiscoveredBrain;
}): Promise<{ readonly spoken: string; readonly endCall: boolean }> {
  const { store, relayHub, callId, heard, objective, history, brain } = params;
  if (relayHub) {
    const waiters = await Effect.runPromise(relayHub.activeAgentCount(callId)).catch(() => 0);
    if (waiters > 0) {
      const relayRes = await Effect.runPromise(
        relayHub.submitCallerTurn({ callId, heard, objective, timeoutMs: 25_000 }),
      );
      if (relayRes.status === "replied") {
        return { spoken: relayRes.reply, endCall: false };
      }
    }
  }
  if (brain.kind === "chat-relay" && relayHub) {
    const relayRes = await Effect.runPromise(
      relayHub.submitCallerTurn({ callId, heard, objective, timeoutMs: 25_000 }),
    );
    return relayRes.status === "replied" ? { spoken: relayRes.reply, endCall: false } : { spoken: "", endCall: false };
  }
  if (brain.kind === "chat-relay") {
    return { spoken: "", endCall: false };
  }
  history.push({ role: "user", content: heard });
  if (history.length > MAX_SIP_HISTORY_TURNS) {
    history.splice(0, history.length - MAX_SIP_HISTORY_TURNS);
  }
  const policy = await Effect.runPromise(store.policyMachine.get());
  const sys = [
    `You are an AI voice assistant on a live phone call. Objective: ${objective}`,
    policy.requireDisclosure ? "On your first reply, disclose upfront that you are an AI assistant calling via Bluebox." : "",
    "Respond naturally in 1-2 short sentences (under 180 characters), zero markdown. Append [END_CALL] when saying goodbye.",
  ]
    .filter(Boolean)
    .join(" ");
  const gen = await generateBrainReply(brain, sys, history.slice(-14));
  if (gen.spoken) {
    history.push({ role: "assistant", content: gen.spoken });
    if (history.length > MAX_SIP_HISTORY_TURNS) {
      history.splice(0, history.length - MAX_SIP_HISTORY_TURNS);
    }
  }
  return { spoken: gen.spoken, endCall: gen.endCall };
}

interface SipDialogContext {
  readonly sipHost: string;
  readonly sipUser: string;
  readonly sipPassword: string;
  readonly targetUri: string;
  readonly fromUri: string;
  readonly fromTag: string;
  readonly localIp: string;
  readonly localSipPort: number;
  readonly sipCallId: string;
  readonly sdpOffer: string;
  readonly sendSip: (raw: string) => void;
  readonly log: (msg: string) => void;
  readonly onLineClosed: () => void;
  readonly onAnswered: (media: { readonly host: string; readonly port: number } | undefined) => void;
  cseq: number;
  inviteCseq: number;
  inviteBranch: string;
  lastInviteRaw: string;
  toTag?: string;
  remoteTarget?: string;
  routes: readonly string[];
  hangUpRaw: string;
  firstHeardAt: number;
  cancelAccepted: boolean;
  cancelledAfterRinging: boolean;
  answered: boolean;
  ended: boolean;
  lineClosed: boolean;
  authTried: boolean;
  byeAuthTried: boolean;
  failureMessage?: string;
}

function makeSignal(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function closeSipLine(ctx: SipDialogContext): void {
  ctx.ended = true;
  ctx.lineClosed = true;
  ctx.onLineClosed();
}

function rememberRemoteTarget(ctx: SipDialogContext, msg: SipParsedMessage): void {
  const contact = msg.headers.contact ?? "";
  const target = /<(sips?:[^>\s]+)>/i.exec(contact)?.[1] ?? /^(sips?:[^;\s]+)/i.exec(contact)?.[1];
  if (target) ctx.remoteTarget = target;
  ctx.routes = (msg.headers["record-route"] ?? "").match(/<[^>\s]+>[^,]*/g)?.reverse() ?? [];
}

function sendInviteAck(ctx: SipDialogContext, branch: string): void {
  ctx.sendSip(
    buildSipRequest({
      method: "ACK",
      uri: ctx.targetUri,
      localIp: ctx.localIp,
      localSipPort: ctx.localSipPort,
      branch,
      fromUri: ctx.fromUri,
      fromTag: ctx.fromTag,
      toUri: ctx.targetUri,
      ...(ctx.toTag ? { toTag: ctx.toTag } : {}),
      callId: ctx.sipCallId,
      cseq: ctx.inviteCseq,
    }),
  );
}

function sendSipHangUp(
  ctx: SipDialogContext,
  auth?: { readonly name: "Authorization" | "Proxy-Authorization"; readonly challenge: SipDigestChallenge },
): void {
  if (ctx.hangUpRaw === "" || auth) {
    const byeUri = ctx.remoteTarget ?? ctx.targetUri;
    if (ctx.answered) ctx.cseq += 1;
    ctx.hangUpRaw = buildSipRequest({
      method: ctx.answered ? "BYE" : "CANCEL",
      uri: ctx.answered ? byeUri : ctx.targetUri,
      localIp: ctx.localIp,
      localSipPort: ctx.localSipPort,
      branch: ctx.answered ? `z9hG4bK-${crypto.randomBytes(6).toString("hex")}` : ctx.inviteBranch,
      fromUri: ctx.fromUri,
      fromTag: ctx.fromTag,
      toUri: ctx.targetUri,
      ...(ctx.answered && ctx.toTag ? { toTag: ctx.toTag } : {}),
      ...(ctx.answered ? { routes: ctx.routes } : {}),
      callId: ctx.sipCallId,
      cseq: ctx.answered ? ctx.cseq : ctx.inviteCseq,
      ...(auth
        ? {
            authHeaderName: auth.name,
            authHeaderValue: computeSipDigestAuth({
              username: ctx.sipUser,
              password: ctx.sipPassword,
              method: "BYE",
              uri: byeUri,
              challenge: auth.challenge,
            }),
          }
        : {}),
    });
  }
  ctx.sendSip(ctx.hangUpRaw);
}

function handleHangUpResponse(ctx: SipDialogContext, msg: SipParsedMessage): void {
  const method = /\b(INVITE|BYE|CANCEL)\b/i.exec(msg.headers.cseq ?? "")?.[1]?.toUpperCase();
  if (method === "BYE") {
    const proxy = msg.statusCode === 407;
    if ((msg.statusCode === 401 || proxy) && !ctx.byeAuthTried) {
      ctx.byeAuthTried = true;
      const challenge = parseDigestChallenge(msg.headers[proxy ? "proxy-authenticate" : "www-authenticate"] ?? "");
      try {
        if (challenge) sendSipHangUp(ctx, { name: proxy ? "Proxy-Authorization" : "Authorization", challenge });
      } catch (error: unknown) {
        ctx.log(`[bluebox] Hang-up password check failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      return;
    }
    if ((msg.statusCode >= 200 && msg.statusCode < 300) || msg.statusCode === 408 || msg.statusCode === 481) {
      closeSipLine(ctx);
    }
    return;
  }
  if (method === "CANCEL") {
    ctx.cancelAccepted = msg.statusCode === 200;
    return;
  }
  if (method !== "INVITE") return;
  if (msg.statusCode < 200) {
    if (!ctx.cancelledAfterRinging) sendSipHangUp(ctx);
    ctx.cancelledAfterRinging = true;
  } else if (msg.statusCode < 300) {
    sendInviteAck(ctx, `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`);
    if (ctx.answered) return;
    ctx.answered = true;
    rememberRemoteTarget(ctx, msg);
    ctx.log("[bluebox] The call was picked up while it was being cancelled. Hanging up.");
    ctx.hangUpRaw = "";
    sendSipHangUp(ctx);
  } else {
    sendInviteAck(ctx, ctx.inviteBranch);
    closeSipLine(ctx);
  }
}

async function waitForFinalAnswer(
  dialog: SipDialogContext,
  lineClosed: Promise<void>,
  invitedAt: number,
  timeoutMs: number,
): Promise<void> {
  let since = dialog.firstHeardAt === 0 ? invitedAt : Date.now();
  let hangingUpAnswered = dialog.answered;
  let waitMs = FIRST_HANG_UP_WAIT_MS;
  for (let tries = 1; !dialog.lineClosed; tries += 1) {
    if (dialog.answered && !hangingUpAnswered) {
      hangingUpAnswered = true;
      since = Date.now();
      waitMs = FIRST_HANG_UP_WAIT_MS;
    }
    const leftMs = Math.max(since, dialog.firstHeardAt) + timeoutMs - Date.now();
    if (leftMs <= 0) return;
    if (tries > QUIET_HANG_UP_TRIES) dialog.log(`[bluebox] ${CARRIER_STILL_ON_THE_LINE} Trying again.`);
    if (dialog.answered || !dialog.cancelAccepted) sendSipHangUp(dialog);
    await Promise.race([lineClosed, Effect.runPromise(Effect.sleep(Duration.millis(Math.min(waitMs, leftMs))))]);
    waitMs = Math.min(LONGEST_HANG_UP_WAIT_MS, waitMs * 2);
  }
}

function handleSipDatagram(ctx: SipDialogContext, raw: string): void {
  if (ctx.lineClosed) return;
  const msg = parseSipMessage(raw);
  const incomingCallId = msg.headers["call-id"]?.trim() ?? "";
  if (incomingCallId !== ctx.sipCallId) {
    return;
  }

  if (!msg.isResponse && msg.method === "BYE") {
    const byeFromTag = extractHeaderTag(msg.headers.from);
    const byeToTag = extractHeaderTag(msg.headers.to);
    if (byeToTag !== ctx.fromTag && byeFromTag !== ctx.fromTag) {
      return;
    }
    const safeVia = (msg.headers.via ?? "").replace(/[\r\n\0]/g, "");
    const safeFrom = (msg.headers.from ?? "").replace(/[\r\n\0]/g, "");
    const safeTo = (msg.headers.to ?? "").replace(/[\r\n\0]/g, "");
    const safeCseq = (msg.headers.cseq ?? "1 BYE").replace(/[\r\n\0]/g, "");
    ctx.sendSip(
      [
        "SIP/2.0 200 OK",
        `Via: ${safeVia}`,
        `From: ${safeFrom}`,
        `To: ${safeTo}`,
        `Call-ID: ${ctx.sipCallId}`,
        `CSeq: ${safeCseq}`,
        "Content-Length: 0",
        "",
        "",
      ].join("\r\n"),
    );
    closeSipLine(ctx);
    return;
  }

  if (!msg.isResponse) return;
  const respFromTag = extractHeaderTag(msg.headers.from);
  if (respFromTag !== undefined && respFromTag !== ctx.fromTag) {
    return;
  }
  ctx.toTag = extractHeaderTag(msg.headers.to) ?? ctx.toTag;
  if (ctx.firstHeardAt === 0) ctx.firstHeardAt = Date.now();
  if (ctx.ended) {
    handleHangUpResponse(ctx, msg);
    return;
  }

  if ((msg.statusCode === 401 || msg.statusCode === 407) && !ctx.authTried) {
    ctx.authTried = true;
    sendInviteAck(ctx, ctx.inviteBranch);
    const challengeHeader = msg.statusCode === 407 ? msg.headers["proxy-authenticate"] : msg.headers["www-authenticate"];
    const challenge = challengeHeader ? parseDigestChallenge(challengeHeader) : undefined;
    if (!challenge) {
      ctx.failureMessage = `SIP authentication challenge missing or malformed (${msg.startLine})`;
      closeSipLine(ctx);
      return;
    }
    let authVal: string;
    try {
      authVal = computeSipDigestAuth({
        username: ctx.sipUser,
        password: ctx.sipPassword,
        method: "INVITE",
        uri: ctx.targetUri,
        challenge,
      });
    } catch (error: unknown) {
      ctx.failureMessage = error instanceof Error ? error.message : String(error);
      closeSipLine(ctx);
      return;
    }
    ctx.cseq += 1;
    ctx.inviteCseq = ctx.cseq;
    ctx.inviteBranch = `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`;
    const authInvite = buildSipRequest({
      method: "INVITE",
      uri: ctx.targetUri,
      localIp: ctx.localIp,
      localSipPort: ctx.localSipPort,
      branch: ctx.inviteBranch,
      fromUri: ctx.fromUri,
      fromTag: ctx.fromTag,
      toUri: ctx.targetUri,
      callId: ctx.sipCallId,
      cseq: ctx.inviteCseq,
      authHeaderName: msg.statusCode === 407 ? "Proxy-Authorization" : "Authorization",
      authHeaderValue: authVal,
      body: ctx.sdpOffer,
    });
    ctx.lastInviteRaw = authInvite;
    ctx.sendSip(authInvite);
    return;
  }

  if (msg.statusCode === 200 && !ctx.answered) {
    ctx.answered = true;
    const media = parseSdpRemoteMedia(msg.body);
    ctx.log(`[bluebox] SIP answered (${media ? `${media.host}:${String(media.port)}` : "no-sdp"})`);
    rememberRemoteTarget(ctx, msg);
    ctx.onAnswered(media);
    sendInviteAck(ctx, `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`);
    return;
  }

  if (msg.statusCode >= 400) {
    sendInviteAck(ctx, ctx.inviteBranch);
    ctx.log(`[bluebox] SIP rejected: ${msg.startLine}`);
    ctx.failureMessage = `SIP rejected: ${msg.startLine}`;
    closeSipLine(ctx);
  }
}

function startSipTimerFiber(params: {
  readonly dialog: SipDialogContext;
  readonly answerTimeoutMs: number;
  readonly maxDurationMs: number;
  readonly sendSip: (raw: string) => void;
  readonly hangUp: (reason: string) => void;
}) {
  return Effect.runFork(
    Effect.gen(function* () {
      const startedAt = Date.now();
      let nextRetryDelay = 500;
      while (!params.dialog.answered && !params.dialog.ended) {
        const remaining = params.answerTimeoutMs - (Date.now() - startedAt);
        if (remaining <= 0) {
          params.dialog.failureMessage = `SIP call timed out waiting for answer after ${String(params.answerTimeoutMs)}ms`;
          params.hangUp("no answer");
          return;
        }
        yield* Effect.sleep(Duration.millis(Math.min(nextRetryDelay, remaining)));
        if (!params.dialog.answered && !params.dialog.ended && Date.now() - startedAt < params.answerTimeoutMs) {
          params.sendSip(params.dialog.lastInviteRaw);
          nextRetryDelay = Math.min(4000, nextRetryDelay * 2);
        }
      }
      const remainingCall = params.maxDurationMs - (Date.now() - startedAt);
      if (!params.dialog.ended && remainingCall > 0) {
        yield* Effect.sleep(Duration.millis(remainingCall));
      }
      if (!params.dialog.ended) {
        params.hangUp("longest call length reached");
      }
    }),
  );
}

function attachSipRtpPipeline(params: {
  readonly options: SipCallOptions;
  readonly dialog: SipDialogContext;
  readonly rtpSock: dgram.Socket;
  readonly sipCallId: string;
  readonly voiceId: string;
  readonly objective: string;
  readonly getRemoteMedia: () => { readonly host: string; readonly port: number } | undefined;
  readonly onTurnIncrement: () => void;
  readonly hangUp: (reason: string) => void;
  readonly log: (msg: string) => void;
}): void {
  const ssrc = crypto.randomBytes(4).readUInt32BE(0);
  let rtpSeq = crypto.randomInt(0, 65535);
  let rtpTs = crypto.randomInt(0, 0x7fffffff);
  let cachedBrain: DiscoveredBrain | undefined;
  const history: ChatTurnMessage[] = [];
  let speaking = false;
  let busy = false;
  let voiced = false;
  let silentMs = 0;
  let speechSamples = 0;
  let chunks: Int16Array[] = [];

  const streamUlawOut = async (ulaw: Uint8Array) => {
    const remoteMedia = params.getRemoteMedia();
    if (!remoteMedia || params.dialog.ended) return;
    speaking = true;
    try {
      for (let off = 0; off < ulaw.length && !params.dialog.ended; off += 160) {
        const frame = ulaw.subarray(off, Math.min(off + 160, ulaw.length));
        const pkt = encodeRtpPacket(frame, rtpSeq, rtpTs, ssrc, 0, off === 0);
        rtpSeq = (rtpSeq + 1) & 0xffff;
        rtpTs = (rtpTs + frame.length) >>> 0;
        params.rtpSock.send(pkt, remoteMedia.port, remoteMedia.host, () => undefined);
        await Effect.runPromise(Effect.sleep(Duration.millis(20)));
      }
    } finally {
      speaking = false;
    }
  };

  const handleUtterance = async (pcm8k: Int16Array) => {
    if (busy || params.dialog.ended || pcm8k.length < 1600) return;
    busy = true;
    try {
      const wav = encodeWavPcm16(resamplePcm16(pcm8k, 8000, 16000), 16000);
      const stt = await Effect.runPromise(
        params.options.voiceClient.transcribe({ audio: wav, sampleRate: 16000, language: "en" }),
      );
      const heard = stt.text.trim();
      if (heard.replace(/[^a-zA-Z0-9]/g, "").length < 2) return;
      params.onTurnIncrement();
      params.log(`[CALLER] ${heard}`);
      await Effect.runPromise(
        params.options.store.recordCallTurn({ callId: params.sipCallId, speaker: "TurnCaller", text: heard }),
      ).catch(() => undefined);

      if (cachedBrain === undefined) {
        cachedBrain = (
          await discoverLiveBrain({
            ...(params.options.llmUrl ? { explicitUrl: params.options.llmUrl } : {}),
            ...(params.options.llmModel ? { explicitModel: params.options.llmModel } : {}),
          })
        ).selected;
      }
      const { spoken, endCall } = await resolveCarrierReply({
        store: params.options.store,
        ...(params.options.relayHub ? { relayHub: params.options.relayHub } : {}),
        callId: params.sipCallId,
        heard,
        objective: params.objective,
        history,
        brain: cachedBrain,
      });
      if (!spoken || params.dialog.ended) return;
      params.onTurnIncrement();
      params.log(`[AI] ${spoken}`);
      await Effect.runPromise(
        params.options.store.recordCallTurn({ callId: params.sipCallId, speaker: "TurnAgent", text: spoken }),
      ).catch(() => undefined);

      const tts = await Effect.runPromise(
        params.options.voiceClient.synthesize({
          text: spoken,
          voiceId: params.voiceId,
          modelId: "paradee-8m",
          sampleRate: 24000,
          container: "wav",
          encoding: "pcm_s16le",
        }),
      );
      const decoded = decodeWavToPcm16(tts.audio);
      await streamUlawOut(encodePcm16ToUlaw(resamplePcm16(decoded.pcm, decoded.sampleRate, 8000)));
      if (endCall) {
        params.hangUp("goodbye");
      }
    } catch (error: unknown) {
      params.log(`[bluebox] SIP utterance error: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      busy = false;
    }
  };

  const flushChunks = () => {
    if (chunks.length === 0) return;
    const captured = concatInt16(chunks);
    chunks = [];
    speechSamples = 0;
    voiced = false;
    silentMs = 0;
    void handleUtterance(captured);
  };

  params.rtpSock.on("message", (buf, rinfo) => {
    const remoteMedia = params.getRemoteMedia();
    if (params.dialog.ended || speaking || !remoteMedia) return;
    if (rinfo.address !== remoteMedia.host) return;
    const pkt = decodeRtpPacket(buf);
    if (!pkt || pkt.payloadType !== 0) return;
    const pcm = decodeUlawToPcm16(pkt.payload);
    if (pcm.length === 0) return;
    const rms = pcm16Rms(pcm);
    const ms = (pcm.length / 8000) * 1000;
    if (rms >= 0.015) {
      voiced = true;
      silentMs = 0;
      chunks.push(pcm);
      speechSamples += pcm.length;
      if (speechSamples >= MAX_RTP_SPEECH_SAMPLES_8K) {
        flushChunks();
      }
    } else if (voiced) {
      chunks.push(pcm);
      speechSamples += pcm.length;
      silentMs += ms;
      if (silentMs >= 550 || speechSamples >= MAX_RTP_SPEECH_SAMPLES_8K) {
        flushChunks();
      }
    }
  });
}

function describeSipCall(
  options: SipCallOptions,
  destination: string,
  text: string,
  sipHost: string,
): ApprovalSubject {
  const brainUrl = chosenBrainUrl(options.llmUrl);
  return {
    action: "call",
    destination,
    text,
    mode: "Carrier",
    picked: [
      ...(brainUrl === undefined ? [] : [`language model ${brainUrl}`]),
      ...(options.hostPickedForThisCall === true ? [`phone company ${sipHost}`] : []),
    ],
  };
}

export async function dialSipCall(
  options: SipCallOptions,
): Promise<
  | { readonly ok: true; readonly callId: string; readonly turns: number; readonly stoppedBy?: string }
  | { readonly ok: false; readonly message: string }
> {
  const normalized = normalizePhoneNumber(options.toNumber);
  if (!normalized) {
    return { ok: false, message: `Invalid E.164 destination: ${options.toNumber}` };
  }
  let sipHost: string;
  let sipPort: number;
  let sipUser: string;
  try {
    sipHost = assertSafeSipHost(options.sipHost);
    sipPort = assertValidPort(options.sipPort ?? 5060, "sipPort");
    sipUser = assertNoCrlf(options.sipUser.trim(), "sipUser");
    if (sipUser === "") {
      return { ok: false, message: "SIP username must be non-empty." };
    }
  } catch (error: unknown) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }

  const objective = options.objective ?? "Hold a natural, helpful phone conversation via Bluebox.";
  const decision = await approveLiveDial(
    options.store,
    options.approvals,
    describeSipCall(options, normalized, objective, sipHost),
  );
  if (!decision.allowed) {
    return { ok: false, message: `SIP dial to ${normalized} blocked by policy: ${decision.reason}` };
  }

  let resolvedSipIp: string;
  try {
    resolvedSipIp = net.isIPv4(sipHost)
      ? sipHost
      : (await dns.lookup(sipHost, { family: 4 })).address;
  } catch (error: unknown) {
    return {
      ok: false,
      message: `Unable to resolve SIP host "${sipHost}": ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const localIp = resolvedSipIp === "127.0.0.1" ? "127.0.0.1" : detectLocalIpv4();
  const sipSock = dgram.createSocket("udp4");
  const rtpSock = dgram.createSocket("udp4");
  const sipCallId = `bluebox-${crypto.randomBytes(6).toString("hex")}@${localIp}`;
  const fromTag = crypto.randomBytes(5).toString("hex");
  const targetUri = `sip:${normalized}@${sipHost}`;
  const cleanFrom = options.fromNumber.replace(/[^+0-9a-zA-Z_-]/g, "");
  const cleanUser = sipUser.replace(/[^+0-9a-zA-Z_.-]/g, "") || "bluebox";
  const fromUri = `sip:${cleanFrom || cleanUser}@${sipHost}`;
  const voiceId = options.voiceId || DEFAULT_VOICE_ID;
  const answerTimeoutMs = Math.max(50, options.answerTimeoutMs ?? DEFAULT_SIP_ANSWER_TIMEOUT_MS);
  const maxDurationMs = Math.max(answerTimeoutMs, options.maxDurationMs ?? DEFAULT_SIP_MAX_DURATION_MS);
  let remoteMedia: { readonly host: string; readonly port: number } | undefined;
  let turnCount = 0;
  let stoppedBy = "";
  const log = (msg: string) => options.onEvent?.(msg);

  try {
    const [localSipPort, localRtpPort] = await Promise.all([bindUdpSocket(sipSock), bindUdpSocket(rtpSock)]);
    const sdpOffer = buildSdpOffer(localIp, localRtpPort);

    const lineClosed = makeSignal();
    let unconfirmed = false;
    const done = makeSignal();

    const initialBranch = `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`;
    const initialInvite = buildSipRequest({
      method: "INVITE",
      uri: targetUri,
      localIp,
      localSipPort,
      branch: initialBranch,
      fromUri,
      fromTag,
      toUri: targetUri,
      callId: sipCallId,
      cseq: 1,
      body: sdpOffer,
    });

    const pendingSipSends = new Set<Promise<void>>();
    const sendSip = (raw: string) => {
      const sendTask = new Promise<void>((resolve) => {
        try {
          sipSock.send(Buffer.from(raw, "utf8"), sipPort, resolvedSipIp, (err) => {
            if (err) {
              log(`[bluebox] SIP send error: ${err.message}`);
            }
            resolve();
          });
        } catch {
          resolve();
        }
      });
      pendingSipSends.add(sendTask);
      void sendTask.finally(() => {
        pendingSipSends.delete(sendTask);
      });
    };

    const dialog: SipDialogContext = {
      sipHost,
      sipUser,
      sipPassword: options.sipPassword,
      targetUri,
      fromUri,
      fromTag,
      localIp,
      localSipPort,
      sipCallId,
      sdpOffer,
      sendSip,
      log,
      onLineClosed: () => {
        lineClosed.resolve();
        done.resolve();
      },
      onAnswered: (media) => {
        remoteMedia = media;
      },
      cseq: 1,
      inviteCseq: 1,
      inviteBranch: initialBranch,
      lastInviteRaw: initialInvite,
      routes: [],
      hangUpRaw: "",
      firstHeardAt: 0,
      cancelAccepted: false,
      cancelledAfterRinging: false,
      answered: false,
      ended: false,
      lineClosed: false,
      authTried: false,
      byeAuthTried: false,
    };

    sipSock.on("error", (err) => {
      log(`[bluebox] SIP socket error: ${err.message}`);
      unconfirmed = dialog.firstHeardAt !== 0;
      dialog.failureMessage ??= `${unconfirmed ? `${CARRIER_STILL_ON_THE_LINE} ` : ""}SIP socket error: ${err.message}`;
      closeSipLine(dialog);
    });

    rtpSock.on("error", (err) => {
      log(`[bluebox] RTP socket error: ${err.message}`);
    });

    await ensureLiveCallRecord(options.store, {
      callId: sipCallId,
      destination: normalized,
      voiceId,
      mode: "Carrier",
      objective,
      transport: "carrier-sip",
      status: "CallLive",
    });

    let invitedAt = 0;
    const closeLine = async () => {
      if (invitedAt === 0) return;
      await waitForFinalAnswer(dialog, lineClosed.promise, invitedAt, options.finalAnswerTimeoutMs ?? FINAL_ANSWER_TIMEOUT_MS);
      if (dialog.lineClosed) return;
      unconfirmed = dialog.firstHeardAt !== 0;
      dialog.failureMessage = unconfirmed
        ? CARRIER_STILL_ON_THE_LINE
        : [dialog.failureMessage, NEVER_ANSWERED_MESSAGE].filter(Boolean).join(". ");
    };

    const hangUp = (reason: string) => {
      if (dialog.ended) return;
      dialog.ended = true;
      log(`[bluebox] Hanging up (${reason}).`);
      if (options.relayHub) {
        void Effect.runPromise(options.relayHub.cancelCallTurns(sipCallId)).catch(() => undefined);
      }
      void closeLine().finally(done.resolve);
    };

    const onSignal = () => hangUp("signal");
    for (const name of STOP_SIGNALS) process.on(name, onSignal);

    attachSipRtpPipeline({
      options,
      dialog,
      rtpSock,
      sipCallId,
      voiceId,
      objective,
      getRemoteMedia: () => remoteMedia,
      onTurnIncrement: () => {
        turnCount += 1;
      },
      hangUp,
      log,
    });

    sipSock.on("message", (buf, rinfo) => {
      if (rinfo.address !== resolvedSipIp) return;
      handleSipDatagram(dialog, buf.toString("utf8"));
    });

    const stopWatching = watchCallStop(options.store, () => sipCallId, (signal) => {
      stoppedBy = signal.reason;
      hangUp(signal.reason);
    });
    if (!dialog.ended) {
      if (takeApprovalToDial(decision.approval, { destination: normalized, text: objective, mode: "Carrier" })) {
        log(`[bluebox] Dialing SIP ${normalized} via ${sipHost}:${String(sipPort)}...`);
        invitedAt = Date.now();
        sendSip(initialInvite);
      } else {
        dialog.failureMessage = NOT_APPROVED_MESSAGE;
        closeSipLine(dialog);
      }
    }

    const timerFiber = startSipTimerFiber({
      dialog,
      answerTimeoutMs,
      maxDurationMs,
      sendSip,
      hangUp,
    });

    try {
      await done.promise;
    } finally {
      stopWatching();
      await Effect.runPromise(Fiber.interrupt(timerFiber).pipe(Effect.catch(() => Effect.void)));
      if (pendingSipSends.size > 0) {
        await Promise.allSettled([...pendingSipSends]);
      }
      for (const name of STOP_SIGNALS) process.off(name, onSignal);
      await endLiveCallRecord(options.store, {
        callId: sipCallId,
        destination: normalized,
        voiceId,
        mode: "Carrier",
        objective,
        transport: "carrier-sip",
        status: dialog.failureMessage ? "CallFailed" : stoppedBy !== "" ? "CallKilled" : "CallCompleted",
        turnCount,
        outcome: dialog.failureMessage ?? (stoppedBy !== "" ? `stopped: ${stoppedBy}` : "completed"),
        unconfirmed,
      });
    }

    if (dialog.failureMessage) {
      return { ok: false, message: dialog.failureMessage };
    }
    return { ok: true, callId: sipCallId, turns: turnCount, ...(stoppedBy !== "" ? { stoppedBy } : {}) };
  } finally {
    safeCloseUdp(sipSock);
    safeCloseUdp(rtpSock);
  }
}
