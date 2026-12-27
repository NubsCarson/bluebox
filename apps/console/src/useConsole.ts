import { Call, Pairing, Policy, Voice, toErrorMessage } from "@bluebox/core";
import { Effect, Stream, SubscriptionRef, type ManagedRuntime } from "effect";
import { useMemo, useSyncExternalStore } from "react";
import { consoleHeaders } from "./consoleKey.ts";
import {
  ConsoleMetaStore,
  createConsoleRuntime,
  dispatchConsoleAction,
  readSnapshot,
  type ConsoleActionRequest,
  type ConsoleServices,
  type ConsoleSnapshot,
  type IssuedToken,
} from "./runtime.vibe";

type ConsoleRuntime = ManagedRuntime.ManagedRuntime<ConsoleServices, never>;
export type ConsoleConnectionState = "connecting" | "live" | "locked" | "disconnected";

export interface VoiceAuditionState {
  readonly status: "idle" | "loading" | "playing" | "disconnected" | "error";
  readonly voiceId: string;
  readonly message: string;
}

interface ConsoleStoreState {
  readonly snapshot: ConsoleSnapshot;
  readonly connectionState: ConsoleConnectionState;
  readonly audition: VoiceAuditionState;
  readonly actionError: string;
  readonly issuedToken: IssuedToken | undefined;
}

interface ConsoleStore {
  readonly get: () => ConsoleStoreState;
  readonly dispatch: (request: ConsoleActionRequest) => void;
  readonly auditionVoice: (voiceId: string, transcript: string) => void;
  readonly cloneVoice: (sample: VoiceSample) => void;
  readonly hideIssuedToken: () => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export interface VoiceSample {
  readonly clip: File;
  readonly name: string;
  readonly language: string;
  readonly access: Voice.VoiceAccess;
}

const IDLE_AUDITION: VoiceAuditionState = { status: "idle", voiceId: "", message: "" };
const SNAPSHOT_TIMEOUT_MS = 8_000;
const ACTION_TIMEOUT_MS = 15_000;
const KILL_SWITCH_TIMEOUT_MS = 8_000;
const AUDITION_TIMEOUT_MS = 20_000;
const CLONE_TIMEOUT_MS = 120_000;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isLiveConsoleSnapshot(value: unknown): value is ConsoleSnapshot {
  if (!isRecord(value) || value.mode !== "live" || typeof value.version !== "string") return false;
  if (value.dataDir !== undefined && typeof value.dataDir !== "string") return false;
  if (value.baseUrl !== undefined && !isSafeHttpUrl(value.baseUrl)) return false;

  const { voice, policy, call, pairing, metadata } = value;
  if (!isRecord(voice) || typeof voice.daemonStatus !== "string" || !Array.isArray(voice.voices)) return false;
  if (
    !isRecord(policy) ||
    typeof policy.posture !== "string" ||
    typeof policy.killSwitch !== "boolean" ||
    typeof policy.requireDisclosure !== "boolean" ||
    !Array.isArray(policy.allowlist) ||
    !Array.isArray(policy.auditLog) ||
    !Array.isArray(policy.configuredSecretIds)
  ) {
    return false;
  }
  if (!isRecord(call) || typeof call.audioLeaseOwner !== "string" || !Array.isArray(call.calls)) return false;
  if (
    !isRecord(pairing) ||
    typeof pairing.clock !== "number" ||
    !Array.isArray(pairing.sessions) ||
    !Array.isArray(pairing.tokens)
  ) {
    return false;
  }
  if (
    !isRecord(metadata) ||
    !Array.isArray(metadata.engines) ||
    !Array.isArray(metadata.awaitingReplyCallIds) ||
    !Array.isArray(metadata.auditEvents) ||
    typeof metadata.lastNotice !== "string" ||
    !isRecord(metadata.transcripts) ||
    !isRecord(metadata.integrations)
  ) {
    return false;
  }
  return true;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (isRecord(payload)) {
    if (typeof payload.message === "string" && payload.message.trim() !== "") {
      return payload.message.trim();
    }
    if (typeof payload.error === "string" && payload.error.trim() !== "") {
      return payload.error.trim();
    }
  }
  return fallback;
}

function combineSignalWithTimeout(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal | undefined {
  if (typeof AbortSignal === "undefined" || typeof AbortSignal.timeout !== "function") {
    return signal;
  }
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (signal === undefined) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  return signal;
}

function canProbeLiveDaemon(): boolean {
  if (typeof fetch !== "function" || typeof window === "undefined") return false;
  const protocol = window.location?.protocol;
  return protocol === "http:" || protocol === "https:";
}

async function postLiveAction(
  request: ConsoleActionRequest,
  signal?: AbortSignal,
): Promise<{ readonly ok: true; readonly snapshot: ConsoleSnapshot } | { readonly ok: false; readonly error: string }> {
  const timeoutMs = request.action === "engageKillSwitch" ? KILL_SWITCH_TIMEOUT_MS : ACTION_TIMEOUT_MS;
  const response = await fetch("/api/console/action", {
    method: "POST",
    headers: { "content-type": "application/json", ...consoleHeaders() },
    body: JSON.stringify(request),
    signal: combineSignalWithTimeout(signal, timeoutMs),
  });
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    return {
      ok: false,
      error: extractErrorMessage(body, `Action ${request.action} failed (HTTP ${String(response.status)})`),
    };
  }
  if (!isLiveConsoleSnapshot(body)) {
    return {
      ok: false,
      error: `Action ${request.action} returned an invalid console snapshot.`,
    };
  }
  return { ok: true, snapshot: body };
}

async function fetchTtsAuditionBlob(voiceId: string, transcript: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch("/tts/bytes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model_id: "paradee-8m",
      transcript,
      voice: { mode: "id", id: voiceId },
      output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 24000 },
    }),
    signal: combineSignalWithTimeout(signal, AUDITION_TIMEOUT_MS),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as unknown;
    throw new Error(extractErrorMessage(payload, `TTS returned HTTP ${String(response.status)}`));
  }
  return await response.blob();
}

async function postVoiceSample(sample: VoiceSample, signal: AbortSignal): Promise<ConsoleSnapshot> {
  const form = new FormData();
  form.set("clip", sample.clip);
  form.set("name", sample.name);
  form.set("language", sample.language);
  form.set("access", sample.access === "VoicePublic" ? "public" : "private");
  form.set("speaker_consent", "true");
  const response = await fetch("/voices/clone", {
    method: "POST",
    body: form,
    signal: combineSignalWithTimeout(signal, CLONE_TIMEOUT_MS),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as unknown;
    throw new Error(extractErrorMessage(payload, `The voice was not cloned (HTTP ${String(response.status)})`));
  }
  const snapshot = await fetchLiveSnapshot(signal);
  if (typeof snapshot === "string") {
    throw new Error("The voice was cloned, but the Control Panel lost its connection.");
  }
  return snapshot;
}

async function fetchLiveSnapshot(signal?: AbortSignal): Promise<ConsoleSnapshot | "locked" | "disconnected"> {
  const response = await fetch("/api/console/snapshot", {
    headers: { accept: "application/json", ...consoleHeaders() },
    signal: combineSignalWithTimeout(signal, SNAPSHOT_TIMEOUT_MS),
  });
  if (response.status === 401) return "locked";
  const payload = response.ok ? ((await response.json().catch(() => null)) as unknown) : null;
  return isLiveConsoleSnapshot(payload) ? payload : "disconnected";
}

const watchLocalChanges = Effect.gen(function* () {
  const voiceMachine = yield* Voice.Machine;
  const policyMachine = yield* Policy.Machine;
  const callMachine = yield* Call.Machine;
  const pairingMachine = yield* Pairing.Machine;
  const metaStore = yield* ConsoleMetaStore;
  return Stream.mergeAll(
    [
      Stream.map(voiceMachine.changes, () => undefined),
      Stream.map(policyMachine.changes, () => undefined),
      Stream.map(callMachine.changes, () => undefined),
      Stream.map(pairingMachine.changes, () => undefined),
      Stream.map(SubscriptionRef.changes(metaStore.ref), () => undefined),
    ],
    { concurrency: "unbounded" },
  );
});

const stores = new WeakMap<ConsoleRuntime, ConsoleStore>();

function isSameStoreState(prev: ConsoleStoreState, next: ConsoleStoreState): boolean {
  return (
    prev.connectionState === next.connectionState &&
    prev.actionError === next.actionError &&
    prev.issuedToken === next.issuedToken &&
    Object.is(prev.audition, next.audition) &&
    prev.snapshot.mode === next.snapshot.mode &&
    prev.snapshot.dataDir === next.snapshot.dataDir &&
    prev.snapshot.baseUrl === next.snapshot.baseUrl &&
    Object.is(prev.snapshot.voice, next.snapshot.voice) &&
    Object.is(prev.snapshot.policy, next.snapshot.policy) &&
    Object.is(prev.snapshot.call, next.snapshot.call) &&
    Object.is(prev.snapshot.pairing, next.snapshot.pairing) &&
    Object.is(prev.snapshot.metadata, next.snapshot.metadata)
  );
}

function createAudioPlayer() {
  let currentAudio: HTMLAudioElement | null = null;
  let currentAudioUrl: string | null = null;

  const release = () => {
    if (currentAudio !== null) {
      const prev = currentAudio;
      currentAudio = null;
      prev.onended = null;
      prev.onerror = null;
      prev.pause();
      prev.removeAttribute("src");
    }
    if (currentAudioUrl !== null && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
  };

  const playBlob = (
    blob: Blob,
    voiceId: string,
    isCurrent: () => boolean,
    onUpdate: (audition: VoiceAuditionState) => void,
  ) => {
    if (typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") {
      onUpdate({ status: "playing", voiceId, message: `Received ${String(blob.size)} bytes from /tts/bytes` });
      return;
    }
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    currentAudioUrl = url;
    audio.onended = () => {
      if (isCurrent() && currentAudio === audio) {
        release();
        onUpdate(IDLE_AUDITION);
      }
    };
    audio.onerror = () => {
      if (isCurrent() && currentAudio === audio) {
        release();
        onUpdate({ status: "error", voiceId, message: "Browser could not decode audition audio." });
      }
    };
    onUpdate({ status: "playing", voiceId, message: `Playing ${voiceId} (${String(blob.size)} bytes)` });
    void audio.play().catch((cause: unknown) => {
      if (!isCurrent()) return;
      release();
      onUpdate({ status: "error", voiceId, message: toErrorMessage(cause) });
    });
  };

  return { release, playBlob };
}

function storeFor(runtime: ConsoleRuntime): ConsoleStore {
  const existing = stores.get(runtime);
  if (existing) return existing;

  const probeEnabled = canProbeLiveDaemon();
  let state: ConsoleStoreState = {
    snapshot: runtime.runSync(readSnapshot()),
    connectionState: probeEnabled ? "connecting" : "disconnected",
    audition: IDLE_AUDITION,
    actionError: "",
    issuedToken: undefined,
  };
  let liveMode = false;
  let auditionSeq = 0;
  let stopAudition: (() => void) | undefined;
  let dispatchGen = 0;
  let drainingQueue = false;
  const actionQueue: ConsoleActionRequest[] = [];
  let stopDrain: (() => void) | undefined;
  const audioPlayer = createAudioPlayer();
  const listeners = new Set<() => void>();
  let active: object | undefined;
  let stop: (() => void) | undefined;

  const cancelAudition = () => {
    auditionSeq += 1;
    stopAudition?.();
    stopAudition = undefined;
    audioPlayer.release();
  };

  const emit = (next: ConsoleStoreState) => {
    if (isSameStoreState(state, next)) return;
    state = next;
    for (const listener of listeners) {
      listener();
    }
  };

  const publishLocal = () => {
    if (!liveMode) {
      emit({
        ...state,
        actionError: "",
        snapshot: runtime.runSync(readSnapshot()),
      });
    }
  };

  const drainLiveActionQueue = (gen: number) => {
    const program = Effect.gen(function* () {
      while (actionQueue.length > 0 && gen === dispatchGen) {
        const nextRequest = actionQueue.shift();
        if (nextRequest === undefined) break;
        const outcome = yield* Effect.tryPromise({
          try: (signal) => postLiveAction(nextRequest, signal),
          catch: (cause) => toErrorMessage(cause),
        }).pipe(Effect.catch((error) => Effect.succeed({ ok: false as const, error })));

        if (gen !== dispatchGen) return;
        if (outcome.ok) {
          emit({
            ...state,
            snapshot: outcome.snapshot,
            connectionState: "live",
            actionError: "",
            issuedToken: outcome.snapshot.issuedToken ?? state.issuedToken,
          });
        } else {
          emit({
            ...state,
            actionError: outcome.error,
            snapshot: {
              ...state.snapshot,
              metadata: { ...state.snapshot.metadata, lastNotice: outcome.error },
            },
          });
        }
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          if (gen === dispatchGen) {
            drainingQueue = false;
            stopDrain = undefined;
          }
        }),
      ),
    );
    const fiber = runtime.runFork(program);
    stopDrain = () => {
      fiber.interruptUnsafe();
    };
  };

  const dispatch = (request: ConsoleActionRequest) => {
    if (!liveMode) {
      runtime.runSync(dispatchConsoleAction(request));
      publishLocal();
      return;
    }
    if (request.action === "engageKillSwitch") {
      dispatchGen += 1;
      stopDrain?.();
      stopDrain = undefined;
      actionQueue.length = 0;
      actionQueue.push(request);
      drainingQueue = true;
      drainLiveActionQueue(dispatchGen);
      return;
    }
    actionQueue.push(request);
    if (!drainingQueue) {
      drainingQueue = true;
      drainLiveActionQueue(dispatchGen);
    }
  };

  const auditionVoice = (voiceId: string, transcriptRaw: string) => {
    const transcript = transcriptRaw.trim() || "Bluebox local voice check.";
    cancelAudition();
    const mySeq = auditionSeq;

    if (!liveMode) {
      emit({
        ...state,
        audition: {
          status: "disconnected",
          voiceId,
          message: "Live daemon offline — run `bluebox serve` to audition audio via POST /tts/bytes.",
        },
      });
      return;
    }

    emit({
      ...state,
      audition: { status: "loading", voiceId, message: `Synthesizing ${voiceId}…` },
    });

    const fiber = runtime.runFork(
      Effect.tryPromise({
        try: (signal) => fetchTtsAuditionBlob(voiceId, transcript, signal),
        catch: (cause) => toErrorMessage(cause),
      }).pipe(
        Effect.match({
          onFailure: (message) => {
            if (mySeq !== auditionSeq) return;
            emit({ ...state, audition: { status: "error", voiceId, message } });
          },
          onSuccess: (blob) => {
            if (mySeq !== auditionSeq) return;
            audioPlayer.playBlob(blob, voiceId, () => mySeq === auditionSeq, (audition) => {
              emit({ ...state, audition });
            });
          },
        }),
        Effect.ensuring(
          Effect.sync(() => {
            if (mySeq === auditionSeq) {
              stopAudition = undefined;
            }
          }),
        ),
      ),
    );
    stopAudition = () => {
      fiber.interruptUnsafe();
    };
  };

  const cloneVoice = (sample: VoiceSample) => {
    runtime.runFork(
      Effect.tryPromise({
        try: (signal) => postVoiceSample(sample, signal),
        catch: (cause) => toErrorMessage(cause),
      }).pipe(
        Effect.match({
          onFailure: (actionError) => emit({ ...state, actionError }),
          onSuccess: (snapshot) => emit({ ...state, snapshot, actionError: "" }),
        }),
      ),
    );
  };

  const store: ConsoleStore = {
    get: () => state,
    dispatch,
    auditionVoice,
    cloneVoice,
    hideIssuedToken: () => emit({ ...state, issuedToken: undefined }),
    subscribe: (listener) => {
      listeners.add(listener);
      if (!active) {
        const token = {};
        active = token;
        const watchProgram = Effect.gen(function* () {
          if (probeEnabled) {
            const probed = yield* Effect.tryPromise({
              try: (signal) => fetchLiveSnapshot(signal),
              catch: () => null,
            }).pipe(Effect.orElseSucceed(() => "disconnected" as const));
            if (active === token && typeof probed !== "string") {
              liveMode = true;
              emit({ ...state, snapshot: probed, connectionState: "live", actionError: "" });
              return;
            }
            if (active === token && typeof probed === "string") {
              liveMode = false;
              emit({ ...state, connectionState: probed });
            }
          }
          const merged = yield* watchLocalChanges;
          yield* Stream.runForEach(merged, () =>
            Effect.sync(() => {
              if (active === token) publishLocal();
            }),
          );
        });
        const fiber = runtime.runFork(watchProgram);
        stop = () => {
          fiber.interruptUnsafe();
        };
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          active = undefined;
          liveMode = false;
          stop?.();
          stop = undefined;
          dispatchGen += 1;
          actionQueue.length = 0;
          drainingQueue = false;
          stopDrain?.();
          stopDrain = undefined;
          cancelAudition();
        }
      };
    },
  };

  stores.set(runtime, store);
  return store;
}

let defaultConsoleRuntime: ConsoleRuntime | undefined;

function getDefaultConsoleRuntime(): ConsoleRuntime {
  defaultConsoleRuntime ??= createConsoleRuntime();
  return defaultConsoleRuntime;
}

export interface ConsoleActions {
  readonly setPosture: (nextPosture: Policy.SafetyPosture) => void;
  readonly engageKillSwitch: () => void;
  readonly clearKillSwitch: () => void;
  readonly setRequireDisclosure: (required: boolean) => void;
  readonly addAllowlistNumber: (destination: string) => void;
  readonly removeAllowlistNumber: (destination: string) => void;
  readonly prepareCall: (input: {
    readonly destination: string;
    readonly voiceId: string;
    readonly mode: Call.CallMode;
  }) => void;
  readonly approveAndDial: (callId: string) => void;
  readonly sendRelayReply: (callId: string, text: string) => void;
  readonly simulateCallerTurn: (callId: string, text: string) => void;
  readonly completeCall: (callId: string) => void;
  readonly killCall: (callId: string) => void;
  readonly setDaemonStatus: (nextStatus: Voice.DaemonStatus) => void;
  readonly cloneVoice: (sample: VoiceSample) => void;
  readonly hideIssuedToken: () => void;
  readonly deleteVoice: (voiceId: string) => void;
  readonly auditionVoice: (voiceId: string, transcript: string) => void;
  readonly startPairing: (clientName: string) => void;
  readonly approvePairing: (sessionId: string) => void;
  readonly collectPairing: (sessionId: string) => void;
  readonly revokePairing: (sessionId: string) => void;
  readonly revokeToken: (tokenId: string) => void;
}

export function useConsole(runtime?: ConsoleRuntime): {
  readonly snapshot: ConsoleSnapshot;
  readonly connectionState: ConsoleConnectionState;
  readonly audition: VoiceAuditionState;
  readonly actionError: string;
  readonly issuedToken: IssuedToken | undefined;
  readonly actions: ConsoleActions;
} {
  const store = storeFor(runtime ?? getDefaultConsoleRuntime());
  const storeState = useSyncExternalStore(store.subscribe, store.get, store.get);

  const actions = useMemo<ConsoleActions>(
    () => ({
      setPosture: (nextPosture) => store.dispatch({ action: "setPosture", payload: { nextPosture } }),
      engageKillSwitch: () => store.dispatch({ action: "engageKillSwitch" }),
      clearKillSwitch: () => store.dispatch({ action: "clearKillSwitch" }),
      setRequireDisclosure: (required) => store.dispatch({ action: "setRequireDisclosure", payload: { required } }),
      addAllowlistNumber: (destination) => store.dispatch({ action: "addAllowlistNumber", payload: { destination } }),
      removeAllowlistNumber: (destination) =>
        store.dispatch({ action: "removeAllowlistNumber", payload: { destination } }),
      prepareCall: (payload) => store.dispatch({ action: "prepareCall", payload }),
      approveAndDial: (callId) => store.dispatch({ action: "approveAndDial", payload: { callId } }),
      sendRelayReply: (callId, text) => store.dispatch({ action: "sendRelayReply", payload: { callId, text } }),
      simulateCallerTurn: (callId, text) => store.dispatch({ action: "simulateCallerTurn", payload: { callId, text } }),
      completeCall: (callId) => store.dispatch({ action: "completeCall", payload: { callId } }),
      killCall: (callId) => store.dispatch({ action: "killCall", payload: { callId } }),
      setDaemonStatus: (nextStatus) => store.dispatch({ action: "setDaemonStatus", payload: { nextStatus } }),
      cloneVoice: store.cloneVoice,
      hideIssuedToken: store.hideIssuedToken,
      deleteVoice: (voiceId) => store.dispatch({ action: "deleteVoice", payload: { voiceId } }),
      auditionVoice: store.auditionVoice,
      startPairing: (clientName) => store.dispatch({ action: "startPairing", payload: { clientName } }),
      approvePairing: (sessionId) => store.dispatch({ action: "approvePairing", payload: { sessionId } }),
      collectPairing: (sessionId) => store.dispatch({ action: "collectPairing", payload: { sessionId } }),
      revokePairing: (sessionId) => store.dispatch({ action: "revokePairing", payload: { sessionId } }),
      revokeToken: (tokenId) => store.dispatch({ action: "revokeToken", payload: { tokenId } }),
    }),
    [store],
  );

  return {
    snapshot: storeState.snapshot,
    connectionState: storeState.connectionState,
    audition: storeState.audition,
    actionError: storeState.actionError,
    issuedToken: storeState.issuedToken,
    actions,
  };
}
