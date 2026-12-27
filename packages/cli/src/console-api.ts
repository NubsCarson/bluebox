import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  BLUEBOX_VERSION,
  CARTESIA_API_KEY_SECRET_ID,
  Call,
  CoreSpec,
  DEFAULT_VOICE_ID,
  Pairing,
  Policy,
  REHEARSAL_DEFAULT_DESTINATION,
  Voice,
  formatPhoneDisplay,
  isLocalRequest,
  isLoopbackUrl,
  isSameOriginRequest,
  normalizePhoneNumber,
  scrubSecrets,
  sha256Hex,
  slugify,
  type OwnLinkView,
} from "@bluebox/core";
import {
  jsonResponse,
  randomOpaqueToken,
  randomUserCode,
  tryParseJsonRecord,
  type HttpResponseSpec,
  type RawHttpRequest,
} from "@bluebox/mcp";
import type { BlueboxStoreHandle, ChatRelayHub } from "@bluebox/phone";
import {
  inspectVoiceEnvironment,
  type VoiceClient,
  type VoiceDaemonHealth,
  type VoiceEnvironmentReport,
} from "@bluebox/voice";
import { Effect } from "effect";
import { inspectSetupStatus, openMacSystemSettingsPane } from "./commands/setup.ts";

export interface LiveConsoleEngineStatus {
  readonly id: "paradee" | "kokoro" | "phonon2" | "fluidaudio" | "cartesia";
  readonly label: string;
  readonly role: "tts" | "stt" | "tts+stt";
  readonly local: boolean;
  readonly ready: boolean;
  readonly detail: string;
}

export interface LiveConsoleSnapshot {
  readonly mode: "live";
  readonly version: string;
  readonly dataDir: string;
  readonly baseUrl: string;
  readonly link: OwnLinkView | null;
  readonly voice: Voice.VoiceState;
  readonly policy: Policy.PolicyState;
  readonly call: Call.CallState;
  readonly pairing: Pairing.PairingState;
  readonly metadata: {
    readonly engines: readonly LiveConsoleEngineStatus[];
    readonly transcripts: Readonly<
      Record<
        string,
        readonly {
          readonly turnId: string;
          readonly callId: string;
          readonly speaker: Call.TurnSpeaker;
          readonly text: string;
          readonly timestamp: string;
        }[]
      >
    >;
    readonly awaitingReplyCallIds: readonly string[];
    readonly auditEvents: readonly {
      readonly id: string;
      readonly category: "policy" | "call" | "voice" | "pairing";
      readonly summary: string;
      readonly actor: string;
      readonly timestamp: string;
    }[];
    readonly integrations: {
      readonly elizaPlugin: "ready" | "detected" | "available";
      readonly mcpTransport: "stdio+http" | "stdio";
      readonly agentSkill: "connected" | "available";
    };
    readonly lastNotice: string;
    readonly counter: number;
  };
}

interface ConsoleSessionState {
  counter: number;
  lastNotice: string;
  readonly awaitingReply: Set<string>;
  readonly auditEvents: {
    readonly id: string;
    readonly category: "policy" | "call" | "voice" | "pairing";
    readonly summary: string;
    readonly actor: string;
    readonly timestamp: string;
  }[];
  envCache?: { readonly report: VoiceEnvironmentReport; readonly expiresAt: number };
}

type ActionOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly status: 400 | 409; readonly error: string; readonly message: string };

const MAX_CONSOLE_BODY_BYTES = 64 * 1024;
const MAX_ID_LEN = 128;
const MAX_NAME_LEN = 80;
const MAX_LANGUAGE_LEN = 24;
const MAX_TURN_TEXT_LEN = 2000;
const MAX_SNAPSHOT_TRANSCRIPT_CALLS = 25;
const ENV_CACHE_TTL_MS = 5_000;
const CONSOLE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

const VALID_POSTURES: ReadonlySet<Policy.SafetyPosture> = new Set([
  "LocalSafe",
  "Supervised",
  "LiveAutonomous",
]);
const VALID_CALL_MODES: ReadonlySet<Call.CallMode> = new Set([
  "Rehearsal",
  "MacContinuity",
  "Carrier",
]);
const VALID_DAEMON_STATUSES: ReadonlySet<Voice.DaemonStatus> = new Set([
  "DaemonCold",
  "DaemonWarming",
  "DaemonReady",
  "DaemonDegraded",
]);
const VALID_VOICE_ENGINES: ReadonlySet<Voice.VoiceEngineKind> = new Set([
  "EngineParadee",
  "EngineKokoro",
  "EngineQwenClone",
  "EngineFluidAudio",
  "EngineCartesiaCloud",
]);
const VALID_VOICE_ACCESS: ReadonlySet<Voice.VoiceAccess> = new Set([
  "VoicePublic",
  "VoicePrivate",
]);

function isPosture(value: string): value is Policy.SafetyPosture {
  return VALID_POSTURES.has(value as Policy.SafetyPosture);
}

function isCallMode(value: string): value is Call.CallMode {
  return VALID_CALL_MODES.has(value as Call.CallMode);
}

function isDaemonStatus(value: string): value is Voice.DaemonStatus {
  return VALID_DAEMON_STATUSES.has(value as Voice.DaemonStatus);
}

function isVoiceEngine(value: string): value is Voice.VoiceEngineKind {
  return VALID_VOICE_ENGINES.has(value as Voice.VoiceEngineKind);
}

function isVoiceAccess(value: string): value is Voice.VoiceAccess {
  return VALID_VOICE_ACCESS.has(value as Voice.VoiceAccess);
}

function consoleJson(status: number, body: unknown): HttpResponseSpec {
  return jsonResponse(status, body, CONSOLE_SECURITY_HEADERS);
}

// spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"
function refuseConsoleRequest(request: RawHttpRequest, mutating: boolean): HttpResponseSpec | undefined {
  if (!isLocalRequest(request.headers)) {
    return consoleJson(403, {
      ok: false,
      error: "forbidden_host",
      message: "The Control Panel only answers on the computer Bluebox runs on.",
    });
  }

  const fetchSite = request.headers["sec-fetch-site"]?.trim().toLowerCase();
  if ((fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") || !isSameOriginRequest(request.headers)) {
    return consoleJson(403, {
      ok: false,
      error: "forbidden_origin",
      message: "Another website cannot use the Control Panel.",
    });
  }

  if (mutating && request.headers["x-bluebox-console"] !== "1") {
    return consoleJson(403, {
      ok: false,
      error: "forbidden",
      message: "Missing required X-Bluebox-Console: 1 header",
    });
  }

  if (mutating && Buffer.byteLength(request.rawBody, "utf8") > MAX_CONSOLE_BODY_BYTES) {
    return consoleJson(413, {
      ok: false,
      error: "payload_too_large",
      message: `Console request body exceeds ${String(MAX_CONSOLE_BODY_BYTES)} byte limit.`,
    });
  }

  return undefined;
}

const OPEN_TO_AGENTS: ReadonlySet<string> = new Set([
  "/health",
  "/SKILL.md",
  "/mcp",
  "/oauth/register",
  "/oauth/token",
  "/oauth/revoke",
  "/api/telephony/twiml",
  "/api/telephony/texml",
]);
const LOOPBACK_ADDRESS = /^(?:::ffff:)?127\.|^::1$/;
const RUNS_IN_CONTAINER = ["/.dockerenv", "/run/.containerenv"].some((marker) => fs.existsSync(marker));

export function isFromThisComputer(req: IncomingMessage): boolean {
  return (
    isLocalRequest(req.headers) &&
    (req.headers.origin === undefined || isLoopbackUrl(req.headers.origin)) &&
    (RUNS_IN_CONTAINER || LOOPBACK_ADDRESS.test(req.socket.remoteAddress ?? ""))
  );
}

function strangerPage(address: string): string {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Bluebox: approve this agent on your computer</title>
<style>:root{color-scheme:light dark}body{font-family:system-ui,sans-serif;max-width:520px;margin:48px auto;padding:0 20px;line-height:1.5}</style>
<h1>Approve this agent on your computer</h1>
<p>Bluebox asks for your yes only on the computer it runs on. On that computer, <a href="${address}">open this page</a>.</p>
</html>`;
}

export function refuseStranger(req: IncomingMessage, res: ServerResponse): boolean {
  const address = new URL(req.url ?? "/", `http://127.0.0.1:${String(req.socket.localPort ?? "")}`);
  if (
    OPEN_TO_AGENTS.has(address.pathname) ||
    address.pathname.startsWith("/.well-known/") ||
    isFromThisComputer(req)
  ) {
    return false;
  }
  const isApproval = address.pathname === "/oauth/authorize" && req.method === "GET";
  res.writeHead(403, {
    "content-type": isApproval ? "text/html; charset=utf-8" : "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    "x-frame-options": "DENY",
    connection: "close",
    ...CONSOLE_SECURITY_HEADERS,
  });
  res.end(
    isApproval
      ? strangerPage(address.toString().replaceAll("&", "&amp;"))
      : JSON.stringify({
          ok: false,
          error: "only_this_computer",
          message: "Only the computer Bluebox runs on can use this.",
        }),
  );
  return true;
}

function readString(obj: Readonly<Record<string, unknown>> | undefined, key: string): string {
  const value = obj?.[key];
  return typeof value === "string" ? value : "";
}

function readBool(obj: Readonly<Record<string, unknown>> | undefined, key: string): boolean {
  return obj?.[key] === true;
}

function readBoundedString(
  obj: Readonly<Record<string, unknown>> | undefined,
  key: string,
  maxLen: number,
): { readonly ok: true; readonly value: string } | { readonly ok: false; readonly message: string } {
  const raw = readString(obj, key).trim();
  if (raw.length > maxLen) {
    return { ok: false, message: `Field "${key}" exceeds maximum length (${String(maxLen)} chars).` };
  }
  return { ok: true, value: raw };
}

function appendAudit(
  session: ConsoleSessionState,
  category: "policy" | "call" | "voice" | "pairing",
  summary: string,
  actor: string,
  notice: string,
): void {
  session.counter += 1;
  session.lastNotice = notice;
  session.auditEvents.unshift({
    id: `evt-${String(session.counter)}`,
    category,
    summary,
    actor,
    timestamp: new Date().toISOString(),
  });
  if (session.auditEvents.length > 50) {
    session.auditEvents.length = 50;
  }
}

function mapVoiceHealthToDaemonStatus(status: VoiceDaemonHealth["status"]): Voice.DaemonStatus {
  if (status === "ready") return "DaemonReady";
  if (status === "warming") return "DaemonWarming";
  if (status === "degraded") return "DaemonDegraded";
  return "DaemonCold";
}

function getCachedVoiceEnv(session: ConsoleSessionState, dataDir: string): VoiceEnvironmentReport {
  const now = Date.now();
  if (session.envCache && session.envCache.expiresAt > now) {
    return session.envCache.report;
  }
  const report = inspectVoiceEnvironment(dataDir);
  session.envCache = { report, expiresAt: now + ENV_CACHE_TTL_MS };
  return report;
}

async function syncCallRowToStore(
  store: BlueboxStoreHandle,
  callId: string,
  overrides?: { readonly outcome?: string; readonly recordingPath?: string },
): Promise<void> {
  const callState = await Effect.runPromise(store.callMachine.get());
  const session = Call.findCall(callState.calls, callId);
  if (session.callId === "") {
    return;
  }
  const existing = await Effect.runPromise(store.getCallRecord(callId).pipe(Effect.catch(() => Effect.succeed(undefined))));
  const now = Date.now();
  await Effect.runPromise(
    store
      .upsertCallRecord({
        callId: session.callId,
        idempotencyKey: session.idempotencyKey,
        destination: session.destination,
        voiceId: session.voiceId,
        mode: session.mode,
        status: session.status,
        objective: existing?.objective ?? `${session.mode} call`,
        systemPrompt: existing?.systemPrompt ?? "",
        transport:
          existing?.transport ??
          (session.mode === "MacContinuity"
            ? "mac-continuity"
            : session.mode === "Carrier"
              ? "carrier"
              : "rehearsal"),
        remoteCallId: existing?.remoteCallId ?? "",
        recordRequested: session.recordRequested,
        recordingConsent: session.recordingConsent,
        recordingSaved: session.recordingSaved,
        recordingPath: overrides?.recordingPath ?? existing?.recordingPath ?? "",
        audioRouteLeased: session.audioRouteLeased,
        needsHangup: session.needsHangup,
        turnCount: session.turnCount,
        outcome: overrides?.outcome ?? existing?.outcome ?? "",
        metadataJson: existing?.metadataJson ?? "{}",
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        endedAt: Call.isTerminalCall(session.status) ? (existing?.endedAt ?? now) : existing?.endedAt,
      })
      .pipe(Effect.catch(() => Effect.void)),
  );
}

async function buildLiveSnapshot(
  store: BlueboxStoreHandle,
  voiceClient: VoiceClient,
  relayHub: ChatRelayHub,
  baseUrl: string,
  session: ConsoleSessionState,
  link: OwnLinkView | null,
): Promise<LiveConsoleSnapshot> {
  const [snap, pendingTurns, voiceHealth] = await Promise.all([
    Effect.runPromise(store.getSnapshot(100)),
    Effect.runPromise(relayHub.listPendingTurns()),
    Effect.runPromise(voiceClient.health().pipe(Effect.catch(() => Effect.succeed(undefined)))),
  ]);

  let voiceState = snap.voice;
  if (voiceHealth !== undefined) {
    const mapped = mapVoiceHealthToDaemonStatus(voiceHealth.status);
    if (mapped !== voiceState.daemonStatus && Voice.canSetDaemonStatus(voiceState, mapped)) {
      voiceState = await Effect.runPromise(
        store.voiceMachine
          .send({ type: "setDaemonStatus", nextStatus: mapped })
          .pipe(Effect.catch(() => Effect.succeed(voiceState))),
      );
    }
  }

  const envReport = getCachedVoiceEnv(session, store.dataDir);
  const ttsList = voiceHealth?.engines.tts ?? [];
  const sttList = voiceHealth?.engines.stt ?? [];
  const paradeeInfo = ttsList.find((e) => e.id.includes("paradee"));
  const kokoroInfo = ttsList.find((e) => e.id.includes("kokoro"));
  const phononInfo = sttList.find((e) => e.id.includes("phonon"));
  const fluidInfo = sttList.find((e) => e.id.includes("fluid")) ?? ttsList.find((e) => e.id.includes("fluid"));
  const cloudReady = snap.policy.configuredSecretIds.includes(CARTESIA_API_KEY_SECRET_ID);

  const engines: readonly LiveConsoleEngineStatus[] = [
    {
      id: "paradee",
      label: "Paradee-8M",
      role: "tts",
      local: true,
      ready: Boolean(paradeeInfo?.ready || voiceState.daemonStatus === "DaemonReady"),
      detail: paradeeInfo?.detail ?? (voiceHealth?.ok ? "Warm · local loopback" : "Standby · start --spawn-voice"),
    },
    {
      id: "kokoro",
      label: "Kokoro-82M",
      role: "tts",
      local: true,
      ready: Boolean(kokoroInfo?.ready),
      detail: kokoroInfo?.detail ?? (envReport.kokoroCached ? "Models cached locally" : "Optional local ONNX TTS"),
    },
    {
      id: "phonon2",
      label: "Phonon-2 MLX",
      role: "stt",
      local: true,
      ready: Boolean(phononInfo?.ready),
      detail: phononInfo?.detail ?? (envReport.phonon2Cached ? "MLX weights cached locally" : "Optional Apple Silicon STT"),
    },
    {
      id: "fluidaudio",
      label: "FluidAudio",
      role: "tts+stt",
      local: true,
      ready: Boolean(fluidInfo?.ready || envReport.fluidAudioBin),
      detail: envReport.fluidAudioBin ? "CoreML CLI detected" : "Optional Apple Silicon CoreML",
    },
    {
      id: "cartesia",
      label: "Cartesia Cloud",
      role: "tts+stt",
      local: false,
      ready: cloudReady,
      detail: cloudReady ? "API key sealed in encrypted store" : "Optional cloud fallback",
    },
  ];

  const activeCallIds = new Set(
    snap.call.calls.filter((c) => !Call.isTerminalCall(c.status)).map((c) => c.callId),
  );
  for (const callId of session.awaitingReply) {
    if (!activeCallIds.has(callId)) {
      session.awaitingReply.delete(callId);
    }
  }

  const callsNeedingTranscripts = snap.call.calls
    .filter((c) => c.turnCount > 0 || !Call.isTerminalCall(c.status))
    .slice(-MAX_SNAPSHOT_TRANSCRIPT_CALLS);
  const turnLists = await Promise.all(
    callsNeedingTranscripts.map(async (call) => ({
      callId: call.callId,
      rows: await Effect.runPromise(store.listCallTurns(call.callId)),
    })),
  );

  const transcripts: Record<
    string,
    readonly {
      readonly turnId: string;
      readonly callId: string;
      readonly speaker: Call.TurnSpeaker;
      readonly text: string;
      readonly timestamp: string;
    }[]
  > = {};
  for (const { callId, rows } of turnLists) {
    if (rows.length > 0) {
      transcripts[callId] = rows.map((row) => ({
        turnId: `turn-${String(row.turnId)}`,
        callId: row.callId,
        speaker: row.speaker,
        text: row.text,
        timestamp: new Date(row.createdAt).toISOString(),
      }));
    }
  }

  const awaitingSet = new Set<string>(session.awaitingReply);
  for (const pending of pendingTurns) {
    awaitingSet.add(pending.callId);
  }

  const policyAuditEvents = snap.policy.auditLog
    .slice(-20)
    .reverse()
    .map((entry) => ({
      id: `policy-audit-${String(entry.seq)}`,
      category: "policy" as const,
      summary: `${entry.actionKind} ${formatPhoneDisplay(entry.destination)}: ${entry.permitted ? "permitted" : "blocked"}`,
      actor: "Policy Engine",
      timestamp: `T+${String(entry.timestamp)}`,
    }));

  const auditEvents = [...session.auditEvents, ...policyAuditEvents].slice(0, 40);

  return {
    mode: "live",
    version: BLUEBOX_VERSION,
    dataDir: store.dataDir,
    baseUrl,
    link,
    voice: voiceState,
    policy: { ...snap.policy, keyring: Policy.emptyKeyring },
    call: snap.call,
    pairing: { ...snap.pairing, vault: Pairing.emptyTokenVault },
    metadata: {
      engines,
      transcripts,
      awaitingReplyCallIds: Array.from(awaitingSet),
      auditEvents,
      integrations: {
        elizaPlugin: "ready",
        mcpTransport: "stdio+http",
        agentSkill: "available",
      },
      lastNotice: session.lastNotice,
      counter: Math.max(session.counter, snap.policy.auditLog.length),
    },
  };
}

async function handlePolicyAction(
  store: BlueboxStoreHandle,
  relayHub: ChatRelayHub,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<ActionOutcome | undefined> {
  switch (action) {
    case "setPosture": {
      const nextPosture = readString(payload, "nextPosture").trim();
      if (!isPosture(nextPosture)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_posture",
          message: "Use LocalSafe, Supervised, or LiveAutonomous.",
        };
      }
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (cur.posture === nextPosture) {
        return { ok: true };
      }
      if (!Policy.enabled(cur, { type: "setPosture", nextPosture })) {
        return {
          ok: false,
          status: 409,
          error: "action_rejected",
          message: `Cannot switch posture to ${nextPosture}.`,
        };
      }
      await Effect.runPromise(store.policyMachine.send({ type: "setPosture", nextPosture }));
      appendAudit(session, "policy", `Safety posture switched to ${nextPosture}`, "Human Operator", `Posture set to ${nextPosture}`);
      return { ok: true };
    }
    case "engageKillSwitch": {
      const curPolicy = await Effect.runPromise(store.policyMachine.get());
      if (Policy.enabled(curPolicy, { type: "engageKillSwitch" })) {
        await Effect.runPromise(store.policyMachine.send({ type: "engageKillSwitch" }));
      }
      const curCalls = await Effect.runPromise(store.callMachine.get());
      let killed = 0;
      for (const c of curCalls.calls) {
        const latest = await Effect.runPromise(store.callMachine.get());
        if (Call.enabled(latest, { type: "killCall", callId: c.callId, hangupConfirmed: true })) {
          await Effect.runPromise(store.callMachine.send({ type: "killCall", callId: c.callId, hangupConfirmed: true }));
          await Effect.runPromise(store.releaseAudioRouteLease(c.callId, true).pipe(Effect.catch(() => Effect.void)));
          if (!CoreSpec.recordingAllowed(c.recordRequested, c.recordingConsent)) {
            await Effect.runPromise(store.deleteRecordingFile(c.callId).pipe(Effect.catch(() => Effect.void)));
          }
          await Effect.runPromise(relayHub.cancelCallTurns(c.callId));
          await syncCallRowToStore(store, c.callId, { outcome: "killed" });
          session.awaitingReply.delete(c.callId);
          killed += 1;
        }
      }
      const msg = killed > 0 ? `Kill switch engaged; terminated ${String(killed)} call(s)` : "Kill switch engaged; live dialing blocked";
      appendAudit(session, "policy", msg, "Human Operator", msg);
      return { ok: true };
    }
    case "clearKillSwitch": {
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (!cur.killSwitch) {
        return { ok: true };
      }
      if (!Policy.enabled(cur, { type: "clearKillSwitch" })) {
        return { ok: false, status: 409, error: "action_rejected", message: "Kill switch cannot be cleared right now." };
      }
      await Effect.runPromise(store.policyMachine.send({ type: "clearKillSwitch" }));
      appendAudit(session, "policy", "Kill switch cleared by human operator", "Human Operator", "Kill switch cleared");
      return { ok: true };
    }
    case "setRequireDisclosure": {
      if (typeof payload?.required !== "boolean") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected boolean field \"required\"." };
      }
      const required = payload.required;
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (cur.requireDisclosure === required) {
        return { ok: true };
      }
      if (!Policy.enabled(cur, { type: "setRequireDisclosure", required })) {
        return { ok: false, status: 409, error: "action_rejected", message: "Disclosure policy cannot be updated right now." };
      }
      await Effect.runPromise(store.policyMachine.send({ type: "setRequireDisclosure", required }));
      appendAudit(
        session,
        "policy",
        `AI caller disclosure ${required ? "enabled" : "disabled"}`,
        "Human Operator",
        `AI disclosure ${required ? "required" : "optional"}`,
      );
      return { ok: true };
    }
    case "addAllowlistNumber": {
      const destCheck = readBoundedString(payload, "destination", 64);
      if (!destCheck.ok) {
        return { ok: false, status: 400, error: "invalid_payload", message: destCheck.message };
      }
      const normalized = normalizePhoneNumber(destCheck.value);
      if (!normalized) {
        appendAudit(session, "policy", "Rejected invalid phone number format", "Policy Guard", "Enter a valid E.164 or 10-digit US phone number");
        return { ok: false, status: 400, error: "invalid_phone", message: "Enter a valid E.164 or 10-digit US phone number." };
      }
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (cur.allowlist.includes(normalized)) {
        return { ok: true };
      }
      if (!Policy.enabled(cur, { type: "addAllowlistNumber", destination: normalized })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot add ${normalized} to allowlist.` };
      }
      await Effect.runPromise(store.policyMachine.send({ type: "addAllowlistNumber", destination: normalized }));
      appendAudit(session, "policy", `Allowlisted ${formatPhoneDisplay(normalized)}`, "Human Operator", `Added ${formatPhoneDisplay(normalized)} to allowlist`);
      return { ok: true };
    }
    case "removeAllowlistNumber": {
      const destCheck = readBoundedString(payload, "destination", 64);
      if (!destCheck.ok || destCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty destination." };
      }
      const destination = normalizePhoneNumber(destCheck.value) ?? destCheck.value;
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (!Policy.enabled(cur, { type: "removeAllowlistNumber", destination })) {
        return { ok: false, status: 409, error: "action_rejected", message: `${destination} is not on the allowlist.` };
      }
      await Effect.runPromise(store.policyMachine.send({ type: "removeAllowlistNumber", destination }));
      appendAudit(session, "policy", `Removed ${formatPhoneDisplay(destination)} from allowlist`, "Human Operator", `Removed ${formatPhoneDisplay(destination)}`);
      return { ok: true };
    }
    default:
      return undefined;
  }
}

async function handleCallAction(
  store: BlueboxStoreHandle,
  relayHub: ChatRelayHub,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<ActionOutcome | undefined> {
  switch (action) {
    case "prepareCall": {
      const rawMode = readString(payload, "mode").trim() || "Rehearsal";
      if (!isCallMode(rawMode)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_mode",
          message: "Use Rehearsal, MacContinuity, or Carrier.",
        };
      }
      const destCheck = readBoundedString(payload, "destination", 64);
      if (!destCheck.ok) {
        return { ok: false, status: 400, error: "invalid_payload", message: destCheck.message };
      }
      const normalized =
        destCheck.value === "" && rawMode === "Rehearsal"
          ? REHEARSAL_DEFAULT_DESTINATION
          : normalizePhoneNumber(destCheck.value);
      if (!normalized) {
        appendAudit(session, "call", "Rejected invalid destination for call preparation", "Call Guard", "Enter a valid E.164 phone number");
        return { ok: false, status: 400, error: "invalid_destination", message: "Enter a valid E.164 phone number." };
      }
      const voiceState = await Effect.runPromise(store.voiceMachine.get());
      const reqVoice = readString(payload, "voiceId").trim();
      const voiceId = voiceState.voices.find((v) => v.voiceId === reqVoice && v.active)?.voiceId ?? DEFAULT_VOICE_ID;
      const recordRequested = readBool(payload, "recordRequested");
      session.counter += 1;
      const callId = `call-${String(Date.now())}-${String(session.counter)}`;
      const idempotencyKey = sha256Hex(`${callId}:${normalized}:${rawMode}:${voiceId}`).slice(0, 24);
      const cur = await Effect.runPromise(store.callMachine.get());
      const ev: Call.Event = { type: "prepareCall", callId, idempotencyKey, destination: normalized, voiceId, mode: rawMode, recordRequested };
      if (!Call.enabled(cur, ev)) {
        return { ok: false, status: 409, error: "action_rejected", message: "Unable to prepare call in current state." };
      }
      await Effect.runPromise(store.callMachine.send(ev));
      await syncCallRowToStore(store, callId);
      appendAudit(session, "call", `Prepared ${rawMode} call ${callId} to ${formatPhoneDisplay(normalized)}`, "Human Operator", `Prepared ${rawMode} session ${callId}`);
      return { ok: true };
    }
    case "approveAndDial": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      let callState = await Effect.runPromise(store.callMachine.get());
      const found = Call.findCall(callState.calls, callId);
      if (found.callId === "") {
        return { ok: false, status: 409, error: "not_found", message: `Unknown callId "${callId}".` };
      }
      const policyState = await Effect.runPromise(store.policyMachine.get());
      if (found.mode !== "Rehearsal") {
        if (Policy.enabled(policyState, { type: "evaluateDial", destination: found.destination, humanConfirmed: true })) {
          await Effect.runPromise(store.policyMachine.send({ type: "evaluateDial", destination: found.destination, humanConfirmed: true }));
        }
        const allowed = CoreSpec.liveDialAllowedByPolicy(
          policyState.posture,
          policyState.killSwitch,
          policyState.allowlist,
          found.destination,
          true,
          found.mode,
        );
        if (!allowed) {
          const msg = `Live dial blocked for ${formatPhoneDisplay(found.destination)} under ${policyState.posture}`;
          appendAudit(session, "policy", `Blocked live dial for ${callId} under ${policyState.posture}`, "Policy Guard", msg);
          return { ok: false, status: 409, error: "policy_denied", message: msg };
        }
      }
      if (found.status === "CallPrepared") {
        if (!Call.canArmCall(callState, callId)) {
          const msg = `CoreAudio route lease busy (${callState.audioLeaseOwner})`;
          appendAudit(session, "call", msg, "Audio Lease Guard", `Lease held by ${callState.audioLeaseOwner}`);
          return { ok: false, status: 409, error: "audio_lease_busy", message: msg };
        }
        callState = await Effect.runPromise(store.callMachine.send({ type: "armCall", callId }));
      }
      if (Call.canMarkArmed(callState, callId)) {
        callState = await Effect.runPromise(store.callMachine.send({ type: "markArmed", callId }));
      }
      if (!Call.canStartLive(callState, callId)) {
        return { ok: false, status: 409, error: "action_rejected", message: `Call ${callId} cannot transition to live.` };
      }
      callState = await Effect.runPromise(store.callMachine.send({ type: "startLive", callId }));
      const latestPolicy = await Effect.runPromise(store.policyMachine.get());
      const intro = latestPolicy.requireDisclosure
        ? "AI disclosure announced: This call is assisted by a local Bluebox voice agent."
        : `${found.mode} audio session live.`;
      if (Call.canAppendTurn(callState, callId, "TurnSystem")) {
        await Effect.runPromise(store.callMachine.send({ type: "appendTurn", callId, speaker: "TurnSystem" }));
      }
      await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnSystem", text: intro }));
      await syncCallRowToStore(store, callId);
      session.awaitingReply.add(callId);
      appendAudit(session, "call", `Call ${callId} (${found.mode}) is now live`, "Human Operator", `${callId} live (${found.mode})`);
      return { ok: true };
    }
    case "simulateCallerTurn": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      const textCheck = readBoundedString(payload, "text", MAX_TURN_TEXT_LEN);
      if (!idCheck.ok || idCheck.value === "" || !textCheck.ok || textCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId and text (<= 2000 chars)." };
      }
      const callId = idCheck.value;
      const text = scrubSecrets(textCheck.value).text;
      const cur = await Effect.runPromise(store.callMachine.get());
      if (!Call.enabled(cur, { type: "appendTurn", callId, speaker: "TurnCaller" })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Call ${callId} is not accepting caller turns.` };
      }
      await Effect.runPromise(store.callMachine.send({ type: "appendTurn", callId, speaker: "TurnCaller" }));
      await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnCaller", text }));
      await syncCallRowToStore(store, callId);
      session.awaitingReply.add(callId);
      appendAudit(session, "call", `Caller turn received on ${callId}`, "Caller", `Awaiting agent reply on ${callId}`);
      return { ok: true };
    }
    case "sendRelayReply": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      const textCheck = readBoundedString(payload, "text", MAX_TURN_TEXT_LEN);
      if (!idCheck.ok || idCheck.value === "" || !textCheck.ok || textCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId and text (<= 2000 chars)." };
      }
      const callId = idCheck.value;
      const scrubbed = scrubSecrets(textCheck.value);
      const cur = await Effect.runPromise(store.callMachine.get());
      if (!Call.enabled(cur, { type: "appendTurn", callId, speaker: "TurnAgent" })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Call ${callId} is not accepting agent replies.` };
      }
      await Effect.runPromise(store.callMachine.send({ type: "appendTurn", callId, speaker: "TurnAgent" }));
      await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnAgent", text: scrubbed.text }));
      await Effect.runPromise(
        relayHub.submitAgentReply({ callId, reply: scrubbed.text }).pipe(Effect.catch(() => Effect.void)),
      );
      await syncCallRowToStore(store, callId);
      session.awaitingReply.delete(callId);
      appendAudit(session, "call", `Sent relay reply on ${callId}`, "Agent Relay", `Sent relay reply on ${callId}`);
      return { ok: true };
    }
    case "grantRecordingConsent": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      const cur = await Effect.runPromise(store.callMachine.get());
      if (!Call.enabled(cur, { type: "grantRecordingConsent", callId })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot grant recording consent for ${callId}.` };
      }
      await Effect.runPromise(store.callMachine.send({ type: "grantRecordingConsent", callId }));
      await syncCallRowToStore(store, callId);
      appendAudit(session, "call", `Recording consent granted for ${callId}`, "Human Operator", `Consent granted on ${callId}`);
      return { ok: true };
    }
    case "denyRecordingConsent": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      const cur = await Effect.runPromise(store.callMachine.get());
      if (!Call.enabled(cur, { type: "denyRecordingConsent", callId })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot deny recording consent for ${callId}.` };
      }
      await Effect.runPromise(store.callMachine.send({ type: "denyRecordingConsent", callId }));
      await Effect.runPromise(store.deleteRecordingFile(callId));
      await syncCallRowToStore(store, callId, { recordingPath: "" });
      appendAudit(session, "call", `Recording consent denied for ${callId}`, "Human Operator", `Consent denied on ${callId}`);
      return { ok: true };
    }
    case "persistRecording": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      const cur = await Effect.runPromise(store.callMachine.get());
      if (!Call.enabled(cur, { type: "persistRecording", callId })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Recording cannot be persisted without consent on ${callId}.` };
      }
      await Effect.runPromise(store.callMachine.send({ type: "persistRecording", callId }));
      await syncCallRowToStore(store, callId);
      appendAudit(session, "call", `Persisted consented recording for ${callId}`, "Call Engine", `Recording saved for ${callId}`);
      return { ok: true };
    }
    case "completeCall": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      const cur = await Effect.runPromise(store.callMachine.get());
      const found = Call.findCall(cur.calls, callId);
      if (!Call.enabled(cur, { type: "completeCall", callId, hangupConfirmed: true })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot complete call ${callId}.` };
      }
      await Effect.runPromise(store.callMachine.send({ type: "completeCall", callId, hangupConfirmed: true }));
      await Effect.runPromise(store.releaseAudioRouteLease(callId, true).pipe(Effect.catch(() => Effect.void)));
      if (found.callId !== "" && !CoreSpec.recordingAllowed(found.recordRequested, found.recordingConsent)) {
        await Effect.runPromise(store.deleteRecordingFile(callId).pipe(Effect.catch(() => Effect.void)));
      }
      await Effect.runPromise(relayHub.cancelCallTurns(callId));
      await syncCallRowToStore(store, callId, { outcome: "completed" });
      session.awaitingReply.delete(callId);
      appendAudit(session, "call", `Completed call ${callId} and released audio lease`, "Human Operator", `Completed ${callId}`);
      return { ok: true };
    }
    case "killCall": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      const cur = await Effect.runPromise(store.callMachine.get());
      const found = Call.findCall(cur.calls, callId);
      if (!Call.enabled(cur, { type: "killCall", callId, hangupConfirmed: true })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot kill call ${callId}.` };
      }
      await Effect.runPromise(store.callMachine.send({ type: "killCall", callId, hangupConfirmed: true }));
      await Effect.runPromise(store.releaseAudioRouteLease(callId, true).pipe(Effect.catch(() => Effect.void)));
      if (found.callId !== "" && !CoreSpec.recordingAllowed(found.recordRequested, found.recordingConsent)) {
        await Effect.runPromise(store.deleteRecordingFile(callId).pipe(Effect.catch(() => Effect.void)));
      }
      await Effect.runPromise(relayHub.cancelCallTurns(callId));
      await syncCallRowToStore(store, callId, { outcome: "killed" });
      session.awaitingReply.delete(callId);
      appendAudit(session, "call", `Killed call ${callId} immediately`, "Human Operator", `Hung up and killed ${callId}`);
      return { ok: true };
    }
    default:
      return undefined;
  }
}

async function handleVoiceAndPairingAction(
  store: BlueboxStoreHandle,
  voiceClient: VoiceClient,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<ActionOutcome> {
  switch (action) {
    case "setDaemonStatus": {
      const rawStatus = readString(payload, "nextStatus").trim();
      if (!isDaemonStatus(rawStatus)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_status",
          message: "Use DaemonCold, DaemonWarming, DaemonReady, or DaemonDegraded.",
        };
      }
      const cur = await Effect.runPromise(store.voiceMachine.get());
      if (cur.daemonStatus === rawStatus) {
        return { ok: true };
      }
      if (!Voice.enabled(cur, { type: "setDaemonStatus", nextStatus: rawStatus })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot set daemon status to ${rawStatus}.` };
      }
      await Effect.runPromise(store.voiceMachine.send({ type: "setDaemonStatus", nextStatus: rawStatus }));
      session.envCache = undefined;
      appendAudit(session, "voice", `Voice daemon status set to ${rawStatus}`, "Voice Lab", `Voice daemon ${rawStatus}`);
      return { ok: true };
    }
    case "cloneVoice": {
      const nameCheck = readBoundedString(payload, "name", MAX_NAME_LEN);
      const langCheck = readBoundedString(payload, "language", MAX_LANGUAGE_LEN);
      const rawEngine = readString(payload, "engine").trim() || "EngineQwenClone";
      const rawAccess = readString(payload, "access").trim() || "VoicePrivate";
      const speakerConsent = readBool(payload, "speakerConsent");
      if (!nameCheck.ok || nameCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Voice name must be 1-80 characters." };
      }
      if (!langCheck.ok) {
        return { ok: false, status: 400, error: "invalid_payload", message: langCheck.message };
      }
      if (!isVoiceEngine(rawEngine)) {
        return { ok: false, status: 400, error: "invalid_engine", message: `Invalid voice engine "${rawEngine}".` };
      }
      if (!isVoiceAccess(rawAccess)) {
        return { ok: false, status: 400, error: "invalid_access", message: "Use VoicePublic or VoicePrivate." };
      }
      if (!speakerConsent) {
        appendAudit(session, "voice", "Refused voice clone without explicit speaker consent", "Voice Guard", "Speaker consent is required");
        return { ok: false, status: 400, error: "consent_required", message: "Explicit speaker consent is required to clone a voice." };
      }
      const language = langCheck.value || "en-US";
      session.counter += 1;
      const voiceId = `clone_${slugify(nameCheck.value, "voice", 24)}_${String(session.counter)}`;
      const cur = await Effect.runPromise(store.voiceMachine.get());
      const ev: Voice.Event = {
        type: "cloneVoice",
        voiceId,
        name: nameCheck.value,
        engine: rawEngine,
        language,
        access: rawAccess,
        speakerConsent,
      };
      if (!Voice.enabled(cur, ev)) {
        return { ok: false, status: 409, error: "action_rejected", message: "Unable to register cloned voice." };
      }
      await Effect.runPromise(store.voiceMachine.send(ev));
      session.envCache = undefined;
      appendAudit(session, "voice", `Cloned voice ${nameCheck.value} (${voiceId})`, "Voice Lab", `Registered cloned voice ${nameCheck.value}`);
      return { ok: true };
    }
    case "deleteVoice": {
      const idCheck = readBoundedString(payload, "voiceId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty voiceId." };
      }
      const voiceId = idCheck.value;
      const cur = await Effect.runPromise(store.voiceMachine.get());
      if (!Voice.enabled(cur, { type: "deleteVoice", voiceId })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot delete voice ${voiceId}.` };
      }
      await Effect.runPromise(voiceClient.deleteVoice(voiceId).pipe(Effect.catch(() => Effect.void)));
      const afterRemote = await Effect.runPromise(store.voiceMachine.get());
      if (Voice.enabled(afterRemote, { type: "deleteVoice", voiceId })) {
        await Effect.runPromise(store.voiceMachine.send({ type: "deleteVoice", voiceId }));
      }
      session.envCache = undefined;
      appendAudit(session, "voice", `Retired voice ${voiceId}`, "Voice Lab", `Retired voice ${voiceId}`);
      return { ok: true };
    }
    case "startPairing": {
      const nameCheck = readBoundedString(payload, "clientName", MAX_NAME_LEN);
      if (!nameCheck.ok || nameCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Client name must be 1-80 characters." };
      }
      let cur = await Effect.runPromise(store.pairingMachine.get());
      const nowSec = Math.floor(Date.now() / 1000);
      if (Pairing.canAdvanceClock(cur, nowSec)) {
        cur = await Effect.runPromise(store.pairingMachine.send({ type: "advanceClock", nextClock: nowSec }));
      }
      session.counter += 1;
      const sessionId = `pair-${randomOpaqueToken(6).slice(0, 8)}-${String(session.counter)}`;
      const userCode = randomUserCode();
      const ev: Pairing.Event = {
        type: "startPairing",
        sessionId,
        userCode,
        clientName: nameCheck.value,
        expiresAt: cur.clock + 600,
      };
      if (!Pairing.enabled(cur, ev)) {
        return { ok: false, status: 409, error: "action_rejected", message: "Unable to start pairing session." };
      }
      await Effect.runPromise(store.pairingMachine.send(ev));
      appendAudit(session, "pairing", `Pairing ${userCode} started for ${nameCheck.value}`, nameCheck.value, `Awaiting human approval for ${userCode}`);
      return { ok: true };
    }
    case "approvePairing": {
      const idCheck = readBoundedString(payload, "sessionId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty sessionId." };
      }
      const sessionId = idCheck.value;
      const cur = await Effect.runPromise(store.pairingMachine.get());
      if (!Pairing.enabled(cur, { type: "approvePairing", sessionId, humanConfirmed: true })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot approve pairing session ${sessionId}.` };
      }
      await Effect.runPromise(store.pairingMachine.send({ type: "approvePairing", sessionId, humanConfirmed: true }));
      appendAudit(session, "pairing", `Human approved pairing ${sessionId}`, "Human Operator", `Approved pairing ${sessionId}`);
      return { ok: true };
    }
    case "collectPairing": {
      const idCheck = readBoundedString(payload, "sessionId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty sessionId." };
      }
      const sessionId = idCheck.value;
      const cur = await Effect.runPromise(store.pairingMachine.get());
      const tokenId = `tok-${randomOpaqueToken(8).slice(0, 10)}`;
      const rawToken = `bbx_${randomOpaqueToken(32)}`;
      const tokenHash = sha256Hex(rawToken);
      const ev = Pairing.parseEvent({
        type: "collectPairing",
        sessionId,
        tokenId,
        tokenHash,
        secretToken: `sha256:${tokenHash}`,
        tokenExpiresAt: cur.clock + 86400 * 30,
      });
      if (ev === undefined || ev.type !== "collectPairing" || !Pairing.enabled(cur, ev)) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot collect token for pairing session ${sessionId}.` };
      }
      await Effect.runPromise(store.pairingMachine.send(ev));
      appendAudit(session, "pairing", `Collected pairing token ${tokenId}`, "Pairing Vault", `Token ${tokenId} active`);
      return { ok: true };
    }
    case "revokePairing": {
      const idCheck = readBoundedString(payload, "sessionId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty sessionId." };
      }
      const sessionId = idCheck.value;
      const cur = await Effect.runPromise(store.pairingMachine.get());
      if (!Pairing.enabled(cur, { type: "revokePairing", sessionId })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot revoke pairing session ${sessionId}.` };
      }
      await Effect.runPromise(store.pairingMachine.send({ type: "revokePairing", sessionId }));
      appendAudit(session, "pairing", `Revoked pairing ${sessionId}`, "Human Operator", `Revoked pairing ${sessionId}`);
      return { ok: true };
    }
    case "revokeToken": {
      const idCheck = readBoundedString(payload, "tokenId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty tokenId." };
      }
      const tokenId = idCheck.value;
      const cur = await Effect.runPromise(store.pairingMachine.get());
      if (!Pairing.enabled(cur, { type: "revokeToken", tokenId })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot revoke token ${tokenId}.` };
      }
      await Effect.runPromise(store.pairingMachine.send({ type: "revokeToken", tokenId }));
      appendAudit(session, "pairing", `Revoked capability token ${tokenId}`, "Human Operator", `Revoked token ${tokenId}`);
      return { ok: true };
    }
    default:
      return { ok: false, status: 400, error: "unknown_action", message: `Unknown console action "${action}".` };
  }
}

async function handleAction(
  store: BlueboxStoreHandle,
  voiceClient: VoiceClient,
  relayHub: ChatRelayHub,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<ActionOutcome> {
  const policyOutcome = await handlePolicyAction(store, relayHub, session, action, payload);
  if (policyOutcome !== undefined) {
    return policyOutcome;
  }
  const callOutcome = await handleCallAction(store, relayHub, session, action, payload);
  if (callOutcome !== undefined) {
    return callOutcome;
  }
  return handleVoiceAndPairingAction(store, voiceClient, session, action, payload);
}

export function createLiveConsoleApiHandler(options: {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly relayHub: ChatRelayHub;
  readonly getBaseUrl: () => string;
  readonly link?: { readonly view: () => OwnLinkView | null; readonly switchOff: () => Promise<string> };
}): (request: RawHttpRequest) => Promise<HttpResponseSpec | undefined> {
  const session: ConsoleSessionState = {
    counter: 0,
    lastNotice: "",
    awaitingReply: new Set(),
    auditEvents: [],
  };

  return async (request) => {
    if (request.pathname === "/api/console/setup" && request.method === "GET") {
      const guardErr = refuseConsoleRequest(request, false);
      if (guardErr) return guardErr;
      const report = await inspectSetupStatus(options.store.dataDir);
      return consoleJson(200, report);
    }

    if (request.pathname === "/api/console/setup/open" && request.method === "POST") {
      const guardErr = refuseConsoleRequest(request, true);
      if (guardErr) return guardErr;
      const parsed = tryParseJsonRecord(request.rawBody);
      const paneRaw = typeof parsed?.pane === "string" ? parsed.pane.trim().toLowerCase() : "";
      if (
        paneRaw !== "accessibility" &&
        paneRaw !== "contacts" &&
        paneRaw !== "microphone" &&
        paneRaw !== "audio" &&
        paneRaw !== "reveal-helper"
      ) {
        return consoleJson(400, {
          ok: false,
          error: "invalid_pane",
          message: "Use accessibility, contacts, microphone, audio, or reveal-helper.",
        });
      }
      const opened = openMacSystemSettingsPane(paneRaw, options.store.dataDir);
      const report = await inspectSetupStatus(options.store.dataDir, { bypassCache: true });
      return consoleJson(200, { opened, report });
    }

    if (request.pathname === "/api/console/snapshot" && request.method === "GET") {
      const guardErr = refuseConsoleRequest(request, false);
      if (guardErr) return guardErr;
      const snapshot = await buildLiveSnapshot(
        options.store,
        options.voiceClient,
        options.relayHub,
        options.getBaseUrl(),
        session,
        options.link?.view() ?? null,
      );
      return consoleJson(200, snapshot);
    }

    if (request.pathname === "/api/console/action" && request.method === "POST") {
      const guardErr = refuseConsoleRequest(request, true);
      if (guardErr) return guardErr;
      const parsed = tryParseJsonRecord(request.rawBody);
      if (!parsed || typeof parsed.action !== "string" || parsed.action.trim() === "") {
        return consoleJson(400, {
          ok: false,
          error: "invalid_request",
          message: "Expected JSON body with non-empty action.",
        });
      }
      const payload =
        typeof parsed.payload === "object" && parsed.payload !== null && !Array.isArray(parsed.payload)
          ? (parsed.payload as Readonly<Record<string, unknown>>)
          : undefined;
      const action = parsed.action.trim();
      const switchOff = action === "switchOffLink" ? options.link?.switchOff : undefined;
      if (switchOff !== undefined) session.lastNotice = await switchOff();
      const outcome =
        switchOff === undefined
          ? await handleAction(options.store, options.voiceClient, options.relayHub, session, action, payload)
          : { ok: true as const };
      if (!outcome.ok) {
        return consoleJson(outcome.status, outcome);
      }
      const snapshot = await buildLiveSnapshot(
        options.store,
        options.voiceClient,
        options.relayHub,
        options.getBaseUrl(),
        session,
        options.link?.view() ?? null,
      );
      return consoleJson(200, snapshot);
    }

    return undefined;
  };
}
