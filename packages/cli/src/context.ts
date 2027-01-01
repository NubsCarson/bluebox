import {
  Call,
  Policy,
  scrubSecrets,
  sha256Hex,
  toErrorMessage,
} from "@bluebox/core";
import {
  askToDial,
  createCarrierTransport,
  createHandsFreeTransport,
  createMacContinuityTransport,
  createRehearsalTransport,
  createVoiceClientBridge,
  openBlueboxStore,
  spendApproval,
  untilCallIsTooLong,
  untilCallStop,
  type ApprovalDesk,
  type ApprovalSubject,
  type BlueboxStoreHandle,
  type CallStopSignal,
  type CallTransport,
  type PersonApproval,
} from "@bluebox/phone";
import {
  DEFAULT_VOICE_DAEMON_HOST,
  DEFAULT_VOICE_DAEMON_PORT,
  createVoiceClient,
  resolveDataDir,
  type VoiceClient,
} from "@bluebox/voice";
import { Duration, Effect, Fiber } from "effect";
import path from "node:path";
import { runBlueboxHelper } from "./commands/setup.ts";

export { resolveDataDir };

export const GENERAL_CALL_TASK = "Hold a natural, helpful phone conversation via Bluebox.";
export const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
export const LONGEST_GOODBYE_MS = 45_000;
const LONGEST_CALL = `${String(Call.longestCallMinutes)} minutes`;
export const TOO_LONG_GOODBYE = `I have to hang up now, because this call has reached its limit of ${LONGEST_CALL}. Goodbye.`;
export const TOO_LONG_MESSAGE = `This call has lasted ${LONGEST_CALL}, the longest a call can last. Bluebox says goodbye and hangs up.`;
export const TOO_LONG_OUTCOME = `ended by Bluebox after ${LONGEST_CALL}, the longest a call can last`;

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
      phoneUi: (args) => runBlueboxHelper(dataDir, args),
    }),
    Carrier: createCarrierTransport({ voiceBridge }),
    HandsFree: createHandsFreeTransport({ voiceBridge }),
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

export function explainLiveDialDenial(policy: Policy.PolicyState, destination: string): string | undefined {
  if (policy.killSwitch) return "Kill switch is engaged. To call again, a person turns it off with: pnpm bluebox policy resume";
  if (policy.posture === "LocalSafe") {
    return 'Posture is LocalSafe (switch to Supervised or LiveAutonomous via "pnpm bluebox policy posture Supervised").';
  }
  if (!policy.allowlist.includes(destination)) {
    return `Destination ${destination} is not allowlisted (run "pnpm bluebox allowlist add ${destination}").`;
  }
  return undefined;
}

export async function switchPosture(
  store: BlueboxStoreHandle,
  approvals: ApprovalDesk,
  nextPosture: Policy.SafetyPosture,
): Promise<{ readonly ok: true; readonly policy: Policy.PolicyState } | { readonly ok: false; readonly reason: string }> {
  const policy = await Effect.runPromise(store.policyMachine.get());
  if (policy.posture === nextPosture) return { ok: true, policy };
  let humanConfirmed = false;
  if (!Policy.canSetPosture(policy, nextPosture, false)) {
    const subject = { action: "autonomous" as const, destination: "", text: "", picked: policy.allowlist };
    const answer = await Effect.runPromise(approvals.request(subject));
    if (!answer.approved) return { ok: false, reason: answer.detail };
    humanConfirmed = spendApproval(answer.approval, subject);
    if (!humanConfirmed) return { ok: false, reason: "Stop was pressed after this was asked." };
    const { allowlist } = await Effect.runPromise(store.policyMachine.get());
    if (allowlist.join() !== policy.allowlist.join()) return { ok: false, reason: "The saved numbers changed after this was asked. Try again." };
  }
  return { ok: true, policy: await Effect.runPromise(store.policyMachine.send({ type: "setPosture", nextPosture, humanConfirmed })) };
}

export async function recordDialWithoutYes(store: BlueboxStoreHandle, destination: string): Promise<Policy.PolicyState> {
  const policy = await Effect.runPromise(store.policyMachine.get());
  const goesOutAlone = Policy.liveDialPermitted(policy.posture, policy.killSwitch, policy.allowlist, destination, false);
  if (goesOutAlone || !Policy.canEvaluateDial(policy, destination, false)) return policy;
  return Effect.runPromise(store.policyMachine.send({ type: "evaluateDial", destination, humanConfirmed: false }));
}

export async function approveLiveDial(
  store: BlueboxStoreHandle,
  approvals: ApprovalDesk,
  subject: ApprovalSubject,
  unchanged: () => boolean = () => true,
): Promise<
  | { readonly allowed: true; readonly approval: PersonApproval }
  | { readonly allowed: false; readonly reason: string }
> {
  const decision = await Effect.runPromise(
    askToDial({
      policyMachine: store.policyMachine,
      ask: (asked) => approvals.request(asked),
      subject,
      unchanged: () => Effect.sync(unchanged),
    }),
  );
  if (decision.allowed) return decision;
  return {
    allowed: false,
    reason: explainLiveDialDenial(decision.policy, subject.destination) ?? decision.detail,
  };
}

export function watchCallStop(
  store: BlueboxStoreHandle,
  callId: () => string,
  onStop: (signal: CallStopSignal) => void,
  tooLong: { readonly sayGoodbye: () => void; readonly hangUp: () => void },
): () => void {
  let watching = true;
  const lengthFiber = Effect.runFork(
    Effect.gen(function* () {
      yield* untilCallIsTooLong();
      tooLong.sayGoodbye();
      yield* Effect.sleep(Duration.millis(LONGEST_GOODBYE_MS));
      tooLong.hangUp();
    }),
  );
  const stopFiber = Effect.runFork(
    untilCallStop(store, callId).pipe(
      Effect.matchCause({
        onFailure: () => {
          if (watching) onStop({ reason: "the stop switch could not be read", hungUpByHand: false });
        },
        onSuccess: (signal) => {
          if (watching) onStop(signal);
        },
      }),
    ),
  );
  return () => {
    watching = false;
    void Effect.runPromise(Fiber.interruptAll([stopFiber, lengthFiber]));
  };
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
  const starting = status === "CallLive" && input.ended !== true;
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
        outcome: input.outcome ?? (starting ? "" : (existing?.outcome ?? "")),
        metadataJson: starting ? JSON.stringify({ ownerPid: process.pid }) : (existing?.metadataJson ?? "{}"),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        endedAt: starting ? undefined : (existing?.endedAt ?? now),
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

export async function endLiveCallRecord(
  store: BlueboxStoreHandle,
  input: Parameters<typeof ensureLiveCallRecord>[1] & { readonly outcome: string; readonly unconfirmed: boolean },
): Promise<void> {
  if (!input.unconfirmed) {
    await ensureLiveCallRecord(store, { ...input, ended: true });
    return;
  }
  const record = await Effect.runPromise(
    store.getCallRecord(input.callId).pipe(Effect.catch(() => Effect.succeed(undefined))),
  );
  if (record?.outcome === "hung-up-by-hand") {
    await ensureLiveCallRecord(store, {
      ...input,
      status: "CallKilled",
      outcome: "a person confirmed that the call is over",
      ended: true,
    });
    return;
  }
  await Effect.runPromise(
    store.markCallUnconfirmed(input.callId, input.outcome).pipe(Effect.catch(() => Effect.void)),
  );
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
      for (const name of STOP_SIGNALS) process.off(name, done);
      if (watchStdinEof) {
        process.stdin.off("end", done);
        process.stdin.off("close", done);
      }
      if (abortSignal) {
        abortSignal.removeEventListener("abort", done);
      }
      resolve();
    };
    for (const name of STOP_SIGNALS) process.on(name, done);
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
