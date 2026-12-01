import { Call, Pairing, Policy, Voice, toErrorMessage } from "@bluebox/core";
import { Effect, Stream, SubscriptionRef, type ManagedRuntime } from "effect";
import { useMemo, useSyncExternalStore } from "react";
import {
  ConsoleMetaStore,
  createConsoleRuntime,
  dispatchConsoleAction,
  readSnapshot,
  type ConsoleActionRequest,
  type ConsoleServices,
  type ConsoleSnapshot,
} from "./runtime.vibe";

type ConsoleRuntime = ManagedRuntime.ManagedRuntime<ConsoleServices, never>;
export type ConsoleConnectionState = "connecting" | "live" | "disconnected";
export type ThemeMode = "light" | "dark";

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
}

interface ConsoleStore {
  readonly get: () => ConsoleStoreState;
  readonly dispatch: (request: ConsoleActionRequest) => void;
  readonly auditionVoice: (voiceId: string, transcript: string) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

const IDLE_AUDITION: VoiceAuditionState = { status: "idle", voiceId: "", message: "" };

function isLiveConsoleSnapshot(value: unknown): value is ConsoleSnapshot {
  if (typeof value !== "object" || value === null) return false;
  return (
    "mode" in value &&
    value.mode === "live" &&
    "voice" in value &&
    "policy" in value &&
    "call" in value &&
    "pairing" in value &&
    "metadata" in value &&
    "version" in value
  );
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string") {
    return payload.error;
  }
  return fallback;
}

function canProbeLiveDaemon(): boolean {
  if (typeof fetch !== "function" || typeof window === "undefined") return false;
  const protocol = window.location?.protocol;
  return protocol === "http:" || protocol === "https:";
}

async function postLiveAction(
  request: ConsoleActionRequest,
): Promise<{ readonly ok: true; readonly snapshot: ConsoleSnapshot } | { readonly ok: false; readonly error: string }> {
  const response = await fetch("/api/console/action", {
    method: "POST",
    headers: { "content-type": "application/json", "X-Bluebox-Console": "1" },
    body: JSON.stringify(request),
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

async function fetchTtsAuditionBlob(voiceId: string, transcript: string): Promise<Blob> {
  const response = await fetch("/tts/bytes", {
    method: "POST",
    headers: { "content-type": "application/json", "X-Bluebox-Console": "1" },
    body: JSON.stringify({
      model_id: "sonic-2",
      transcript,
      voice: { mode: "id", id: voiceId },
      output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 24000 },
    }),
  });
  if (!response.ok) {
    throw new Error(`TTS returned HTTP ${String(response.status)}`);
  }
  return await response.blob();
}

async function fetchLiveSnapshot(): Promise<ConsoleSnapshot | null> {
  const response = await fetch("/api/console/snapshot", {
    headers: { accept: "application/json" },
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as unknown;
  return isLiveConsoleSnapshot(payload) ? payload : null;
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

function storeFor(runtime: ConsoleRuntime): ConsoleStore {
  const existing = stores.get(runtime);
  if (existing) return existing;

  const probeEnabled = canProbeLiveDaemon();
  let state: ConsoleStoreState = {
    snapshot: runtime.runSync(readSnapshot()),
    connectionState: probeEnabled ? "connecting" : "disconnected",
    audition: IDLE_AUDITION,
    actionError: "",
  };
  let liveMode = false;
  let auditionSeq = 0;
  let dispatchGen = 0;
  let drainingQueue = false;
  const actionQueue: ConsoleActionRequest[] = [];
  let stopDrain: (() => void) | undefined;
  let currentAudio: HTMLAudioElement | null = null;
  let currentAudioUrl: string | null = null;
  const listeners = new Set<() => void>();
  let active: object | undefined;
  let stop: (() => void) | undefined;

  const releaseAudio = () => {
    if (currentAudio !== null) {
      currentAudio.pause();
      currentAudio.src = "";
      currentAudio = null;
    }
    if (currentAudioUrl !== null && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
  };

  const emit = (next: ConsoleStoreState) => {
    if (
      state.connectionState === next.connectionState &&
      state.actionError === next.actionError &&
      Object.is(state.audition, next.audition) &&
      state.snapshot.mode === next.snapshot.mode &&
      state.snapshot.dataDir === next.snapshot.dataDir &&
      state.snapshot.baseUrl === next.snapshot.baseUrl &&
      Object.is(state.snapshot.voice, next.snapshot.voice) &&
      Object.is(state.snapshot.policy, next.snapshot.policy) &&
      Object.is(state.snapshot.call, next.snapshot.call) &&
      Object.is(state.snapshot.pairing, next.snapshot.pairing) &&
      Object.is(state.snapshot.metadata, next.snapshot.metadata)
    ) {
      return;
    }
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
          try: () => postLiveAction(nextRequest),
          catch: (cause) => toErrorMessage(cause),
        }).pipe(Effect.catch((error) => Effect.succeed({ ok: false as const, error })));

        if (gen !== dispatchGen) return;
        if (outcome.ok) {
          emit({ ...state, snapshot: outcome.snapshot, connectionState: "live", actionError: "" });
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
    actionQueue.push(request);
    if (!drainingQueue) {
      drainingQueue = true;
      drainLiveActionQueue(dispatchGen);
    }
  };

  const auditionVoice = (voiceId: string, transcriptRaw: string) => {
    const transcript = transcriptRaw.trim() || "Bluebox local voice check.";
    auditionSeq += 1;
    const mySeq = auditionSeq;
    releaseAudio();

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

    runtime.runFork(
      Effect.tryPromise({
        try: () => fetchTtsAuditionBlob(voiceId, transcript),
        catch: (cause) => toErrorMessage(cause),
      }).pipe(
        Effect.match({
          onFailure: (message) => {
            if (mySeq !== auditionSeq) return;
            emit({ ...state, audition: { status: "error", voiceId, message } });
          },
          onSuccess: (blob) => {
            if (mySeq !== auditionSeq) return;
            if (typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") {
              emit({
                ...state,
                audition: { status: "playing", voiceId, message: `Received ${String(blob.size)} bytes from /tts/bytes` },
              });
              return;
            }
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            currentAudio = audio;
            currentAudioUrl = url;
            audio.addEventListener("ended", () => {
              if (mySeq === auditionSeq) {
                releaseAudio();
                emit({ ...state, audition: IDLE_AUDITION });
              }
            });
            audio.addEventListener("error", () => {
              if (mySeq === auditionSeq) {
                releaseAudio();
                emit({
                  ...state,
                  audition: { status: "error", voiceId, message: "Browser could not decode audition audio." },
                });
              }
            });
            emit({
              ...state,
              audition: { status: "playing", voiceId, message: `Playing ${voiceId} (${String(blob.size)} bytes)` },
            });
            void audio.play().catch((cause: unknown) => {
              if (mySeq !== auditionSeq) return;
              releaseAudio();
              emit({ ...state, audition: { status: "error", voiceId, message: toErrorMessage(cause) } });
            });
          },
        }),
      ),
    );
  };

  const store: ConsoleStore = {
    get: () => state,
    dispatch,
    auditionVoice,
    subscribe: (listener) => {
      listeners.add(listener);
      if (!active) {
        const token = {};
        active = token;
        const watchProgram = Effect.gen(function* () {
          if (probeEnabled) {
            const probed = yield* Effect.tryPromise({
              try: fetchLiveSnapshot,
              catch: () => null,
            }).pipe(Effect.orElseSucceed(() => null));
            if (active === token && probed !== null) {
              liveMode = true;
              emit({ ...state, snapshot: probed, connectionState: "live", actionError: "" });
              return;
            }
            if (active === token) {
              emit({ ...state, connectionState: "disconnected" });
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
          stop?.();
          stop = undefined;
          dispatchGen += 1;
          actionQueue.length = 0;
          drainingQueue = false;
          stopDrain?.();
          stopDrain = undefined;
          releaseAudio();
        }
      };
    },
  };

  stores.set(runtime, store);
  return store;
}

const defaultConsoleRuntime: ConsoleRuntime = createConsoleRuntime();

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
    readonly recordRequested: boolean;
  }) => void;
  readonly approveAndDial: (callId: string) => void;
  readonly sendRelayReply: (callId: string, text: string) => void;
  readonly simulateCallerTurn: (callId: string, text: string) => void;
  readonly grantRecordingConsent: (callId: string) => void;
  readonly denyRecordingConsent: (callId: string) => void;
  readonly persistRecording: (callId: string) => void;
  readonly completeCall: (callId: string) => void;
  readonly killCall: (callId: string) => void;
  readonly setDaemonStatus: (nextStatus: Voice.DaemonStatus) => void;
  readonly cloneVoice: (input: {
    readonly name: string;
    readonly engine: Voice.VoiceEngineKind;
    readonly language: string;
    readonly access: Voice.VoiceAccess;
    readonly speakerConsent: boolean;
  }) => void;
  readonly deleteVoice: (voiceId: string) => void;
  readonly auditionVoice: (voiceId: string, transcript: string) => void;
  readonly startPairing: (clientName: string) => void;
  readonly approvePairing: (sessionId: string) => void;
  readonly collectPairing: (sessionId: string) => void;
  readonly revokePairing: (sessionId: string) => void;
  readonly revokeToken: (tokenId: string) => void;
}

export function useConsole(runtime: ConsoleRuntime = defaultConsoleRuntime): {
  readonly snapshot: ConsoleSnapshot;
  readonly connectionState: ConsoleConnectionState;
  readonly audition: VoiceAuditionState;
  readonly actionError: string;
  readonly actions: ConsoleActions;
} {
  const store = storeFor(runtime);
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
      grantRecordingConsent: (callId) => store.dispatch({ action: "grantRecordingConsent", payload: { callId } }),
      denyRecordingConsent: (callId) => store.dispatch({ action: "denyRecordingConsent", payload: { callId } }),
      persistRecording: (callId) => store.dispatch({ action: "persistRecording", payload: { callId } }),
      completeCall: (callId) => store.dispatch({ action: "completeCall", payload: { callId } }),
      killCall: (callId) => store.dispatch({ action: "killCall", payload: { callId } }),
      setDaemonStatus: (nextStatus) => store.dispatch({ action: "setDaemonStatus", payload: { nextStatus } }),
      cloneVoice: (payload) => store.dispatch({ action: "cloneVoice", payload }),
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
    actions,
  };
}

const themeListeners = new Set<() => void>();
let explicitTheme: ThemeMode | null = null;

function readDocumentTheme(): ThemeMode {
  if (explicitTheme !== null) return explicitTheme;
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    if (root.classList.contains("dark")) return "dark";
    if (root.classList.contains("light")) return "light";
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

function applyThemeToDocument(mode: ThemeMode): void {
  explicitTheme = mode;
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle("dark", mode === "dark");
    root.classList.toggle("light", mode === "light");
  }
  for (const listener of themeListeners) {
    listener();
  }
}

function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      if (explicitTheme === null) {
        for (const notify of themeListeners) notify();
      }
    };
    media.addEventListener("change", onMediaChange);
    return () => {
      themeListeners.delete(listener);
      media.removeEventListener("change", onMediaChange);
    };
  }
  return () => {
    themeListeners.delete(listener);
  };
}

function serverTheme(): ThemeMode {
  return "light";
}

export function useTheme(): {
  readonly theme: ThemeMode;
  readonly setTheme: (next: ThemeMode) => void;
  readonly toggleTheme: () => void;
} {
  const theme = useSyncExternalStore(subscribeTheme, readDocumentTheme, serverTheme);
  return {
    theme,
    setTheme: applyThemeToDocument,
    toggleTheme: () => applyThemeToDocument(theme === "dark" ? "light" : "dark"),
  };
}
