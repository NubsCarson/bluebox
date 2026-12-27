import {
  Call,
  CoreSpec,
  Policy,
  scrubSecrets,
  sha256Hex,
  toErrorMessage,
} from "@bluebox/core";
import {
  createCarrierTransport,
  createMacContinuityTransport,
  createRehearsalTransport,
  createVoiceClientBridge,
  openBlueboxStore,
  resolveDataDir,
  type BlueboxStoreHandle,
  type CallTransport,
} from "@bluebox/phone";
import {
  DEFAULT_VOICE_DAEMON_HOST,
  DEFAULT_VOICE_DAEMON_PORT,
  createVoiceClient,
  type VoiceClient,
} from "@bluebox/voice";
import { Effect } from "effect";
import path from "node:path";

export { resolveDataDir };

export async function withBlueboxStore<A>(
  dataDir: string,
  fn: (store: BlueboxStoreHandle) => Promise<A>,
): Promise<A> {
  const store = await Effect.runPromise(
    openBlueboxStore({ dataDir, seedDefaultVoices: true }),
  );
  try {
    return await fn(store);
  } finally {
    await Effect.runPromise(store.close());
  }
}

export function createCliVoiceClient(options: {
  readonly dataDir: string;
  readonly voiceHost?: string;
  readonly voicePort?: number;
  readonly testMode?: boolean;
  readonly machine?: BlueboxStoreHandle["voiceMachine"];
}): VoiceClient {
  const testMode =
    options.testMode === true || process.env.BLUEBOX_VOICE_TEST_SYNTH === "1";
  const host = options.voiceHost ?? DEFAULT_VOICE_DAEMON_HOST;
  const port = options.voicePort ?? (Number(process.env.BLUEBOX_VOICE_PORT) || DEFAULT_VOICE_DAEMON_PORT);
  return createVoiceClient({
    mode: testMode ? "test" : "daemon",
    baseUrl: `http://${host}:${String(port)}`,
    dataDir: options.dataDir,
    ...(options.machine ? { machine: options.machine } : {}),
  });
}

export function createCliTransports(
  dataDir: string,
  voiceClient: VoiceClient,
): Readonly<Record<Call.CallMode, CallTransport>> {
  const voiceBridge = createVoiceClientBridge(voiceClient);
  return {
    Rehearsal: createRehearsalTransport({ voiceBridge }),
    MacContinuity: createMacContinuityTransport({
      voiceBridge,
      dataDir,
      binDir: path.join(dataDir, "bin"),
    }),
    Carrier: createCarrierTransport({ voiceBridge }),
  };
}

export function describeStillRunning(
  stillRunning: readonly { readonly callId: string; readonly detail: string }[],
): string {
  return [
    `New calls are blocked, but ${String(stillRunning.length)} call(s) could not be ended:`,
    ...stillRunning.map((call) => `${call.callId}: ${call.detail}`),
  ].join(" ");
}

export async function evaluateLiveDialPolicy(
  store: BlueboxStoreHandle,
  destination: string,
  humanConfirmed: boolean,
  mode: Call.CallMode,
): Promise<{ readonly allowed: boolean; readonly policy: Policy.PolicyState }> {
  let policy = await Effect.runPromise(store.policyMachine.get());
  if (mode !== "Rehearsal" && Policy.canEvaluateDial(policy, destination, humanConfirmed)) {
    policy = await Effect.runPromise(
      store.policyMachine.send({ type: "evaluateDial", destination, humanConfirmed }),
    );
  }
  const allowed = CoreSpec.liveDialAllowedByPolicy(
    policy.posture,
    policy.killSwitch,
    policy.allowlist,
    destination,
    humanConfirmed,
    mode,
  );
  return { allowed, policy };
}

export async function ensureLiveCallRecord(
  store: BlueboxStoreHandle,
  input: {
    readonly callId: string;
    readonly destination: string;
    readonly voiceId: string;
    readonly mode: Call.CallMode;
    readonly objective: string;
    readonly transport: string;
    readonly status?: Call.CallStatus;
    readonly remoteCallId?: string;
    readonly outcome?: string;
    readonly turnCount?: number;
    readonly ended?: boolean;
  },
): Promise<void> {
  const existing = await Effect.runPromise(
    store.getCallRecord(input.callId).pipe(Effect.catch(() => Effect.succeed(undefined))),
  );
  const now = Date.now();
  const status = input.status ?? existing?.status ?? "CallLive";
  await Effect.runPromise(
    store
      .upsertCallRecord({
        callId: input.callId,
        idempotencyKey:
          existing?.idempotencyKey ??
          sha256Hex(`${input.callId}:${input.destination}:${input.mode}`).slice(0, 24),
        destination: existing?.destination || input.destination,
        voiceId: existing?.voiceId || input.voiceId,
        mode: existing?.mode ?? input.mode,
        status,
        objective: input.objective || existing?.objective || `${input.mode} call`,
        systemPrompt: existing?.systemPrompt ?? "",
        transport: input.transport || existing?.transport || "carrier",
        remoteCallId: input.remoteCallId ?? existing?.remoteCallId ?? "",
        recordRequested: existing?.recordRequested ?? false,
        recordingConsent: existing?.recordingConsent ?? "ConsentNone",
        recordingSaved: existing?.recordingSaved ?? false,
        recordingPath: existing?.recordingPath ?? "",
        audioRouteLeased: existing?.audioRouteLeased ?? false,
        needsHangup: input.ended ? false : (existing?.needsHangup ?? false),
        turnCount: input.turnCount ?? existing?.turnCount ?? 0,
        outcome: input.outcome ?? existing?.outcome ?? "",
        metadataJson: existing?.metadataJson ?? "{}",
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        endedAt: input.ended || Call.isTerminalCall(status) ? (existing?.endedAt ?? now) : existing?.endedAt,
      })
      .pipe(Effect.catch(() => Effect.void)),
  );
}

export async function recordCallTrouble(store: BlueboxStoreHandle, callId: string, error: unknown): Promise<string> {
  const text = `Bluebox could not answer: ${scrubSecrets(toErrorMessage(error)).text}`;
  await Effect.runPromise(
    store.recordCallTurn({ callId, speaker: "TurnSystem", text }).pipe(Effect.catch(() => Effect.void)),
  );
  return text;
}

export async function waitForShutdownSignal(
  watchStdinEof = false,
  abortSignal?: AbortSignal,
): Promise<void> {
  if (abortSignal?.aborted) {
    return;
  }
  if (watchStdinEof && (process.stdin.readableEnded || process.stdin.destroyed)) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      process.off("SIGINT", done);
      process.off("SIGTERM", done);
      if (watchStdinEof) {
        process.stdin.off("end", done);
        process.stdin.off("close", done);
      }
      if (abortSignal) {
        abortSignal.removeEventListener("abort", done);
      }
      resolve();
    };
    process.on("SIGINT", done);
    process.on("SIGTERM", done);
    if (watchStdinEof) {
      process.stdin.on("end", done);
      process.stdin.on("close", done);
      process.stdin.resume();
    }
    if (abortSignal) {
      abortSignal.addEventListener("abort", done, { once: true });
    }
  });
}
