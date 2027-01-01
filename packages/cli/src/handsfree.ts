// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { createInterface } from "node:readline";
import { DEFAULT_VOICE_ID, normalizePhoneNumber } from "@bluebox/core";
import {
  HANDSFREE_STILL_ON_THE_LINE,
  NOT_APPROVED_MESSAGE,
  takeApprovalToDial,
  type ApprovalDesk,
  type ApprovalSubject,
  type BlueboxStoreHandle,
} from "@bluebox/phone";
import { decodeMulaw, encodeMulaw, resamplePcm16, type VoiceClient } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import { createAdbPhone, type AdbCallState, type AdbPhone } from "./adb-phone.ts";
import { chosenBrainUrl } from "./commands/brain.ts";
import {
  GENERAL_CALL_TASK,
  STOP_SIGNALS,
  TOO_LONG_GOODBYE,
  TOO_LONG_MESSAGE,
  TOO_LONG_OUTCOME,
  approveLiveDial,
  endLiveCallRecord,
  ensureLiveCallRecord,
  watchCallStop,
} from "./context.ts";
import {
  NO_BRIDGE_MESSAGE,
  bridgeCommand,
  parseBridgeEvent,
  readPhone,
  type BridgeCallState,
  type BridgeCommand,
  type BridgeEvent,
  type BridgeProgram,
  type SavedPhone,
} from "./handsfree-phone.ts";
import { createPhoneConversation, type PhoneConversation } from "./phone-line.ts";
import type { CallerRelay } from "./relay.ts";

const LINE_RATE = 8000;
const FRAME_MS = 20;
const PLAYOUT_LEAD_MS = 60;
const TICK_MS = 100;
const ADB_POLL_MS = 400;
const HANG_UP_AGAIN_MS = 1000;
const QUIT_WAIT_MS = process.platform === "win32" ? 8000 : 3000;
const KILL_WAIT_MS = 1000;
const LAST_WORDS_WAIT_MS = 500;
const SETTLE_MS = 300;
const LAST_LOOK_MS = 2000;
const ADB_END_KEY_MS = 2000;
const LONGEST_SOUND_BYTES = 256 * 1024;

export const NO_PHONE_MESSAGE =
  'No paired phone is chosen for calls yet. Pair a phone with this computer over Bluetooth and choose it on the Setup page of "bluebox console" first. Nothing was called.';
export const NO_BRIDGE_PROGRAM_MESSAGE = `${NO_BRIDGE_MESSAGE} Nothing was called.`;
export const CANNOT_DIAL_MESSAGE =
  'This phone does not let the computer place a call over Bluetooth, so nothing was called. An Android phone can be controlled over adb instead: connect it by USB, switch USB debugging on, and save the phone again with control "adb".';
export const PHONE_BUSY_MESSAGE = "The paired phone is on a call already. Nothing was called. End that call first.";
export const OTHER_CALL_MESSAGE =
  "Another call came up on the paired phone before the call Bluebox was placing, so Bluebox left the phone alone. Nothing was called.";
export const NEVER_REPORTED_MESSAGE =
  "The paired phone never showed the call, so Bluebox cannot tell whether it was placed. Check the phone.";
export const ENDED_BEFORE_ANSWER_MESSAGE = "The call ended before anybody answered.";
export const NO_SOUND_HINT = "On the phone, choose this computer as the sound device for calls, and try again.";

export interface HandsFreeLimits {
  readonly readyMs: number;
  readonly callStartMs: number;
  readonly answerMs: number;
  readonly soundMs: number;
  readonly silentBridgeMs: number;
  readonly endConfirmMs: number;
}

export const HANDSFREE_LIMITS: HandsFreeLimits = {
  readyMs: 20_000,
  callStartMs: 15_000,
  answerMs: 60_000,
  soundMs: 10_000,
  silentBridgeMs: 5000,
  endConfirmMs: 5000,
};

export interface HandsFreeCallOptions {
  readonly store: BlueboxStoreHandle;
  readonly voiceClient: VoiceClient;
  readonly relayHub?: CallerRelay;
  readonly dataDir: string;
  readonly phone?: SavedPhone;
  readonly toNumber: string;
  readonly voiceId?: string;
  readonly objective?: string;
  readonly approvals: ApprovalDesk;
  readonly picked?: readonly string[];
  readonly unchanged?: () => boolean;
  readonly claim?: (placedAs: string) => boolean;
  readonly llmUrl?: string;
  readonly llmModel?: string;
  readonly limits?: Partial<HandsFreeLimits>;
  readonly onEvent?: (line: string) => void;
}

export interface BridgeClient {
  readonly send: (command: BridgeCommand) => void;
  readonly isRunning: () => boolean;
  readonly exited: Promise<void>;
  readonly lastLog: () => string;
  readonly close: () => Promise<void>;
}

function makeSignal(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function sleep(ms: number): Promise<void> {
  return Effect.runPromise(Effect.sleep(Duration.millis(ms)));
}

async function waitUpTo(ms: number, ...signals: readonly Promise<unknown>[]): Promise<void> {
  const stop = new AbortController();
  const limit = Effect.runPromise(Effect.sleep(Duration.millis(Math.max(0, ms))), { signal: stop.signal }).catch(() => undefined);
  await Promise.race([limit, ...signals]);
  stop.abort();
}

export function pcmFromBase64(data: string): Int16Array {
  const bytes = Buffer.from(data, "base64");
  const samples = new Int16Array(bytes.length >> 1);
  for (let i = 0; i < samples.length; i += 1) samples[i] = bytes.readInt16LE(i * 2);
  return samples;
}

export function pcmToBase64(samples: Int16Array): string {
  const bytes = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i += 1) bytes.writeInt16LE(samples[i] ?? 0, i * 2);
  return bytes.toString("base64");
}

export function startBridge(
  program: BridgeProgram,
  phone: SavedPhone,
  handlers: {
    readonly onEvent: (event: BridgeEvent) => void;
    readonly onLog?: (line: string) => void;
  },
): BridgeClient {
  const child = spawn(
    program.command,
    [
      ...program.args,
      "run",
      "--phone",
      phone.address,
      ...(phone.audioDevice === undefined ? [] : ["--audio-device", phone.audioDevice]),
      ...(phone.control === "adb" ? ["--control", "none"] : []),
    ],
    { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
  );
  let running = true;
  let lastLog = "";
  const exited = makeSignal();
  const gone = (why?: string) => {
    if (why !== undefined && why !== "") lastLog = why;
    running = false;
    exited.resolve();
  };
  const streamsClosed = makeSignal();
  child.once("error", (failure) => gone(failure.message));
  child.once("close", () => {
    streamsClosed.resolve();
    gone();
  });
  child.once("exit", () => void waitUpTo(LAST_WORDS_WAIT_MS, streamsClosed.promise).then(() => gone()));
  child.stdin.on("error", () => undefined);
  createInterface({ input: child.stdout }).on("line", (line) => {
    const event = line.length > LONGEST_SOUND_BYTES ? undefined : parseBridgeEvent(line);
    if (event !== undefined) handlers.onEvent(event);
  });
  createInterface({ input: child.stderr }).on("line", (line) => {
    const said = line.trim();
    if (said === "" || said === lastLog) return;
    lastLog = said;
    handlers.onLog?.(said);
  });
  const send = (command: BridgeCommand) => {
    if (!running || child.stdin.destroyed || !child.stdin.writable) return;
    try {
      child.stdin.write(`${JSON.stringify(command)}\n`);
    } catch {
      return;
    }
  };
  return {
    send,
    isRunning: () => running && !child.stdin.destroyed && child.stdin.writable,
    exited: exited.promise,
    lastLog: () => lastLog,
    close: async () => {
      send({ cmd: "quit" });
      if (!child.stdin.destroyed) child.stdin.end();
      await waitUpTo(QUIT_WAIT_MS, exited.promise);
      if (!running) return;
      child.kill("SIGTERM");
      await waitUpTo(KILL_WAIT_MS, exited.promise);
      if (running) child.kill("SIGKILL");
    },
  };
}

function describeHandsFreeCall(options: HandsFreeCallOptions, destination: string, text: string): ApprovalSubject {
  const brainUrl = chosenBrainUrl(options.llmUrl);
  return {
    action: "call",
    destination,
    text,
    mode: "HandsFree",
    picked: [...(brainUrl === undefined ? [] : [`language model ${brainUrl}`]), ...(options.picked ?? [])],
  };
}

function sentence(text: string): string {
  const said = text.trim();
  return said === "" || /[.!?]$/.test(said) ? said : `${said}.`;
}

type Signal = ReturnType<typeof makeSignal>;

interface LineState {
  rate: number;
  canDial: boolean;
  busyBefore: boolean;
  dialedAt: number;
  dialedNumber: string;
  numberMatched: boolean;
  callSeen: boolean;
  rangAfterDial: boolean;
  call: BridgeCallState | "";
  bridgeSawCall: boolean;
  bridgeSaysActive: boolean;
  adbBlind: boolean;
  adbSeen: AdbCallState | undefined;
  activeAt: number;
  audioOpen: boolean;
  audioOpenedAfterDial: boolean;
  soundlessSince: number;
  heardBridgeAt: number;
  opened: boolean;
  ended: boolean;
  lineClosed: boolean;
  unconfirmed: boolean;
  lastError: string;
  fatal: boolean;
  failureMessage: string | undefined;
  voice: PhoneConversation | undefined;
}

interface PairedLine {
  readonly state: LineState;
  readonly bridge: BridgeClient;
  readonly adb: AdbPhone | undefined;
  readonly limits: HandsFreeLimits;
  readonly ready: Signal;
  readonly closed: Signal;
  readonly done: Signal;
  readonly log: (msg: string) => void;
  readonly cancelTurns: () => void;
}

function newLineState(): LineState {
  return {
    rate: 0,
    canDial: false,
    busyBefore: false,
    dialedAt: 0,
    dialedNumber: "",
    numberMatched: false,
    callSeen: false,
    rangAfterDial: false,
    call: "",
    bridgeSawCall: false,
    bridgeSaysActive: false,
    adbBlind: false,
    adbSeen: undefined,
    activeAt: 0,
    audioOpen: false,
    audioOpenedAfterDial: false,
    soundlessSince: 0,
    heardBridgeAt: performance.now(),
    opened: false,
    ended: false,
    lineClosed: false,
    unconfirmed: false,
    lastError: "",
    fatal: false,
    failureMessage: undefined,
    voice: undefined,
  };
}

function openIfAnswered({ state }: PairedLine): void {
  if (state.opened || state.ended || state.call !== "active" || !state.audioOpen || state.voice === undefined) return;
  state.opened = true;
  state.voice.open();
}

function leaveLineAlone(line: PairedLine, why: string): void {
  const { state } = line;
  if (state.ended) return;
  state.failureMessage ??= why;
  state.ended = true;
  state.lineClosed = true;
  line.closed.resolve();
  line.log(`[bluebox] ${why}`);
  line.cancelTurns();
  line.done.resolve();
}

export function sameNumber(shown: string, dialed: string): boolean | undefined {
  const [short, long] = [shown.replace(/\D/g, ""), dialed.replace(/\D/g, "")].sort((a, b) => a.length - b.length);
  if (short === undefined || long === undefined || short === "") return undefined;
  const tail = short.replace(/^0+/, "");
  return tail.length >= 5 ? long.endsWith(tail) : short === long;
}

function noteCall(line: PairedLine, call: BridgeCallState, number?: string): void {
  const { state } = line;
  if (state.lineClosed) return;
  if (state.dialedAt === 0) {
    state.busyBefore = call !== "ended";
    return;
  }
  const same = number === undefined || line.adb !== undefined || call === "ended" || call === "incoming" ? undefined : sameNumber(number, state.dialedNumber);
  if (same === false && !state.callSeen) {
    leaveLineAlone(line, OTHER_CALL_MESSAGE);
    return;
  }
  if (same === true) state.numberMatched = true;
  if (!state.callSeen && (call === "incoming" || (call === "active" && line.adb === undefined))) {
    leaveLineAlone(line, OTHER_CALL_MESSAGE);
    return;
  }
  if (call === "incoming" || (call === "ended" && !state.callSeen)) return;
  if (call === "ended") {
    state.lineClosed = true;
    line.closed.resolve();
    if (state.ended) return;
    state.ended = true;
    if (state.activeAt === 0) state.failureMessage ??= ENDED_BEFORE_ANSWER_MESSAGE;
    line.log("[bluebox] The call is over: the other side or the phone ended it.");
    line.cancelTurns();
    line.done.resolve();
    return;
  }
  state.callSeen = true;
  if (call === state.call || state.call === "active") return;
  state.call = call;
  if (call === "active") {
    state.activeAt = performance.now();
    state.soundlessSince = state.activeAt;
    line.log("[bluebox] Call answered.");
    openIfAnswered(line);
  } else {
    line.log(call === "alerting" ? "[bluebox] The other phone is ringing." : "[bluebox] The phone is dialing.");
  }
}

function noteAdbState(line: PairedLine, seen: AdbCallState | undefined): void {
  const { state } = line;
  state.adbBlind = seen === undefined;
  state.adbSeen = seen;
  if (seen === undefined || state.dialedAt === 0) return;
  if (seen === "ringing") {
    state.rangAfterDial ||= !state.callSeen;
    return;
  }
  if (seen === "idle") {
    if (state.callSeen) noteCall(line, "ended");
    return;
  }
  if (state.rangAfterDial && !state.callSeen) {
    leaveLineAlone(line, OTHER_CALL_MESSAGE);
    return;
  }
  const answered =
    seen === "active" || (seen === "offhook" && (state.bridgeSaysActive || (!state.bridgeSawCall && state.audioOpen && state.audioOpenedAfterDial)));
  noteCall(line, answered ? "active" : "dialing");
}

function noteBridgeEvent(line: PairedLine, event: BridgeEvent): void {
  const { state } = line;
  state.heardBridgeAt = performance.now();
  if (event.event === "ready") {
    state.rate = event.rate;
    state.canDial = event.canDial;
    line.ready.resolve();
    return;
  }
  if (event.event === "error") {
    state.lastError = sentence(event.message);
    state.fatal = state.fatal || event.fatal;
    line.log(`[bluebox] The paired phone: ${state.lastError}`);
    if (!event.fatal && line.adb === undefined && state.dialedAt !== 0 && state.activeAt === 0 && !state.numberMatched) {
      leaveLineAlone(line, `The paired phone did not take the call: ${state.lastError} Nothing was called.`);
    }
    return;
  }
  if (event.event === "audio") {
    state.audioOpen = event.open;
    state.audioOpenedAfterDial = event.open && state.dialedAt !== 0;
    state.soundlessSince = performance.now();
    if (!event.open) state.voice?.forgetSpeech();
    openIfAnswered(line);
    return;
  }
  if (event.event === "pcm") {
    if (!state.opened || state.ended || !state.audioOpen || state.rate === 0) return;
    state.voice?.hear(encodeMulaw(resamplePcm16(pcmFromBase64(event.data), state.rate, LINE_RATE)));
    return;
  }
  if (line.adb === undefined) {
    noteCall(line, event.state, event.number);
    return;
  }
  if (state.dialedAt === 0) return;
  state.bridgeSawCall = true;
  if (event.state === "active") {
    state.bridgeSaysActive = true;
    if (state.callSeen) noteCall(line, "active");
  }
}

function whyBridgeStopped({ state, bridge }: PairedLine): string {
  return ["The program that connects Bluebox to the paired phone stopped.", state.lastError || sentence(bridge.lastLog())]
    .filter(Boolean)
    .join(" ");
}

function sendHangUp({ adb, bridge, log, state }: PairedLine): void {
  if (adb === undefined) {
    bridge.send({ cmd: "hangup" });
    return;
  }
  const own =
    state.callSeen ||
    (!state.rangAfterDial && (state.adbBlind || state.adbSeen === "dialing" || state.adbSeen === "active" || state.adbSeen === "offhook"));
  if (!own) return;
  void adb.end().then((trouble) => {
    if (trouble !== "") log(`[bluebox] ${trouble}`);
  });
}

async function confirmEnd(line: PairedLine): Promise<void> {
  const { state, bridge, adb } = line;
  if (state.dialedAt === 0) return;
  bridge.send({ cmd: "flush" });
  const since = performance.now();
  if (adb !== undefined && !state.callSeen) noteAdbState(line, await adb.callState());
  while (!state.lineClosed) {
    const limitMs = adb !== undefined && state.callSeen ? Math.min(ADB_END_KEY_MS, line.limits.endConfirmMs) : line.limits.endConfirmMs;
    const leftMs = since + limitMs - performance.now();
    if (leftMs <= 0 || (adb === undefined && !bridge.isRunning())) break;
    sendHangUp(line);
    await waitUpTo(Math.min(HANG_UP_AGAIN_MS, leftMs), line.closed.promise, ...(adb === undefined ? [bridge.exited] : []));
  }
  if (!state.lineClosed && adb !== undefined && state.callSeen) {
    await bridge.close();
    noteAdbState(line, await adb.callState());
    await waitUpTo(LAST_LOOK_MS, line.closed.promise);
  }
  if (state.lineClosed) return;
  state.unconfirmed = state.callSeen || (adb === undefined ? !bridge.isRunning() : state.adbBlind);
  state.failureMessage = state.unconfirmed
    ? [HANDSFREE_STILL_ON_THE_LINE, state.failureMessage].filter(Boolean).join(" ")
    : [state.failureMessage, NEVER_REPORTED_MESSAGE].filter(Boolean).join(" ");
}

function hangUpLine(line: PairedLine, reason: string): void {
  const { state } = line;
  if (state.ended) return;
  state.ended = true;
  line.log(`[bluebox] Hanging up (${reason}).`);
  line.cancelTurns();
  void confirmEnd(line).finally(line.done.resolve);
}

function loseBridge(line: PairedLine, why: string): void {
  const { state } = line;
  if (state.ended) return;
  state.failureMessage ??= why;
  if (line.adb !== undefined) {
    hangUpLine(line, "the sound of the call is gone");
    return;
  }
  state.ended = true;
  state.unconfirmed = state.dialedAt !== 0;
  if (state.unconfirmed) state.failureMessage = `${HANDSFREE_STILL_ON_THE_LINE} ${why}`;
  line.log(`[bluebox] ${state.failureMessage}`);
  line.cancelTurns();
  if (state.unconfirmed) line.bridge.send({ cmd: "hangup" });
  line.done.resolve();
}

function checkLine(line: PairedLine, now: number): void {
  const { state, limits } = line;
  if (state.ended || state.dialedAt === 0) return;
  if (!state.callSeen && now - state.dialedAt > limits.callStartMs) {
    state.failureMessage = ["The paired phone did not start the call.", state.lastError].filter(Boolean).join(" ");
    hangUpLine(line, "the phone did not start the call");
  } else if (state.activeAt === 0 && now - state.dialedAt > limits.answerMs) {
    state.failureMessage = `Nobody answered in ${String(Math.round(limits.answerMs / 1000))} seconds, so Bluebox hung up.`;
    hangUpLine(line, "no answer");
  } else if (state.activeAt !== 0 && !state.audioOpen && now - state.soundlessSince > limits.soundMs) {
    state.failureMessage = [
      "The call was answered, but its sound did not reach this computer, so Bluebox hung up.",
      state.lastError || NO_SOUND_HINT,
    ].join(" ");
    hangUpLine(line, "no sound");
  } else if (state.audioOpen && now - state.heardBridgeAt > limits.silentBridgeMs) {
    loseBridge(line, "The program that connects Bluebox to the paired phone went silent during the call.");
  }
}

function watchLine(line: PairedLine): () => Promise<void> {
  const { state, adb } = line;
  let watching = true;
  let asking = false;
  let askedAdbAt = 0;
  const look = () => {
    const now = performance.now();
    if (adb !== undefined && state.dialedAt !== 0 && !state.lineClosed && !asking && now - askedAdbAt >= ADB_POLL_MS) {
      asking = true;
      askedAdbAt = now;
      void adb
        .callState()
        .then((seen) => noteAdbState(line, seen))
        .finally(() => {
          asking = false;
        });
    }
    checkLine(line, now);
  };
  const watch = (async () => {
    while (watching) {
      await sleep(TICK_MS);
      if (watching) look();
    }
  })();
  return () => {
    watching = false;
    return watch;
  };
}

async function whyPhoneIsNotReady(line: PairedLine, phone: SavedPhone): Promise<string | undefined> {
  const { state, bridge, limits } = line;
  await waitUpTo(limits.readyMs, line.ready.promise, bridge.exited);
  if (state.rate !== 0) await waitUpTo(SETTLE_MS, bridge.exited);
  if (state.rate === 0) {
    return bridge.isRunning() && !state.fatal
      ? [
          `The paired phone "${phone.name}" did not connect in ${String(Math.round(limits.readyMs / 1000))} seconds. Keep it near with Bluetooth on, and try again.`,
          state.lastError,
          "Nothing was called.",
        ]
          .filter(Boolean)
          .join(" ")
      : `${whyBridgeStopped(line)} Nothing was called.`;
  }
  return line.adb === undefined && !state.canDial ? CANNOT_DIAL_MESSAGE : undefined;
}

async function whyPhoneCannotDialNow(line: PairedLine): Promise<string | undefined> {
  const { state, bridge, adb } = line;
  if (!bridge.isRunning() || state.fatal) return `${whyBridgeStopped(line)} Nothing was called.`;
  if (adb !== undefined) {
    const before = await adb.callState();
    if (before === undefined) {
      return "adb cannot read whether the Android phone is on a call, so Bluebox could not tell when a call ends. Nothing was called.";
    }
    state.busyBefore = before !== "idle";
  }
  return state.busyBefore ? PHONE_BUSY_MESSAGE : undefined;
}

function whyNotDialAfterAll(line: PairedLine): string | undefined {
  const { state, bridge } = line;
  if (!bridge.isRunning() || state.fatal) return `${whyBridgeStopped(line)} Nothing was called.`;
  return state.busyBefore ? PHONE_BUSY_MESSAGE : undefined;
}

function playOnLine(line: PairedLine): (ulaw: Uint8Array) => Promise<void> {
  const { state, bridge } = line;
  return async (ulaw) => {
    const pcm = resamplePcm16(decodeMulaw(ulaw), LINE_RATE, state.rate);
    const frame = Math.round((state.rate * FRAME_MS) / 1000);
    const startedAt = performance.now();
    for (let at = 0, sent = 0; at < pcm.length && !state.ended; at += frame, sent += 1) {
      const waitMs = startedAt + sent * FRAME_MS - PLAYOUT_LEAD_MS - performance.now();
      if (waitMs > 0) await sleep(waitMs);
      if (state.ended) return;
      bridge.send({ cmd: "pcm", data: pcmToBase64(pcm.subarray(at, at + frame)) });
    }
    const leftMs = startedAt + (pcm.length / state.rate) * 1000 - performance.now();
    if (leftMs > 0 && !state.ended) await sleep(leftMs);
  };
}

async function placeCall(line: PairedLine, number: string, phoneName: string): Promise<void> {
  const { state, adb } = line;
  line.log(`[bluebox] Dialing ${number} through the paired phone "${phoneName}"...`);
  state.lastError = "";
  state.dialedNumber = number;
  state.dialedAt = performance.now();
  if (adb === undefined) {
    line.bridge.send({ cmd: "dial", number });
    return;
  }
  const { trouble, maybePlaced } = await adb.dial(number);
  if (trouble === "") {
    line.bridge.send({ cmd: "mine" });
  } else if (maybePlaced) {
    state.failureMessage ??= trouble;
    hangUpLine(line, "the phone did not take the call");
  } else {
    leaveLineAlone(line, `${sentence(trouble)} Nothing was called.`);
  }
}

export async function dialHandsFreeCall(
  options: HandsFreeCallOptions,
): Promise<
  | { readonly ok: true; readonly callId: string; readonly turns: number; readonly stoppedBy?: string }
  | { readonly ok: false; readonly message: string }
> {
  const normalized = normalizePhoneNumber(options.toNumber);
  if (!normalized) {
    return { ok: false, message: `Invalid E.164 destination: ${options.toNumber}` };
  }
  const phone = options.phone ?? readPhone(options.dataDir);
  if (phone === undefined) return { ok: false, message: NO_PHONE_MESSAGE };
  const program = bridgeCommand(options.dataDir);
  if (program === undefined) return { ok: false, message: NO_BRIDGE_PROGRAM_MESSAGE };

  const objective = options.objective ?? GENERAL_CALL_TASK;
  const voiceId = options.voiceId || DEFAULT_VOICE_ID;
  const callId = `bluebox-hf-${crypto.randomBytes(6).toString("hex")}`;
  const log = (msg: string) => options.onEvent?.(msg);
  const adb = phone.control === "adb" ? createAdbPhone(phone.adbSerial) : undefined;
  if (adb !== undefined) {
    const notReady = await adb.whyNotReady();
    if (notReady !== undefined) return { ok: false, message: `${sentence(notReady)} Nothing was called.` };
  }

  const state = newLineState();
  const line: PairedLine = {
    state,
    bridge: startBridge(program, phone, {
      onEvent: (event) => noteBridgeEvent(line, event),
      onLog: (said) => log(`[bluebox] ${said}`),
    }),
    adb,
    limits: { ...HANDSFREE_LIMITS, ...options.limits },
    ready: makeSignal(),
    closed: makeSignal(),
    done: makeSignal(),
    log,
    cancelTurns: () => {
      if (options.relayHub) {
        void Effect.runPromise(options.relayHub.cancelCallTurns(callId)).catch(() => undefined);
      }
    },
  };
  const { bridge } = line;
  const refuse = async (message: string): Promise<{ readonly ok: false; readonly message: string }> => {
    await bridge.close();
    return { ok: false, message };
  };

  const notReady = (await whyPhoneIsNotReady(line, phone)) ?? (await whyPhoneCannotDialNow(line));
  if (notReady !== undefined) return refuse(notReady);

  const decision = await approveLiveDial(
    options.store,
    options.approvals,
    describeHandsFreeCall(options, normalized, objective),
    options.unchanged,
  ).catch(async (failure: unknown) => {
    await bridge.close();
    throw failure;
  });
  if (!decision.allowed) {
    return refuse(`Call to ${normalized} through the paired phone blocked by policy: ${decision.reason}`);
  }
  const cannotDial = await whyPhoneCannotDialNow(line);
  if (cannotDial !== undefined) return refuse(cannotDial);

  const callRecord = {
    callId,
    destination: normalized,
    voiceId,
    mode: "HandsFree",
    objective,
    transport: "handsfree",
  } as const;
  let stoppedBy = "";
  let overOutcome = "completed";
  let recorded = false;
  let stopWatching: (() => void) | undefined;
  let stopLooking: (() => Promise<void>) | undefined;
  const hangUp = (reason: string) => hangUpLine(line, reason);
  const onSignal = () => hangUp("signal");

  try {
    await ensureLiveCallRecord(options.store, { ...callRecord, status: "CallLive" });
    recorded = true;
    void bridge.exited.then(() => {
      if (!state.lineClosed) loseBridge(line, whyBridgeStopped(line));
    });
    for (const name of STOP_SIGNALS) process.on(name, onSignal);

    const voice = createPhoneConversation({
      store: options.store,
      voiceClient: options.voiceClient,
      relayHub: options.relayHub,
      call: { callId, voiceId, objective },
      brain: {
        ...(options.llmUrl ? { explicitUrl: options.llmUrl } : {}),
        ...(options.llmModel ? { explicitModel: options.llmModel } : {}),
      },
      isOpen: () => !state.ended,
      onTurn: (speaker, text) => log(`[${speaker === "TurnAgent" ? "AI" : "CALLER"}] ${text}`),
      onTrouble: (trouble) => log(`[bluebox] ${trouble}`),
      onGoodbye: () => hangUp("goodbye"),
      giveUp: (trouble) => {
        state.failureMessage ??= trouble;
        hangUp("the call could not go on");
      },
      sendAudio: playOnLine(line),
    });
    state.voice = voice;

    stopWatching = watchCallStop(options.store, () => callId, (signal) => {
      stoppedBy = signal.reason;
      hangUp(signal.reason);
    }, {
      sayGoodbye: () => {
        if (state.ended) return;
        log(`[bluebox] ${TOO_LONG_MESSAGE}`);
        overOutcome = TOO_LONG_OUTCOME;
        voice.sayGoodbye(TOO_LONG_GOODBYE);
      },
      hangUp: () => hangUp("goodbye"),
    });

    stopLooking = watchLine(line);
    const lateTrouble = whyNotDialAfterAll(line);
    if (lateTrouble !== undefined) leaveLineAlone(line, lateTrouble);
    if (!state.ended) {
      const mayDial = takeApprovalToDial(decision.approval, { destination: normalized, text: objective, mode: "HandsFree" });
      if (mayDial && (options.claim?.(callId) ?? true)) {
        await placeCall(line, normalized, phone.name);
      } else {
        state.failureMessage = mayDial ? "This prepared call was used already. Prepare it again to call again." : NOT_APPROVED_MESSAGE;
        state.ended = true;
        state.lineClosed = true;
        line.done.resolve();
      }
    }
    await line.done.promise;
  } catch (failure) {
    const why = `The call could not go on: ${sentence(failure instanceof Error ? failure.message : String(failure))}`;
    if (state.dialedAt === 0) {
      state.failureMessage ??= `${why} Nothing was called.`;
      state.ended = true;
    } else {
      state.failureMessage ??= why;
      if (!state.ended) {
        hangUpLine(line, "the call could not go on");
        await line.done.promise;
      }
    }
    throw failure;
  } finally {
    try {
      await stopLooking?.();
      stopWatching?.();
      for (const name of STOP_SIGNALS) process.off(name, onSignal);
      if (recorded) {
        await endLiveCallRecord(options.store, {
          ...callRecord,
          status: state.failureMessage ? "CallFailed" : stoppedBy !== "" ? "CallKilled" : "CallCompleted",
          turnCount: state.voice?.turnCount() ?? 0,
          outcome: state.failureMessage ?? (stoppedBy !== "" ? `stopped: ${stoppedBy}` : overOutcome),
          unconfirmed: state.unconfirmed,
        });
      }
    } finally {
      state.lineClosed = true;
      await bridge.close();
    }
  }

  if (state.failureMessage) {
    return { ok: false, message: state.failureMessage };
  }
  return { ok: true, callId, turns: state.voice?.turnCount() ?? 0, ...(stoppedBy !== "" ? { stoppedBy } : {}) };
}
