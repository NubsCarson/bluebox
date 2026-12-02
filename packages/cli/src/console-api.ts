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
  normalizePhoneNumber,
  scrubSecrets,
  sha256Hex,
  slugify,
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
import { inspectVoiceEnvironment, type VoiceClient, type VoiceDaemonHealth } from "@bluebox/voice";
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
      readonly nubstackCompanion: "connected" | "available";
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
}

function readString(obj: Readonly<Record<string, unknown>> | undefined, key: string): string {
  const value = obj?.[key];
  return typeof value === "string" ? value : "";
}

function readBool(obj: Readonly<Record<string, unknown>> | undefined, key: string): boolean {
  return obj?.[key] === true;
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

  const envReport = inspectVoiceEnvironment(store.dataDir);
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

  for (const call of snap.call.calls) {
    const rows = await Effect.runPromise(store.listCallTurns(call.callId));
    if (rows.length > 0) {
      transcripts[call.callId] = rows.map((row) => ({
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
        nubstackCompanion: "available",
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
): Promise<boolean> {
  switch (action) {
    case "setPosture": {
      const nextPosture = readString(payload, "nextPosture") as Policy.SafetyPosture;
      if (nextPosture !== "LocalSafe" && nextPosture !== "Supervised" && nextPosture !== "LiveAutonomous") {
        return true;
      }
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (Policy.enabled(cur, { type: "setPosture", nextPosture })) {
        await Effect.runPromise(store.policyMachine.send({ type: "setPosture", nextPosture }));
        appendAudit(session, "policy", `Safety posture switched to ${nextPosture}`, "Human Operator", `Posture set to ${nextPosture}`);
      }
      return true;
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
      return true;
    }
    case "clearKillSwitch": {
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (Policy.enabled(cur, { type: "clearKillSwitch" })) {
        await Effect.runPromise(store.policyMachine.send({ type: "clearKillSwitch" }));
        appendAudit(session, "policy", "Kill switch cleared by human operator", "Human Operator", "Kill switch cleared");
      }
      return true;
    }
    case "setRequireDisclosure": {
      const required = readBool(payload, "required");
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (Policy.enabled(cur, { type: "setRequireDisclosure", required })) {
        await Effect.runPromise(store.policyMachine.send({ type: "setRequireDisclosure", required }));
        appendAudit(
          session,
          "policy",
          `AI caller disclosure ${required ? "enabled" : "disabled"}`,
          "Human Operator",
          `AI disclosure ${required ? "required" : "optional"}`,
        );
      }
      return true;
    }
    case "addAllowlistNumber": {
      const normalized = normalizePhoneNumber(readString(payload, "destination"));
      if (!normalized) {
        appendAudit(session, "policy", "Rejected invalid phone number format", "Policy Guard", "Enter a valid E.164 or 10-digit US phone number");
        return true;
      }
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (Policy.enabled(cur, { type: "addAllowlistNumber", destination: normalized })) {
        await Effect.runPromise(store.policyMachine.send({ type: "addAllowlistNumber", destination: normalized }));
        appendAudit(session, "policy", `Allowlisted ${formatPhoneDisplay(normalized)}`, "Human Operator", `Added ${formatPhoneDisplay(normalized)} to allowlist`);
      }
      return true;
    }
    case "removeAllowlistNumber": {
      const destination = readString(payload, "destination");
      const cur = await Effect.runPromise(store.policyMachine.get());
      if (Policy.enabled(cur, { type: "removeAllowlistNumber", destination })) {
        await Effect.runPromise(store.policyMachine.send({ type: "removeAllowlistNumber", destination }));
        appendAudit(session, "policy", `Removed ${formatPhoneDisplay(destination)} from allowlist`, "Human Operator", `Removed ${formatPhoneDisplay(destination)}`);
      }
      return true;
    }
    default:
      return false;
  }
}

async function handleCallAction(
  store: BlueboxStoreHandle,
  relayHub: ChatRelayHub,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<boolean> {
  switch (action) {
    case "prepareCall": {
      const mode = (readString(payload, "mode") || "Rehearsal") as Call.CallMode;
      const rawDest = readString(payload, "destination").trim();
      const normalized = rawDest === "" && mode === "Rehearsal" ? REHEARSAL_DEFAULT_DESTINATION : normalizePhoneNumber(rawDest);
      if (!normalized) {
        appendAudit(session, "call", "Rejected invalid destination for call preparation", "Call Guard", "Enter a valid E.164 phone number");
        return true;
      }
      const voiceState = await Effect.runPromise(store.voiceMachine.get());
      const reqVoice = readString(payload, "voiceId");
      const voiceId = voiceState.voices.find((v) => v.voiceId === reqVoice && v.active)?.voiceId ?? DEFAULT_VOICE_ID;
      const recordRequested = readBool(payload, "recordRequested");
      session.counter += 1;
      const callId = `call-${String(Date.now())}-${String(session.counter)}`;
      const idempotencyKey = sha256Hex(`${callId}:${normalized}:${mode}:${voiceId}`).slice(0, 24);
      const cur = await Effect.runPromise(store.callMachine.get());
      const ev: Call.Event = { type: "prepareCall", callId, idempotencyKey, destination: normalized, voiceId, mode, recordRequested };
      if (Call.enabled(cur, ev)) {
        await Effect.runPromise(store.callMachine.send(ev));
        await syncCallRowToStore(store, callId);
        appendAudit(session, "call", `Prepared ${mode} call ${callId} to ${formatPhoneDisplay(normalized)}`, "Human Operator", `Prepared ${mode} session ${callId}`);
      }
      return true;
    }
    case "approveAndDial": {
      const callId = readString(payload, "callId");
      let callState = await Effect.runPromise(store.callMachine.get());
      const found = Call.findCall(callState.calls, callId);
      if (found.callId === "") return true;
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
          appendAudit(session, "policy", `Blocked live dial for ${callId} under ${policyState.posture}`, "Policy Guard", `Live dial blocked for ${formatPhoneDisplay(found.destination)}`);
          return true;
        }
      }
      if (found.status === "CallPrepared") {
        if (!Call.canArmCall(callState, callId)) {
          appendAudit(session, "call", `CoreAudio route lease busy (${callState.audioLeaseOwner})`, "Audio Lease Guard", `Lease held by ${callState.audioLeaseOwner}`);
          return true;
        }
        callState = await Effect.runPromise(store.callMachine.send({ type: "armCall", callId }));
      }
      if (Call.canMarkArmed(callState, callId)) {
        callState = await Effect.runPromise(store.callMachine.send({ type: "markArmed", callId }));
      }
      if (Call.canStartLive(callState, callId)) {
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
      }
      return true;
    }
    case "simulateCallerTurn": {
      const callId = readString(payload, "callId");
      const text = scrubSecrets(readString(payload, "text").trim()).text;
      if (callId === "" || text === "") return true;
      const cur = await Effect.runPromise(store.callMachine.get());
      if (Call.enabled(cur, { type: "appendTurn", callId, speaker: "TurnCaller" })) {
        await Effect.runPromise(store.callMachine.send({ type: "appendTurn", callId, speaker: "TurnCaller" }));
        await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnCaller", text }));
        await syncCallRowToStore(store, callId);
        session.awaitingReply.add(callId);
        appendAudit(session, "call", `Caller turn received on ${callId}`, "Caller", `Awaiting agent reply on ${callId}`);
      }
      return true;
    }
    case "sendRelayReply": {
      const callId = readString(payload, "callId");
      const scrubbed = scrubSecrets(readString(payload, "text").trim());
      if (callId === "" || scrubbed.text === "") return true;
      const cur = await Effect.runPromise(store.callMachine.get());
      if (Call.enabled(cur, { type: "appendTurn", callId, speaker: "TurnAgent" })) {
        await Effect.runPromise(store.callMachine.send({ type: "appendTurn", callId, speaker: "TurnAgent" }));
        await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnAgent", text: scrubbed.text }));
        await Effect.runPromise(
          relayHub.submitAgentReply({ callId, reply: scrubbed.text }).pipe(Effect.catch(() => Effect.void)),
        );
        await syncCallRowToStore(store, callId);
        session.awaitingReply.delete(callId);
        appendAudit(session, "call", `Sent relay reply on ${callId}`, "Agent Relay", `Sent relay reply on ${callId}`);
      }
      return true;
    }
    case "grantRecordingConsent": {
      const callId = readString(payload, "callId");
      const cur = await Effect.runPromise(store.callMachine.get());
      if (Call.enabled(cur, { type: "grantRecordingConsent", callId })) {
        await Effect.runPromise(store.callMachine.send({ type: "grantRecordingConsent", callId }));
        await syncCallRowToStore(store, callId);
        appendAudit(session, "call", `Recording consent granted for ${callId}`, "Human Operator", `Consent granted on ${callId}`);
      }
      return true;
    }
    case "denyRecordingConsent": {
      const callId = readString(payload, "callId");
      const cur = await Effect.runPromise(store.callMachine.get());
      if (Call.enabled(cur, { type: "denyRecordingConsent", callId })) {
        await Effect.runPromise(store.callMachine.send({ type: "denyRecordingConsent", callId }));
        await Effect.runPromise(store.deleteRecordingFile(callId));
        await syncCallRowToStore(store, callId, { recordingPath: "" });
        appendAudit(session, "call", `Recording consent denied for ${callId}`, "Human Operator", `Consent denied on ${callId}`);
      }
      return true;
    }
    case "persistRecording": {
      const callId = readString(payload, "callId");
      const cur = await Effect.runPromise(store.callMachine.get());
      if (Call.enabled(cur, { type: "persistRecording", callId })) {
        await Effect.runPromise(store.callMachine.send({ type: "persistRecording", callId }));
        await syncCallRowToStore(store, callId);
        appendAudit(session, "call", `Persisted consented recording for ${callId}`, "Call Engine", `Recording saved for ${callId}`);
      }
      return true;
    }
    case "completeCall": {
      const callId = readString(payload, "callId");
      const cur = await Effect.runPromise(store.callMachine.get());
      const found = Call.findCall(cur.calls, callId);
      if (Call.enabled(cur, { type: "completeCall", callId, hangupConfirmed: true })) {
        await Effect.runPromise(store.callMachine.send({ type: "completeCall", callId, hangupConfirmed: true }));
        await Effect.runPromise(store.releaseAudioRouteLease(callId, true).pipe(Effect.catch(() => Effect.void)));
        if (found.callId !== "" && !CoreSpec.recordingAllowed(found.recordRequested, found.recordingConsent)) {
          await Effect.runPromise(store.deleteRecordingFile(callId).pipe(Effect.catch(() => Effect.void)));
        }
        await Effect.runPromise(relayHub.cancelCallTurns(callId));
        await syncCallRowToStore(store, callId, { outcome: "completed" });
        session.awaitingReply.delete(callId);
        appendAudit(session, "call", `Completed call ${callId} and released audio lease`, "Human Operator", `Completed ${callId}`);
      }
      return true;
    }
    case "killCall": {
      const callId = readString(payload, "callId");
      const cur = await Effect.runPromise(store.callMachine.get());
      const found = Call.findCall(cur.calls, callId);
      if (Call.enabled(cur, { type: "killCall", callId, hangupConfirmed: true })) {
        await Effect.runPromise(store.callMachine.send({ type: "killCall", callId, hangupConfirmed: true }));
        await Effect.runPromise(store.releaseAudioRouteLease(callId, true).pipe(Effect.catch(() => Effect.void)));
        if (found.callId !== "" && !CoreSpec.recordingAllowed(found.recordRequested, found.recordingConsent)) {
          await Effect.runPromise(store.deleteRecordingFile(callId).pipe(Effect.catch(() => Effect.void)));
        }
        await Effect.runPromise(relayHub.cancelCallTurns(callId));
        await syncCallRowToStore(store, callId, { outcome: "killed" });
        session.awaitingReply.delete(callId);
        appendAudit(session, "call", `Killed call ${callId} immediately`, "Human Operator", `Hung up and killed ${callId}`);
      }
      return true;
    }
    default:
      return false;
  }
}

async function handleVoiceAndPairingAction(
  store: BlueboxStoreHandle,
  voiceClient: VoiceClient,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<void> {
  switch (action) {
    case "setDaemonStatus": {
      const nextStatus = readString(payload, "nextStatus") as Voice.DaemonStatus;
      const cur = await Effect.runPromise(store.voiceMachine.get());
      if (Voice.enabled(cur, { type: "setDaemonStatus", nextStatus })) {
        await Effect.runPromise(store.voiceMachine.send({ type: "setDaemonStatus", nextStatus }));
        appendAudit(session, "voice", `Voice daemon status set to ${nextStatus}`, "Voice Lab", `Voice daemon ${nextStatus}`);
      }
      return;
    }
    case "cloneVoice": {
      const name = readString(payload, "name").trim();
      const engine = (readString(payload, "engine") || "EngineQwenClone") as Voice.VoiceEngineKind;
      const language = readString(payload, "language").trim() || "en-US";
      const access = (readString(payload, "access") || "VoicePrivate") as Voice.VoiceAccess;
      const speakerConsent = readBool(payload, "speakerConsent");
      if (name === "" || !speakerConsent) {
        appendAudit(session, "voice", "Refused voice clone without explicit speaker consent", "Voice Guard", "Speaker consent is required");
        return;
      }
      session.counter += 1;
      const voiceId = `clone_${slugify(name, "voice", 24)}_${String(session.counter)}`;
      const cur = await Effect.runPromise(store.voiceMachine.get());
      const ev: Voice.Event = { type: "cloneVoice", voiceId, name, engine, language, access, speakerConsent };
      if (Voice.enabled(cur, ev)) {
        await Effect.runPromise(store.voiceMachine.send(ev));
        appendAudit(session, "voice", `Cloned voice ${name} (${voiceId})`, "Voice Lab", `Registered cloned voice ${name}`);
      }
      return;
    }
    case "deleteVoice": {
      const voiceId = readString(payload, "voiceId");
      const cur = await Effect.runPromise(store.voiceMachine.get());
      if (Voice.enabled(cur, { type: "deleteVoice", voiceId })) {
        await Effect.runPromise(voiceClient.deleteVoice(voiceId).pipe(Effect.catch(() => Effect.void)));
        const afterRemote = await Effect.runPromise(store.voiceMachine.get());
        if (Voice.enabled(afterRemote, { type: "deleteVoice", voiceId })) {
          await Effect.runPromise(store.voiceMachine.send({ type: "deleteVoice", voiceId }));
        }
        appendAudit(session, "voice", `Retired voice ${voiceId}`, "Voice Lab", `Retired voice ${voiceId}`);
      }
      return;
    }
    case "startPairing": {
      const clientName = readString(payload, "clientName").trim();
      if (clientName === "") return;
      let cur = await Effect.runPromise(store.pairingMachine.get());
      const nowSec = Math.floor(Date.now() / 1000);
      if (Pairing.canAdvanceClock(cur, nowSec)) {
        cur = await Effect.runPromise(store.pairingMachine.send({ type: "advanceClock", nextClock: nowSec }));
      }
      session.counter += 1;
      const sessionId = `pair-${randomOpaqueToken(6).slice(0, 8)}-${String(session.counter)}`;
      const userCode = randomUserCode();
      const ev: Pairing.Event = { type: "startPairing", sessionId, userCode, clientName, expiresAt: cur.clock + 600 };
      if (Pairing.enabled(cur, ev)) {
        await Effect.runPromise(store.pairingMachine.send(ev));
        appendAudit(session, "pairing", `Pairing ${userCode} started for ${clientName}`, clientName, `Awaiting human approval for ${userCode}`);
      }
      return;
    }
    case "approvePairing": {
      const sessionId = readString(payload, "sessionId");
      const cur = await Effect.runPromise(store.pairingMachine.get());
      if (Pairing.enabled(cur, { type: "approvePairing", sessionId, humanConfirmed: true })) {
        await Effect.runPromise(store.pairingMachine.send({ type: "approvePairing", sessionId, humanConfirmed: true }));
        appendAudit(session, "pairing", `Human approved pairing ${sessionId}`, "Human Operator", `Approved pairing ${sessionId}`);
      }
      return;
    }
    case "collectPairing": {
      const sessionId = readString(payload, "sessionId");
      const cur = await Effect.runPromise(store.pairingMachine.get());
      const tokenId = `tok-${randomOpaqueToken(8).slice(0, 10)}`;
      const rawToken = `bbx_${randomOpaqueToken(32)}`;
      const tokenHash = sha256Hex(rawToken);
      const ev: Pairing.Event = {
        type: "collectPairing",
        sessionId,
        tokenId,
        tokenHash,
        secretToken: `sha256:${tokenHash}`,
        tokenExpiresAt: cur.clock + 86400 * 30,
      };
      if (Pairing.enabled(cur, ev)) {
        await Effect.runPromise(store.pairingMachine.send(ev));
        appendAudit(session, "pairing", `Collected pairing token ${tokenId}`, "Pairing Vault", `Token ${tokenId} active`);
      }
      return;
    }
    case "revokePairing": {
      const sessionId = readString(payload, "sessionId");
      const cur = await Effect.runPromise(store.pairingMachine.get());
      if (Pairing.enabled(cur, { type: "revokePairing", sessionId })) {
        await Effect.runPromise(store.pairingMachine.send({ type: "revokePairing", sessionId }));
        appendAudit(session, "pairing", `Revoked pairing ${sessionId}`, "Human Operator", `Revoked pairing ${sessionId}`);
      }
      return;
    }
    case "revokeToken": {
      const tokenId = readString(payload, "tokenId");
      const cur = await Effect.runPromise(store.pairingMachine.get());
      if (Pairing.enabled(cur, { type: "revokeToken", tokenId })) {
        await Effect.runPromise(store.pairingMachine.send({ type: "revokeToken", tokenId }));
        appendAudit(session, "pairing", `Revoked capability token ${tokenId}`, "Human Operator", `Revoked token ${tokenId}`);
      }
      return;
    }
    default:
      return;
  }
}

async function handleAction(
  store: BlueboxStoreHandle,
  voiceClient: VoiceClient,
  relayHub: ChatRelayHub,
  session: ConsoleSessionState,
  action: string,
  payload: Readonly<Record<string, unknown>> | undefined,
): Promise<void> {
  if (await handlePolicyAction(store, relayHub, session, action, payload)) {
    return;
  }
  if (await handleCallAction(store, relayHub, session, action, payload)) {
    return;
  }
  await handleVoiceAndPairingAction(store, voiceClient, session, action, payload);
}

export function createLiveConsoleApiHandler(options: {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly relayHub: ChatRelayHub;
  readonly getBaseUrl: () => string;
}): (request: RawHttpRequest) => Promise<HttpResponseSpec | undefined> {
  const session: ConsoleSessionState = {
    counter: 0,
    lastNotice: "",
    awaitingReply: new Set(),
    auditEvents: [],
  };

  return async (request) => {
    if (request.pathname === "/api/console/setup" && request.method === "GET") {
      const report = await inspectSetupStatus(options.store.dataDir);
      return jsonResponse(200, report);
    }

    if (request.pathname === "/api/console/setup/open" && request.method === "POST") {
      if (request.headers["x-bluebox-console"] !== "1") {
        return jsonResponse(403, {
          error: "forbidden",
          message: "Missing required X-Bluebox-Console: 1 header",
        });
      }
      const parsed = tryParseJsonRecord(request.rawBody);
      const paneRaw = typeof parsed?.pane === "string" ? parsed.pane.trim().toLowerCase() : "";
      if (
        paneRaw !== "accessibility" &&
        paneRaw !== "contacts" &&
        paneRaw !== "microphone" &&
        paneRaw !== "audio" &&
        paneRaw !== "reveal-helper"
      ) {
        return jsonResponse(400, {
          error: "invalid_pane",
          message: "Use accessibility, contacts, microphone, audio, or reveal-helper.",
        });
      }
      const opened = openMacSystemSettingsPane(paneRaw, options.store.dataDir);
      const report = await inspectSetupStatus(options.store.dataDir);
      return jsonResponse(200, { opened, report });
    }

    if (request.pathname === "/api/console/snapshot" && request.method === "GET") {
      const snapshot = await buildLiveSnapshot(
        options.store,
        options.voiceClient,
        options.relayHub,
        options.getBaseUrl(),
        session,
      );
      return jsonResponse(200, snapshot);
    }

    if (request.pathname === "/api/console/action" && request.method === "POST") {
      if (request.headers["x-bluebox-console"] !== "1") {
        return jsonResponse(403, {
          error: "forbidden",
          message: "Missing required X-Bluebox-Console: 1 header",
        });
      }
      const parsed = tryParseJsonRecord(request.rawBody);
      if (!parsed || typeof parsed.action !== "string") {
        return jsonResponse(400, { error: "invalid_request", message: "Expected JSON body with action" });
      }
      const payload =
        typeof parsed.payload === "object" && parsed.payload !== null && !Array.isArray(parsed.payload)
          ? (parsed.payload as Readonly<Record<string, unknown>>)
          : undefined;
      await handleAction(options.store, options.voiceClient, options.relayHub, session, parsed.action, payload);
      const snapshot = await buildLiveSnapshot(
        options.store,
        options.voiceClient,
        options.relayHub,
        options.getBaseUrl(),
        session,
      );
      return jsonResponse(200, snapshot);
    }

    return undefined;
  };
}
