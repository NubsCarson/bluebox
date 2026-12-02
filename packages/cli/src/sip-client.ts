import crypto from "node:crypto";
import dgram from "node:dgram";
import os from "node:os";
import { CoreSpec, DEFAULT_VOICE_ID, normalizePhoneNumber } from "@bluebox/core";
import type { BlueboxStoreHandle, ChatRelayHub } from "@bluebox/phone";
import type { VoiceClient } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import { discoverLiveBrain, generateBrainReply, type ChatTurnMessage } from "./commands/brain.ts";
import {
  decodeUlawToPcm16,
  decodeWavToPcm16,
  encodePcm16ToUlaw,
  encodeWavPcm16,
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
  readonly sipPort?: number;
  readonly sipUser: string;
  readonly sipPassword: string;
  readonly fromNumber: string;
  readonly toNumber: string;
  readonly voiceId?: string;
  readonly objective?: string;
  readonly humanConfirmed: boolean;
  readonly llmUrl?: string;
  readonly llmModel?: string;
  readonly onEvent?: (line: string) => void;
}

function md5Hex(input: string): string {
  return crypto.createHash("md5").update(input, "utf8").digest("hex");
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

export function parseSipMessage(raw: string): SipParsedMessage {
  const sepIdx = raw.indexOf("\r\n\r\n");
  const head = sepIdx >= 0 ? raw.slice(0, sepIdx) : raw;
  const body = sepIdx >= 0 ? raw.slice(sepIdx + 4) : "";
  const lines = head.split("\r\n");
  const startLine = lines[0] ?? "";
  const headers: Record<string, string> = {};
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    headers[key] = headers[key] ? `${headers[key]}, ${val}` : val;
  }
  const parts = startLine.split(/\s+/);
  const isResponse = (parts[0] ?? "").toUpperCase().startsWith("SIP/");
  const statusCode = isResponse ? Number.parseInt(parts[1] ?? "0", 10) || 0 : 0;
  const method = isResponse ? "" : (parts[0] ?? "").toUpperCase();
  return { isResponse, statusCode, method, startLine, headers, body };
}

export function parseDigestChallenge(header: string): SipDigestChallenge | undefined {
  const cleaned = header.replace(/^Digest\s+/i, "");
  const params: Record<string, string> = {};
  const regex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g;
  let match = regex.exec(cleaned);
  while (match !== null) {
    const key = (match[1] ?? "").toLowerCase();
    const value = match[2] ?? match[3] ?? "";
    params[key] = value;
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
  const { username, password, method, uri, challenge } = input;
  const ha1 = md5Hex(`${username}:${challenge.realm}:${password}`);
  const ha2 = md5Hex(`${method}:${uri}`);
  const useAuthQop = typeof challenge.qop === "string" && challenge.qop.split(",").some((q) => q.trim() === "auth");
  const nc = input.nc ?? "00000001";
  const cnonce = input.cnonce ?? crypto.randomBytes(8).toString("hex");
  const response = useAuthQop
    ? md5Hex(`${ha1}:${challenge.nonce}:${nc}:${cnonce}:auth:${ha2}`)
    : md5Hex(`${ha1}:${challenge.nonce}:${ha2}`);
  const parts = [
    `username="${username}"`,
    `realm="${challenge.realm}"`,
    `nonce="${challenge.nonce}"`,
    `uri="${uri}"`,
    `response="${response}"`,
    `algorithm=${challenge.algorithm ?? "MD5"}`,
  ];
  if (useAuthQop) {
    parts.push("qop=auth", `nc=${nc}`, `cnonce="${cnonce}"`);
  }
  if (challenge.opaque) {
    parts.push(`opaque="${challenge.opaque}"`);
  }
  return `Digest ${parts.join(", ")}`;
}

export function buildSdpOffer(localIp: string, rtpPort: number): string {
  const sessId = String(Math.floor(Date.now() / 1000));
  return [
    "v=0",
    `o=bluebox ${sessId} ${sessId} IN IP4 ${localIp}`,
    "s=Bluebox Voice OS",
    `c=IN IP4 ${localIp}`,
    "t=0 0",
    `m=audio ${String(rtpPort)} RTP/AVP 0 101`,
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
  return host !== "" && port > 0 ? { host, port } : undefined;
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
  readonly callId: string;
  readonly cseq: number;
  readonly authHeaderName?: "Authorization" | "Proxy-Authorization";
  readonly authHeaderValue?: string;
  readonly body?: string;
}): string {
  const toLine = params.toTag ? `<${params.toUri}>;tag=${params.toTag}` : `<${params.toUri}>`;
  const body = params.body ?? "";
  const lines = [
    `${params.method} ${params.uri} SIP/2.0`,
    `Via: SIP/2.0/UDP ${params.localIp}:${String(params.localSipPort)};branch=${params.branch};rport`,
    "Max-Forwards: 70",
    `From: <${params.fromUri}>;tag=${params.fromTag}`,
    `To: ${toLine}`,
    `Call-ID: ${params.callId}`,
    `CSeq: ${String(params.cseq)} ${params.method}`,
    `Contact: <sip:bluebox@${params.localIp}:${String(params.localSipPort)}>`,
    "User-Agent: Bluebox/0.1.0",
  ];
  if (params.authHeaderName && params.authHeaderValue) {
    lines.push(`${params.authHeaderName}: ${params.authHeaderValue}`);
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

function pcmRms(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const n = (pcm[i] ?? 0) / 32768;
    sum += n * n;
  }
  return Math.sqrt(sum / pcm.length);
}

function joinInt16(chunks: readonly Int16Array[]): Int16Array {
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Int16Array(len);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function extractToTag(toHeader: string | undefined): string | undefined {
  if (!toHeader) return undefined;
  const match = /;tag=([^;\s]+)/i.exec(toHeader);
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

async function resolveCarrierReply(params: {
  readonly store: BlueboxStoreHandle;
  readonly relayHub?: ChatRelayHub;
  readonly callId: string;
  readonly heard: string;
  readonly objective: string;
  readonly history: ChatTurnMessage[];
  readonly llmUrl?: string;
  readonly llmModel?: string;
}): Promise<{ readonly spoken: string; readonly endCall: boolean }> {
  const { store, relayHub, callId, heard, objective, history } = params;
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
  const discovery = await discoverLiveBrain({
    ...(params.llmUrl ? { explicitUrl: params.llmUrl } : {}),
    ...(params.llmModel ? { explicitModel: params.llmModel } : {}),
  });
  if (discovery.selected.kind === "chat-relay" && relayHub) {
    const relayRes = await Effect.runPromise(
      relayHub.submitCallerTurn({ callId, heard, objective, timeoutMs: 25_000 }),
    );
    return relayRes.status === "replied" ? { spoken: relayRes.reply, endCall: false } : { spoken: "", endCall: false };
  }
  if (discovery.selected.kind === "chat-relay") {
    return { spoken: "", endCall: false };
  }
  history.push({ role: "user", content: heard });
  const policy = await Effect.runPromise(store.policyMachine.get());
  const sys = [
    `You are an AI voice assistant on a live phone call. Objective: ${objective}`,
    policy.requireDisclosure ? "On your first reply, disclose upfront that you are an AI assistant calling via Bluebox." : "",
    "Respond naturally in 1-2 short sentences (under 180 characters), zero markdown. Append [END_CALL] when saying goodbye.",
  ]
    .filter(Boolean)
    .join(" ");
  const gen = await generateBrainReply(discovery.selected, sys, history.slice(-14));
  if (gen.spoken) history.push({ role: "assistant", content: gen.spoken });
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
  readonly onDone: () => void;
  readonly onAnswered: (media: { readonly host: string; readonly port: number } | undefined) => void;
  cseq: number;
  toTag?: string;
  answered: boolean;
  ended: boolean;
  authTried: boolean;
}

function handleSipDatagram(ctx: SipDialogContext, raw: string): void {
  const msg = parseSipMessage(raw);
  if (!msg.isResponse && msg.method === "BYE") {
    ctx.ended = true;
    ctx.sendSip(
      [
        "SIP/2.0 200 OK",
        `Via: ${msg.headers.via ?? ""}`,
        `From: ${msg.headers.from ?? ""}`,
        `To: ${msg.headers.to ?? ""}`,
        `Call-ID: ${msg.headers["call-id"] ?? ctx.sipCallId}`,
        `CSeq: ${msg.headers.cseq ?? "1 BYE"}`,
        "Content-Length: 0",
        "",
        "",
      ].join("\r\n"),
    );
    ctx.onDone();
    return;
  }
  if (!msg.isResponse) return;
  ctx.toTag = extractToTag(msg.headers.to) ?? ctx.toTag;

  if ((msg.statusCode === 401 || msg.statusCode === 407) && !ctx.authTried) {
    ctx.authTried = true;
    ctx.sendSip(
      buildSipRequest({
        method: "ACK",
        uri: ctx.targetUri,
        localIp: ctx.localIp,
        localSipPort: ctx.localSipPort,
        branch: `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`,
        fromUri: ctx.fromUri,
        fromTag: ctx.fromTag,
        toUri: ctx.targetUri,
        ...(ctx.toTag ? { toTag: ctx.toTag } : {}),
        callId: ctx.sipCallId,
        cseq: ctx.cseq,
      }),
    );
    const challengeHeader = msg.statusCode === 407 ? msg.headers["proxy-authenticate"] : msg.headers["www-authenticate"];
    const challenge = challengeHeader ? parseDigestChallenge(challengeHeader) : undefined;
    if (!challenge) {
      ctx.ended = true;
      ctx.onDone();
      return;
    }
    ctx.cseq += 1;
    const authVal = computeSipDigestAuth({
      username: ctx.sipUser,
      password: ctx.sipPassword,
      method: "INVITE",
      uri: ctx.targetUri,
      challenge,
    });
    ctx.sendSip(
      buildSipRequest({
        method: "INVITE",
        uri: ctx.targetUri,
        localIp: ctx.localIp,
        localSipPort: ctx.localSipPort,
        branch: `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`,
        fromUri: ctx.fromUri,
        fromTag: ctx.fromTag,
        toUri: ctx.targetUri,
        callId: ctx.sipCallId,
        cseq: ctx.cseq,
        authHeaderName: msg.statusCode === 407 ? "Proxy-Authorization" : "Authorization",
        authHeaderValue: authVal,
        body: ctx.sdpOffer,
      }),
    );
    return;
  }

  if (msg.statusCode === 200 && !ctx.answered) {
    ctx.answered = true;
    const media = parseSdpRemoteMedia(msg.body);
    ctx.log(`[bluebox] SIP answered (${media ? `${media.host}:${String(media.port)}` : "no-sdp"})`);
    ctx.onAnswered(media);
    ctx.sendSip(
      buildSipRequest({
        method: "ACK",
        uri: ctx.targetUri,
        localIp: ctx.localIp,
        localSipPort: ctx.localSipPort,
        branch: `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`,
        fromUri: ctx.fromUri,
        fromTag: ctx.fromTag,
        toUri: ctx.targetUri,
        ...(ctx.toTag ? { toTag: ctx.toTag } : {}),
        callId: ctx.sipCallId,
        cseq: ctx.cseq,
      }),
    );
    return;
  }

  if (msg.statusCode >= 400) {
    ctx.log(`[bluebox] SIP rejected: ${msg.startLine}`);
    ctx.ended = true;
    ctx.onDone();
  }
}

export async function dialSipCall(
  options: SipCallOptions,
): Promise<{ readonly ok: true; readonly callId: string; readonly turns: number } | { readonly ok: false; readonly message: string }> {
  const normalized = normalizePhoneNumber(options.toNumber);
  if (!normalized) {
    return { ok: false, message: `Invalid E.164 destination: ${options.toNumber}` };
  }
  const policy = await Effect.runPromise(options.store.policyMachine.get());
  const allowed = CoreSpec.liveDialAllowedByPolicy(
    policy.posture,
    policy.killSwitch,
    policy.allowlist,
    normalized,
    options.humanConfirmed,
    "Carrier",
  );
  if (!allowed) {
    return { ok: false, message: `SIP dial to ${normalized} denied by Bluebox policy (${policy.posture}).` };
  }

  const sipPort = options.sipPort ?? 5060;
  const localIp = detectLocalIpv4();
  const sipSock = dgram.createSocket("udp4");
  const rtpSock = dgram.createSocket("udp4");
  const sipCallId = `bluebox-${crypto.randomBytes(6).toString("hex")}@${localIp}`;
  const fromTag = crypto.randomBytes(5).toString("hex");
  const targetUri = `sip:${normalized}@${options.sipHost}`;
  const fromUri = `sip:${options.fromNumber.replace(/[^+0-9a-zA-Z_-]/g, "") || options.sipUser}@${options.sipHost}`;
  const voiceId = options.voiceId || DEFAULT_VOICE_ID;
  const objective = options.objective ?? "Hold a natural, helpful phone conversation via Bluebox.";
  const ssrc = crypto.randomBytes(4).readUInt32BE(0);
  let rtpSeq = crypto.randomInt(0, 65535);
  let rtpTs = crypto.randomInt(0, 0x7fffffff);
  let remoteMedia: { readonly host: string; readonly port: number } | undefined;
  let turnCount = 0;
  const history: ChatTurnMessage[] = [];
  const log = (msg: string) => options.onEvent?.(msg);

  try {
    const [localSipPort, localRtpPort] = await Promise.all([bindUdpSocket(sipSock), bindUdpSocket(rtpSock)]);
    const sdpOffer = buildSdpOffer(localIp, localRtpPort);
    const sendSip = (raw: string) => {
      sipSock.send(Buffer.from(raw, "utf8"), sipPort, options.sipHost);
    };

    let resolveDone!: () => void;
    const donePromise = new Promise<void>((r) => {
      resolveDone = r;
    });

    const dialog: SipDialogContext = {
      sipHost: options.sipHost,
      sipUser: options.sipUser,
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
      onDone: resolveDone,
      onAnswered: (media) => {
        remoteMedia = media;
      },
      cseq: 1,
      answered: false,
      ended: false,
      authTried: false,
    };

    const sendBye = () => {
      if (dialog.ended) return;
      dialog.ended = true;
      dialog.cseq += 1;
      sendSip(
        buildSipRequest({
          method: dialog.answered ? "BYE" : "CANCEL",
          uri: targetUri,
          localIp,
          localSipPort,
          branch: `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`,
          fromUri,
          fromTag,
          toUri: targetUri,
          ...(dialog.toTag ? { toTag: dialog.toTag } : {}),
          callId: sipCallId,
          cseq: dialog.cseq,
        }),
      );
    };

    const onSignal = () => {
      sendBye();
      resolveDone();
    };
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);

    let speaking = false;
    let busy = false;
    let voiced = false;
    let silentMs = 0;
    let chunks: Int16Array[] = [];

    const streamUlawOut = async (ulaw: Uint8Array) => {
      if (!remoteMedia || dialog.ended) return;
      speaking = true;
      try {
        for (let off = 0; off < ulaw.length && !dialog.ended; off += 160) {
          const frame = ulaw.subarray(off, Math.min(off + 160, ulaw.length));
          const pkt = encodeRtpPacket(frame, rtpSeq, rtpTs, ssrc, 0, off === 0);
          rtpSeq = (rtpSeq + 1) & 0xffff;
          rtpTs = (rtpTs + frame.length) >>> 0;
          rtpSock.send(pkt, remoteMedia.port, remoteMedia.host);
          await Effect.runPromise(Effect.sleep(Duration.millis(20)));
        }
      } finally {
        speaking = false;
      }
    };

    const handleUtterance = async (pcm8k: Int16Array) => {
      if (busy || dialog.ended || pcm8k.length < 1600) return;
      busy = true;
      try {
        const wav = encodeWavPcm16(resamplePcm16(pcm8k, 8000, 16000), 16000);
        const stt = await Effect.runPromise(options.voiceClient.transcribe({ audio: wav, sampleRate: 16000, language: "en" }));
        const heard = stt.text.trim();
        if (heard.replace(/[^a-zA-Z0-9]/g, "").length < 2) return;
        turnCount += 1;
        log(`[CALLER] ${heard}`);
        await Effect.runPromise(options.store.recordCallTurn({ callId: sipCallId, speaker: "TurnCaller", text: heard })).catch(() => undefined);

        const { spoken, endCall } = await resolveCarrierReply({
          store: options.store,
          ...(options.relayHub ? { relayHub: options.relayHub } : {}),
          callId: sipCallId,
          heard,
          objective,
          history,
          ...(options.llmUrl ? { llmUrl: options.llmUrl } : {}),
          ...(options.llmModel ? { llmModel: options.llmModel } : {}),
        });
        if (!spoken || dialog.ended) return;
        turnCount += 1;
        log(`[AI] ${spoken}`);
        await Effect.runPromise(options.store.recordCallTurn({ callId: sipCallId, speaker: "TurnAgent", text: spoken })).catch(() => undefined);

        const tts = await Effect.runPromise(
          options.voiceClient.synthesize({
            text: spoken,
            voiceId,
            modelId: "paradee-8m",
            sampleRate: 24000,
            container: "wav",
            encoding: "pcm_s16le",
          }),
        );
        const decoded = decodeWavToPcm16(tts.audio);
        await streamUlawOut(encodePcm16ToUlaw(resamplePcm16(decoded.pcm, decoded.sampleRate, 8000)));
        if (endCall) {
          sendBye();
          resolveDone();
        }
      } finally {
        busy = false;
      }
    };

    rtpSock.on("message", (buf) => {
      if (dialog.ended || speaking) return;
      const pkt = decodeRtpPacket(buf);
      if (!pkt || pkt.payloadType !== 0) return;
      const pcm = decodeUlawToPcm16(pkt.payload);
      const rms = pcmRms(pcm);
      const ms = (pcm.length / 8000) * 1000;
      if (rms >= 0.015) {
        voiced = true;
        silentMs = 0;
        chunks.push(pcm);
      } else if (voiced) {
        chunks.push(pcm);
        silentMs += ms;
        if (silentMs >= 550) {
          const captured = joinInt16(chunks);
          chunks = [];
          voiced = false;
          silentMs = 0;
          void handleUtterance(captured);
        }
      }
    });

    sipSock.on("message", (buf) => handleSipDatagram(dialog, buf.toString("utf8")));

    log(`[bluebox] Dialing SIP ${normalized} via ${options.sipHost}:${String(sipPort)}...`);
    sendSip(
      buildSipRequest({
        method: "INVITE",
        uri: targetUri,
        localIp,
        localSipPort,
        branch: `z9hG4bK-${crypto.randomBytes(6).toString("hex")}`,
        fromUri,
        fromTag,
        toUri: targetUri,
        callId: sipCallId,
        cseq: dialog.cseq,
        body: sdpOffer,
      }),
    );

    try {
      await donePromise;
    } finally {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
    }

    return { ok: true, callId: sipCallId, turns: turnCount };
  } finally {
    sipSock.close();
    rtpSock.close();
  }
}
