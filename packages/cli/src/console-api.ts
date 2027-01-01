import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import {
  BLUEBOX_VERSION,
  Call,
  DEFAULT_VOICE_ID,
  Pairing,
  Policy,
  REHEARSAL_DEFAULT_DESTINATION,
  Voice,
  formatPhoneDisplay,
  isCallId,
  isLocalRequest,
  isRecord,
  isSameOriginRequest,
  normalizePhoneNumber,
  quoteForShell,
  scrubSecrets,
  sha256Hex,
  timingSafeEqualStrings,
  tryParseJsonRecord,
  type ConsoleAuditEvent,
  type ConsoleSnapshot,
  type ConsoleTranscriptTurn,
  type IssuedToken,
  type OwnLinkView,
} from "@bluebox/core";
import {
  jsonResponse,
  randomOpaqueToken,
  randomUserCode,
  rightsOfPairing,
  searchContacts,
  type HttpResponseSpec,
  type RawHttpRequest,
} from "@bluebox/mcp";
import {
  NOBODY_WOULD_TALK_MESSAGE,
  approvedText,
  createApprovalDesk,
  createCallOrchestrator,
  describeFailure,
  sessionFromRecord,
  spendApproval,
  type ApprovalDesk,
  type BlueboxStoreHandle,
  type CallOrchestratorHandle,
  type CallRecord,
  type CallTransport,
  type ChatRelayHub,
} from "@bluebox/phone";
import {
  inspectVoiceEnvironment,
  isFromThisComputer,
  mapDaemonStatus,
  type VoiceClient,
  type VoiceEnvironmentReport,
} from "@bluebox/voice";
import { Effect } from "effect";
import { forgetModel, readModel, saveOwnModel, signIn } from "./account.ts";
import { forgetSetupStatus, inspectSetupStatus, openMacSystemSettingsPane, pickCallRoute } from "./commands/setup.ts";
import {
  GENERAL_CALL_TASK,
  createCliTransports,
  describeStillRunning,
  explainLiveDialDenial,
  recordDialWithoutYes,
  switchPosture,
} from "./context.ts";
import { forgetPhone, savePhone } from "./handsfree-phone.ts";
import { nameCommand } from "./runner.ts";
import { createSessionDesk, type SessionDesk, type SessionDeskOptions } from "./sessions.ts";

interface ConsoleSessionState {
  counter: number;
  lastNotice: string;
  readonly awaitingReply: Set<string>;
  readonly auditEvents: ConsoleAuditEvent[];
  envCache?: { readonly report: VoiceEnvironmentReport; readonly expiresAt: number };
}

interface CallControls {
  readonly approvals: ApprovalDesk;
  readonly orchestrator: CallOrchestratorHandle;
}

type ActionOutcome =
  | { readonly ok: true; readonly issuedToken?: IssuedToken }
  | { readonly ok: false; readonly status: 400 | 409; readonly error: string; readonly message: string };

const MAX_CONSOLE_BODY_BYTES = 64 * 1024;
const MAX_ID_LEN = 128;
const MAX_NAME_LEN = 80;
const MAX_TURN_TEXT_LEN = 2000;
const MAX_TASK_LEN = 2000;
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
  "HandsFree",
]);
const VALID_DAEMON_STATUSES: ReadonlySet<Voice.DaemonStatus> = new Set([
  "DaemonCold",
  "DaemonWarming",
  "DaemonReady",
  "DaemonDegraded",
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

function consoleJson(status: number, body: unknown): HttpResponseSpec {
  const answer = jsonResponse(status, body, CONSOLE_SECURITY_HEADERS);
  return { ...answer, body: nameCommand(String(answer.body)) };
}

export function loadConsoleKey(dataDir: string): string {
  const keyPath = path.join(dataDir, "console-key");
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(keyPath, randomOpaqueToken(32), { flag: "wx", mode: 0o600 });
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return fs.readFileSync(keyPath, "utf8").trim();
}

// spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"
function refuseConsoleRequest(request: RawHttpRequest, consoleKey: string): HttpResponseSpec | undefined {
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

  if (!timingSafeEqualStrings(request.headers["x-bluebox-console"] ?? "", consoleKey)) {
    return consoleJson(401, {
      ok: false,
      error: "console_key_required",
      message: 'The Control Panel is locked. Run "pnpm bluebox console" on this computer to open it.',
    });
  }

  if (Buffer.byteLength(request.rawBody, "utf8") > MAX_CONSOLE_BODY_BYTES) {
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
  category: ConsoleAuditEvent["category"],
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
  overrides?: { readonly outcome?: string; readonly objective?: string },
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
        objective: overrides?.objective ?? existing?.objective ?? "",
        systemPrompt: existing?.systemPrompt ?? "",
        transport:
          existing?.transport ??
          (session.mode === "MacContinuity"
            ? "mac-continuity"
            : session.mode === "Carrier"
              ? "carrier"
              : session.mode === "HandsFree"
                ? "handsfree"
                : "rehearsal"),
        remoteCallId: existing?.remoteCallId ?? "",
        recordRequested: session.recordRequested,
        recordingConsent: session.recordingConsent,
        recordingSaved: session.recordingSaved,
        recordingPath: existing?.recordingPath ?? "",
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

function describePreparedCalls(
  dataDir: string,
  records: readonly CallRecord[],
): ConsoleSnapshot["metadata"]["preparedCalls"] {
  const folder = dataDir === path.join(os.homedir(), ".bluebox") ? "" : ` --data-dir ${quoteForShell(dataDir)}`;
  return Object.fromEntries(
    records
      .filter((record) => record.status === "CallPrepared" && record.mode !== "Rehearsal" && isCallId(record.callId))
      .map((record) => [
        record.callId,
        {
          task: approvedText(record) || GENERAL_CALL_TASK,
          command: `pnpm bluebox call live --id ${quoteForShell(record.callId)}${record.mode === "MacContinuity" ? " --auto-ui" : ""}${folder}`,
        },
      ]),
  );
}

async function buildLiveSnapshot(
  store: BlueboxStoreHandle,
  voiceClient: VoiceClient,
  relayHub: ChatRelayHub,
  baseUrl: string,
  session: ConsoleSessionState,
  link: OwnLinkView | null,
  desk: SessionDesk,
): Promise<ConsoleSnapshot> {
  const [snap, pendingTurns, voiceHealth] = await Promise.all([
    Effect.runPromise(store.getSnapshot(100)),
    Effect.runPromise(relayHub.listPendingTurns()),
    Effect.runPromise(voiceClient.health().pipe(Effect.catch(() => Effect.succeed(undefined)))),
  ]);

  let voiceState = snap.voice;
  if (voiceHealth !== undefined) {
    const mapped = mapDaemonStatus(voiceHealth.status);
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
  const parakeetInfo = sttList.find((e) => e.id.includes("parakeet"));
  const notRunning = voiceHealth === undefined ? "Voice worker is off" : "Not loaded by the voice worker";

  const engines: ConsoleSnapshot["metadata"]["engines"] = [
    {
      id: "paradee",
      label: "Paradee-8M",
      role: "tts",
      ready: paradeeInfo?.ready === true,
      detail: paradeeInfo?.detail ?? notRunning,
    },
    {
      id: "kokoro",
      label: "Kokoro-82M",
      role: "tts",
      ready: Boolean(kokoroInfo?.ready),
      detail: kokoroInfo?.detail ?? `${notRunning} · model files ${envReport.kokoroCached ? "found" : "not found"}`,
    },
    {
      id: "phonon2",
      label: "Phonon-2 MLX",
      role: "stt",
      ready: Boolean(phononInfo?.ready),
      detail: phononInfo?.detail ?? `${notRunning} · model files ${envReport.phonon2Cached ? "found" : "not found"}`,
    },
    {
      id: "fluidaudio",
      label: "FluidAudio Parakeet-v3",
      role: "stt",
      ready: parakeetInfo?.ready === true,
      detail: parakeetInfo?.detail ?? `${notRunning} · fluidaudiocli ${envReport.fluidAudioBin ? "found" : "not found"}`,
    },
  ];

  const machineCallIds = new Set(snap.call.calls.map((c) => c.callId));
  const ownedCalls = [
    ...(await Effect.runPromise(store.listOwnedRunningCalls())),
    ...(await Effect.runPromise(store.listStrandedCalls())),
  ]
    .filter((record) => !machineCallIds.has(record.callId))
    .map(sessionFromRecord);
  const callState: Call.CallState = {
    ...snap.call,
    callIds: [...snap.call.callIds, ...ownedCalls.map((c) => c.callId)],
    idempotencyKeys: [...snap.call.idempotencyKeys, ...ownedCalls.map((c) => c.idempotencyKey)],
    calls: [...snap.call.calls, ...ownedCalls],
  };
  const activeCallIds = new Set(callState.calls.filter((c) => Call.isRunningCall(c.status)).map((c) => c.callId));
  for (const callId of session.awaitingReply) {
    if (!activeCallIds.has(callId)) {
      session.awaitingReply.delete(callId);
    }
  }

  const callsNeedingTranscripts = callState.calls
    .filter((c) => c.turnCount > 0 || !Call.isTerminalCall(c.status))
    .slice(-MAX_SNAPSHOT_TRANSCRIPT_CALLS);
  const turnLists = await Promise.all(
    callsNeedingTranscripts.map(async (call) => ({
      callId: call.callId,
      rows: await Effect.runPromise(store.listCallTurns(call.callId)),
    })),
  );

  const sessionViews = desk.view();
  const placedTurnLists = await Promise.all(
    sessionViews
      .map((view) => view.session.callId)
      .filter((callId) => callId !== "")
      .map(async (callId) => {
        const placedAs = await placedCallId(store, callId);
        return { callId, rows: placedAs === callId ? [] : await Effect.runPromise(store.listCallTurns(placedAs)) };
      }),
  );

  const transcripts: Record<string, readonly ConsoleTranscriptTurn[]> = {};
  for (const { callId, rows } of [...turnLists, ...placedTurnLists]) {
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

  const runningJobs = voiceState.jobs.filter((job) => job.status === "JobActive");
  return {
    mode: "live",
    version: BLUEBOX_VERSION,
    dataDir: store.dataDir,
    baseUrl,
    link,
    voice: { ...voiceState, jobs: runningJobs, jobIds: runningJobs.map((job) => job.jobId) },
    policy: { ...snap.policy, keyring: Policy.emptyKeyring },
    call: callState,
    pairing: { ...snap.pairing, vault: Pairing.emptyTokenVault },
    sessions: sessionViews,
    model: modelView(store.dataDir),
    metadata: {
      engines,
      transcripts,
      awaitingReplyCallIds: Array.from(awaitingSet),
      preparedCalls: describePreparedCalls(store.dataDir, snap.calls),
      pairingRights: Object.fromEntries(
        snap.pairing.sessions
          .filter((session) => session.status === "PairPending")
          .map((session) => [session.sessionId, rightsOfPairing(store.dataDir, session.sessionId) ?? []]),
      ),
      auditEvents,
      integrations: {
        elizaPlugin: "available",
        mcpTransport: "stdio+http",
        agentSkill: "available",
      },
      lastNotice: session.lastNotice,
      counter: Math.max(session.counter, snap.policy.auditLog.length),
    },
  };
}

// spec/core/session.md, "A session makes one call, and it is done only when that call is over"
export async function placedCallId(store: BlueboxStoreHandle, callId: string): Promise<string> {
  const record = await Effect.runPromise(store.getCallRecord(callId).pipe(Effect.catch(() => Effect.succeed(undefined))));
  return record?.status === "CallEnded" && record.outcome.startsWith("placed as ") && record.remoteCallId !== ""
    ? record.remoteCallId
    : callId;
}

async function endCall(
  store: BlueboxStoreHandle,
  session: ConsoleSessionState,
  controls: CallControls,
  askedCallId: string,
  how: { readonly kill?: true; readonly complete?: true },
): Promise<ActionOutcome> {
  const callId = await placedCallId(store, askedCallId);
  const before = Call.findCall((await Effect.runPromise(store.callMachine.get())).calls, callId);
  if (before.callId !== "" && (Call.isTerminalCall(before.status) || (how.complete && before.status !== "CallLive"))) {
    return { ok: false, status: 409, error: "action_rejected", message: `Call ${callId} is not running.` };
  }
  const failure = await Effect.runPromise(
    controls.orchestrator.hangupCall({ callId, ...how }).pipe(
      Effect.as(undefined),
      Effect.catch((err) =>
        Effect.succeed(err._tag === "CallNotFoundError" ? `Unknown callId "${callId}".` : describeFailure(err)),
      ),
    ),
  );
  if (failure !== undefined) {
    appendAudit(session, "call", `Call ${callId} could not be ended`, "Call Guard", failure);
    return { ok: false, status: 409, error: "not_ended", message: failure };
  }
  session.awaitingReply.delete(callId);
  return { ok: true };
}

async function handlePolicyAction(
  store: BlueboxStoreHandle,
  controls: CallControls,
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
      const switched = await switchPosture(store, controls.approvals, nextPosture);
      if (!switched.ok) {
        appendAudit(session, "policy", `Nobody approved ${nextPosture}`, "Policy Guard", switched.reason);
        return { ok: false, status: 409, error: "person_required", message: switched.reason };
      }
      appendAudit(session, "policy", `Safety posture switched to ${nextPosture}`, "Human Operator", `Posture set to ${nextPosture}`);
      return { ok: true };
    }
    case "engageKillSwitch": {
      const result = await Effect.runPromise(controls.orchestrator.emergencyKillAll("killed"));
      for (const callId of result.killedCallIds) {
        session.awaitingReply.delete(callId);
      }
      if (result.stillRunning.length > 0) {
        const message = describeStillRunning(result.stillRunning);
        appendAudit(session, "policy", "Kill switch engaged; a call could not be ended", "Policy Guard", message);
        return { ok: false, status: 409, error: "still_on_the_line", message };
      }
      const killed = result.killedCallIds.length;
      const msg = killed > 0 ? `Kill switch engaged; terminated ${String(killed)} call(s)` : "Kill switch engaged; live dialing blocked";
      appendAudit(session, "policy", msg, "Human Operator", msg);
      return { ok: true };
    }
    case "clearKillSwitch": {
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (!cur.killSwitch) {
        return { ok: true };
      }
      const subject = { action: "resume" as const, destination: "", text: "" };
      const answer = await Effect.runPromise(controls.approvals.request(subject));
      if (!answer.approved || !spendApproval(answer.approval, subject)) {
        const message = `The kill switch stays on. ${answer.approved ? "Stop was pressed again." : answer.detail}`;
        appendAudit(session, "policy", "Nobody approved clearing the kill switch", "Policy Guard", message);
        return { ok: false, status: 409, error: "person_required", message };
      }
      await Effect.runPromise(store.policyMachine.send({ type: "clearKillSwitch", humanConfirmed: true }));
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
      const subject = { action: "allowlist" as const, destination: normalized, text: "" };
      const answer = await Effect.runPromise(controls.approvals.request(subject));
      if (!answer.approved) {
        appendAudit(session, "policy", `Nobody approved ${formatPhoneDisplay(normalized)}`, "Policy Guard", answer.detail);
        return { ok: false, status: 409, error: "person_required", message: answer.detail };
      }
      const humanConfirmed = spendApproval(answer.approval, subject);
      const latest = await Effect.runPromise(store.policyMachine.get());
      if (!Policy.enabled(latest, { type: "addAllowlistNumber", destination: normalized, humanConfirmed })) {
        return { ok: false, status: 409, error: "action_rejected", message: `Cannot add ${normalized} to allowlist.` };
      }
      await Effect.runPromise(
        store.policyMachine.send({ type: "addAllowlistNumber", destination: normalized, humanConfirmed }),
      );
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
  controls: CallControls,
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
          message: "Use Rehearsal, MacContinuity, Carrier, or HandsFree.",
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
      const taskCheck = readBoundedString(payload, "objective", MAX_TASK_LEN);
      if (!taskCheck.ok) {
        return { ok: false, status: 400, error: "invalid_payload", message: taskCheck.message };
      }
      session.counter += 1;
      const callId = `call-${String(Date.now())}-${String(session.counter)}`;
      const idempotencyKey = sha256Hex(`${callId}:${normalized}:${rawMode}:${voiceId}`).slice(0, 24);
      const cur = await Effect.runPromise(store.callMachine.get());
      const ev: Call.Event = { type: "prepareCall", callId, idempotencyKey, destination: normalized, voiceId, mode: rawMode, recordRequested: false };
      if (!Call.enabled(cur, ev)) {
        return { ok: false, status: 409, error: "action_rejected", message: "Unable to prepare call in current state." };
      }
      await Effect.runPromise(store.callMachine.send(ev));
      await syncCallRowToStore(store, callId, { objective: taskCheck.value });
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
      if (found.mode !== "Rehearsal") {
        const denial = explainLiveDialDenial(await recordDialWithoutYes(store, found.destination), found.destination);
        if (denial !== undefined) {
          const msg = `Live dial blocked for ${formatPhoneDisplay(found.destination)}: ${denial}`;
          appendAudit(session, "policy", `Blocked live dial for ${callId}`, "Policy Guard", msg);
          return { ok: false, status: 409, error: "policy_denied", message: msg };
        }
        appendAudit(session, "call", `Call ${callId} was not dialed`, "Call Guard", NOBODY_WOULD_TALK_MESSAGE);
        return { ok: false, status: 409, error: "not_available", message: NOBODY_WOULD_TALK_MESSAGE };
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
      const intro = "Rehearsal started. Nobody is being called.";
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
      const sent = await Effect.runPromise(
        relayHub.submitAgentReply({ callId, reply: scrubbed.text }).pipe(Effect.catch(() => Effect.succeed(undefined))),
      );
      if (sent?.spokenByCall !== true) {
        await Effect.runPromise(store.callMachine.send({ type: "appendTurn", callId, speaker: "TurnAgent" }));
        await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnAgent", text: scrubbed.text }));
      }
      await syncCallRowToStore(store, callId);
      session.awaitingReply.delete(callId);
      appendAudit(session, "call", `Sent relay reply on ${callId}`, "Agent Relay", `Sent relay reply on ${callId}`);
      return { ok: true };
    }
    case "completeCall": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      const outcome = await endCall(store, session, controls, callId, { complete: true });
      if (!outcome.ok) return outcome;
      appendAudit(session, "call", `Completed call ${callId} and released audio lease`, "Human Operator", `Completed ${callId}`);
      return { ok: true };
    }
    case "killCall": {
      const idCheck = readBoundedString(payload, "callId", MAX_ID_LEN);
      if (!idCheck.ok || idCheck.value === "") {
        return { ok: false, status: 400, error: "invalid_payload", message: "Expected non-empty callId." };
      }
      const callId = idCheck.value;
      const outcome = await endCall(store, session, controls, callId, { kill: true });
      if (!outcome.ok) return outcome;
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
      if (rightsOfPairing(store.dataDir, sessionId) === undefined) {
        return { ok: false, status: 409, error: "action_rejected", message: "This question is not open any more. Let the agent ask again." };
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
      return { ok: true, issuedToken: { tokenId, bearerToken: rawToken } };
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

function modelView(dataDir: string): ConsoleSnapshot["model"] {
  const model = readModel(dataDir);
  return model === undefined ? null : { address: new URL(model.url).host, signedIn: model.signedIn };
}

// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
async function handleSessionAction(
  dataDir: string,
  desk: SessionDesk,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<ActionOutcome | undefined> {
  const refusedIf = (message: string): ActionOutcome =>
    message === "" ? { ok: true } : { ok: false, status: 409, error: "action_rejected", message };
  const sessionId = readString(payload, "sessionId");
  switch (action) {
    case "openSession":
      desk.open();
      return { ok: true };
    case "saySession":
      return refusedIf(desk.say(sessionId, readString(payload, "text")));
    case "withdrawSession":
      return refusedIf(desk.withdraw(sessionId));
    case "confirmSession":
      return refusedIf(desk.confirm(sessionId, readString(payload, "destination"), readString(payload, "task")));
    case "signIn":
      return refusedIf(await signIn(dataDir, readString(payload, "code")));
    case "useOwnModel":
      return refusedIf(saveOwnModel(dataDir, readString(payload, "url"), readString(payload, "key"), readString(payload, "model")));
    case "signOut":
      forgetModel(dataDir);
      return { ok: true };
    case "usePhone":
    case "forgetPhone":
      return choosePhone(dataDir, action, payload);
    default:
      return undefined;
  }
}

// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
function choosePhone(
  dataDir: string,
  action: "usePhone" | "forgetPhone",
  payload: Readonly<Record<string, unknown>> | undefined,
): ActionOutcome {
  if (action === "forgetPhone") {
    forgetPhone(dataDir);
    forgetSetupStatus(dataDir);
    return { ok: true };
  }
  const { address, name, control, adbSerial, audioDevice } = payload ?? {};
  const optional = (value: unknown) => value === undefined || typeof value === "string";
  if (
    typeof address !== "string" ||
    typeof name !== "string" ||
    (control !== "bluetooth" && control !== "adb") ||
    !optional(adbSerial) ||
    !optional(audioDevice)
  ) {
    return {
      ok: false,
      status: 400,
      error: "invalid_payload",
      message: 'To choose a paired phone, give its address, its name and how it is controlled: "bluetooth" or "adb". Nothing was saved.',
    };
  }
  const serial = typeof adbSerial === "string" ? adbSerial.trim() : "";
  const device = typeof audioDevice === "string" ? audioDevice.trim() : "";
  const refused = savePhone(dataDir, {
    address: address.trim(),
    name: name.trim(),
    control,
    ...(control === "adb" && serial !== "" ? { adbSerial: serial } : {}),
    ...(device === "" ? {} : { audioDevice: device }),
  });
  if (refused !== "") return { ok: false, status: 400, error: "invalid_payload", message: refused };
  forgetSetupStatus(dataDir);
  return { ok: true };
}

async function handleAction(
  store: BlueboxStoreHandle,
  voiceClient: VoiceClient,
  relayHub: ChatRelayHub,
  controls: CallControls,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<ActionOutcome> {
  const policyOutcome = await handlePolicyAction(store, controls, session, action, payload);
  if (policyOutcome !== undefined) {
    return policyOutcome;
  }
  const callOutcome = await handleCallAction(store, relayHub, controls, session, action, payload);
  if (callOutcome !== undefined) {
    return callOutcome;
  }
  return handleVoiceAndPairingAction(store, voiceClient, session, action, payload);
}

export function createLiveConsoleApiHandler(options: {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly relayHub: ChatRelayHub;
  readonly approvals?: ApprovalDesk;
  readonly transports?: Partial<Readonly<Record<Call.CallMode, CallTransport>>>;
  readonly getBaseUrl: () => string;
  readonly link?: { readonly view: () => OwnLinkView | null; readonly switchOff: () => Promise<string> };
  readonly sessions?: Partial<Pick<SessionDeskOptions, "placeCall" | "searchContacts" | "route">>;
}): (request: RawHttpRequest) => Promise<HttpResponseSpec | undefined> {
  const session: ConsoleSessionState = {
    counter: 0,
    lastNotice: "",
    awaitingReply: new Set(),
    auditEvents: [],
  };
  const consoleKey = loadConsoleKey(options.store.dataDir);
  const approvals = options.approvals ?? createApprovalDesk(options.store);
  const controls: CallControls = {
    approvals,
    orchestrator: createCallOrchestrator({
      store: options.store,
      relayHub: options.relayHub,
      approvals,
      transports: options.transports ?? createCliTransports(options.store.dataDir, options.voiceClient),
    }),
  };

  const act = (action: string, payload: Readonly<Record<string, unknown>> | undefined) =>
    handleAction(options.store, options.voiceClient, options.relayHub, controls, session, action, payload);
  const desk = createSessionDesk({
    dataDir: options.store.dataDir,
    act: async (action, payload) => {
      const outcome = await act(action, payload);
      return outcome.ok ? "" : outcome.message;
    },
    posture: async () => (await Effect.runPromise(options.store.policyMachine.get())).posture,
    preparedCallFor: async (destination) =>
      (await Effect.runPromise(options.store.callMachine.get())).calls.findLast(
        (call) => call.destination === destination && call.status === "CallPrepared",
      )?.callId ?? "",
    turnsOf: async (callId) => Effect.runPromise(options.store.listCallTurns(await placedCallId(options.store, callId))),
    searchContacts: (query) => searchContacts(query),
    route: () => pickCallRoute(options.store.dataDir, options.voiceClient),
    ...options.sessions,
  });

  return async (request) => {
    if (!request.pathname.startsWith("/api/console/")) return undefined;
    const refusal = refuseConsoleRequest(request, consoleKey);
    if (refusal) return refusal;

    if (request.pathname === "/api/console/setup" && request.method === "GET") {
      const report = await inspectSetupStatus(options.store.dataDir, options.voiceClient);
      return consoleJson(200, report);
    }

    if (request.pathname === "/api/console/setup/open" && request.method === "POST") {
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
      const report = await inspectSetupStatus(options.store.dataDir, options.voiceClient, { bypassCache: true });
      return consoleJson(200, { opened, report });
    }

    if (request.pathname === "/api/console/snapshot" && request.method === "GET") {
      const snapshot = await buildLiveSnapshot(
        options.store,
        options.voiceClient,
        options.relayHub,
        options.getBaseUrl(),
        session,
        options.link?.view() ?? null,
        desk,
      );
      return consoleJson(200, snapshot);
    }

    if (request.pathname === "/api/console/action" && request.method === "POST") {
      const parsed = tryParseJsonRecord(request.rawBody);
      if (!parsed || typeof parsed.action !== "string" || parsed.action.trim() === "") {
        return consoleJson(400, {
          ok: false,
          error: "invalid_request",
          message: "Expected JSON body with non-empty action.",
        });
      }
      const action = parsed.action.trim();
      const switchOff = action === "switchOffLink" ? options.link?.switchOff : undefined;
      if (switchOff !== undefined) session.lastNotice = await switchOff();
      const outcome =
        switchOff === undefined
          ? ((await handleSessionAction(options.store.dataDir, desk, action, isRecord(parsed.payload) ? parsed.payload : undefined)) ??
            (await act(action, isRecord(parsed.payload) ? parsed.payload : undefined)))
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
        desk,
      );
      return consoleJson(200, { ...snapshot, ...(outcome.issuedToken ? { issuedToken: outcome.issuedToken } : {}) });
    }

    return undefined;
  };
}
