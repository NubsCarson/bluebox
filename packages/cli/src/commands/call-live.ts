import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import {
  AI_DISCLOSURE_LINE,
  Call,
  DEFAULT_VOICE_ID,
  Policy,
  isVoiceId,
  normalizePhoneNumber,
  sha256Hex,
} from "@bluebox/core";
import { searchContacts } from "@bluebox/mcp";
import {
  MAC_STILL_ON_THE_LINE,
  NOT_APPROVED_MESSAGE,
  approvedText,
  createApprovalDesk,
  giveAudioBack,
  hangUpMacLine,
  lookAtMacLine,
  parseRoutePair,
  planCall,
  planMatches,
  spendApproval,
  takeApprovalToDial,
  waitForOldAudio,
  wasJustDialed,
  whyMacLineCouldNotEnd,
  whyVirtualMicrophoneIsTaken,
  type ApprovalDesk,
  type ApprovalSubject,
  type AudioRoute,
  type BlueboxStoreHandle,
  type PersonApproval,
  type PhoneUi,
  type RouteHelper,
} from "@bluebox/phone";
import { inspectVoiceEnvironment, voiceSetupCommand } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import {
  chosenBrainUrl,
  discoverLiveBrain,
  generateBrainReply,
  type ChatTurnMessage,
  type DiscoveredBrain,
} from "./brain.ts";
import { resolvePhoneUiBin, runBlueboxHelper } from "./setup.ts";
import {
  GENERAL_CALL_TASK,
  LONGEST_GOODBYE_MS,
  STOP_SIGNALS,
  TOO_LONG_GOODBYE,
  TOO_LONG_MESSAGE,
  TOO_LONG_OUTCOME,
  approveLiveDial,
  createCliVoiceClient,
  ensureLiveCallRecord,
  explainLiveDialDenial,
  recordDialWithoutYes,
  watchCallStop,
} from "../context.ts";
import type { CliContext, CommandResult } from "../runner.ts";
import { askConnectedAgent, connectToRelay, type CallerRelay } from "../relay.ts";
import { NO_BRIDGE_PROGRAM_MESSAGE, NO_PHONE_MESSAGE, dialHandsFreeCall } from "../handsfree.ts";
import { bridgeCommand, readPhone } from "../handsfree-phone.ts";
import { dialSipCall } from "../sip-client.ts";
import { NO_ROUTE_MESSAGE, chooseRouteMode } from "./setup.ts";

export type LiveCallMode = Exclude<Call.CallMode, "Rehearsal">;

export interface LiveCallCliOptions {
  readonly to: string;
  readonly voiceId: string;
  readonly objective: string;
  readonly blueboxUrl: string;
  readonly dataDir: string;
  readonly mode?: LiveCallMode;
  readonly sipHost?: string;
  readonly sipPort?: number;
  readonly sipUser?: string;
  readonly sipPassword?: string;
  readonly sipFrom?: string;
  readonly llmUrl?: string;
  readonly llmModel?: string;
  readonly dryRun: boolean;
  readonly autoUi: boolean;
  readonly audibleTap?: boolean;
  readonly monitorDevice?: string;
  readonly outputDevice: string;
  readonly prepared?: PreparedPlan;
}

interface PreparedPlan {
  readonly callId: string;
  readonly unchanged: () => boolean;
}

interface DuplexEvent {
  readonly type?: string;
  readonly text?: string;
  readonly engine?: string;
  readonly sttLatencyMs?: number;
  readonly ttsLatencyMs?: number;
  readonly audioMs?: number;
  readonly durationMs?: number;
  readonly inputSource?: string;
  readonly outputDevice?: string;
  readonly monitorDevice?: string;
  readonly stage?: string;
  readonly detail?: string;
}

const MAX_LIVE_HISTORY_TURNS = 24;
const MAX_QUEUED_UTTERANCE_CHARS = 1000;
const VOICE_KILL_GRACE_MS = 400;
const HANG_UP_RETRY_MS = 500;
const LOUD_EVERY_TRIES = 5;
const OPEN_TIMEOUT_MS = 30_000;
const GOODBYE_TAIL_MS = 700;
const END_LOOK_MS = 700;
const LOOKS_UNTIL_THEY_HUNG_UP = 3;
const QUIET_AFTER_PICKUP_MS = 1500;
const FIRST_HELLO = "Hello?";
const DEFAULT_BLUEBOX_URL = "http://127.0.0.1:4290";

function writeProgress(ctx: CliContext, text: string): void {
  if (ctx.json) {
    ctx.io.writeErr(text);
  } else {
    ctx.io.writeOut(text);
  }
}

function buildTurnSystemPrompt(objective: string, requireDisclosure: boolean): string {
  const parts = [
    `You are on a live phone call. Goal: ${objective}`,
    requireDisclosure
      ? `The call already opened with: "${AI_DISCLOSURE_LINE}" NEVER repeat that you are an AI or mention Bluebox unless they ask.`
      : "NEVER mention Bluebox unless they ask.",
    "Respond directly to what they just said.",
    "Talk like a real human on the phone: warm, casual, direct, 1 short sentence (max 18 words), zero markdown, zero robotic filler.",
    "Only when the conversation is genuinely over and they say bye, say a short bye and append [END_CALL].",
  ];
  return parts.join(" ");
}

export function takePreparedCall(
  store: BlueboxStoreHandle,
  callId: string,
):
  | {
      readonly ok: true;
      readonly options: Pick<LiveCallCliOptions, "to" | "voiceId" | "objective" | "prepared"> & {
        readonly mode: LiveCallMode;
      };
    }
  | { readonly ok: false; readonly message: string } {
  const read = () =>
    Effect.runSync(
      Effect.all([store.callMachine.get(), store.getCallRecord(callId).pipe(Effect.catch(() => Effect.succeed(undefined)))]),
    );
  const [calls, record] = read();
  const session = Call.findCall(calls.calls, callId);
  if (session.callId === "") {
    return { ok: false, message: `There is no prepared call "${callId}" in this Bluebox folder. See: pnpm bluebox call status` };
  }
  if (session.status !== "CallPrepared") {
    return { ok: false, message: `The prepared call "${callId}" was used already (${session.status}). Prepare it again to call again.` };
  }
  if (session.mode === "Rehearsal") {
    return { ok: false, message: `"${callId}" is a rehearsal and calls nobody. Start it with: pnpm bluebox call dial ${callId}` };
  }
  if (!isVoiceId(session.voiceId)) {
    return { ok: false, message: `The voice name of "${callId}" is not a valid one. Nothing was called. Prepare the call again.` };
  }
  const plan = planCall(session, approvedText(record));
  return {
    ok: true,
    options: {
      to: plan.destination,
      voiceId: plan.voiceId,
      objective: plan.objective || GENERAL_CALL_TASK,
      mode: session.mode,
      prepared: {
        callId,
        unchanged: () => {
          const [latest, latestRecord] = read();
          const stored = Call.findCall(latest.calls, callId);
          return stored.voiceId === plan.voiceId && planMatches(plan, stored, approvedText(latestRecord));
        },
      },
    },
  };
}

function claimPreparedCall(store: BlueboxStoreHandle, { callId }: PreparedPlan, placedAs: string): boolean {
  return Effect.runSync(
    Effect.gen(function* () {
      yield* store.callMachine.send({ type: "endCall", callId, hangupConfirmed: true });
      const record = yield* store.getCallRecord(callId);
      const now = Date.now();
      if (record !== undefined) {
        yield* store.upsertCallRecord({ ...record, status: "CallEnded", outcome: `placed as ${placedAs}`, remoteCallId: placedAs, updatedAt: now, endedAt: now });
      }
      return true;
    }).pipe(Effect.catch(() => Effect.succeed(false))),
  );
}

async function resolveDestinationOrContact(
  rawTo: string,
): Promise<
  | { readonly ok: true; readonly destination: string; readonly matchedContact?: string }
  | { readonly ok: false; readonly message: string }
> {
  const direct = normalizePhoneNumber(rawTo);
  if (direct !== undefined) {
    return { ok: true, destination: direct };
  }
  const contacts = await searchContacts(rawTo, { limit: 5 });
  if (!contacts.supported) {
    return {
      ok: false,
      message: `"${rawTo}" is not a valid E.164 phone number and Contacts lookup is unavailable (${contacts.reason ?? "unsupported"}).`,
    };
  }
  const reachable = contacts.contacts.flatMap((contact) =>
    [...new Set(contact.phones.flatMap((phone) => phone.e164 ?? []))].map((destination) => ({ contact, destination })),
  );
  const [only] = reachable;
  if (only === undefined) {
    return {
      ok: false,
      message: `No phone number found for contact "${rawTo}". Pass an E.164 number or run "pnpm bluebox contacts search ${rawTo}".`,
    };
  }
  if (reachable.length > 1 || contacts.truncated) {
    return {
      ok: false,
      message: [
        `"${rawTo}" matches more than one number, so nobody was called. Pass the number you mean:`,
        ...reachable.map(({ contact, destination }) =>
          `  ${destination}  ${contact.name}${contact.organization ? ` (${contact.organization})` : ""}`,
        ),
      ].join("\n"),
    };
  }
  return { ok: true, destination: only.destination, matchedContact: only.contact.name };
}

function audioRouteHelper(routeBin: string): RouteHelper {
  return async (args) => (await promisify(execFile)(routeBin, [...args], { encoding: "utf8", timeout: 4000 })).stdout;
}

async function readAudioRoute(route: RouteHelper): Promise<AudioRoute> {
  const current = parseRoutePair(await route(["--json"]));
  if (!current?.input || !current.output) {
    throw new Error("Could not read which microphone and speakers this Mac uses now, so they could not be given back after the call.");
  }
  return current;
}

async function whyMicrophoneIsBusy(
  store: BlueboxStoreHandle,
  route: RouteHelper,
  virtualMic: string,
): Promise<string | undefined> {
  const lease = await Effect.runPromise(store.readAudioRouteLease());
  if (lease?.needsHangup === true) {
    return `Another Bluebox call (${lease.callId}) is using the microphone, and only one Mac call can run at a time. End it first: pnpm bluebox call kill-all`;
  }
  return whyVirtualMicrophoneIsTaken(await readAudioRoute(route), virtualMic);
}

function borrowMicrophone(ctx: CliContext, route: RouteHelper, before: AudioRoute, virtualMic: string) {
  let taking: Promise<unknown> | undefined;
  let problem = "";
  let fallback: AudioRoute | undefined;
  return {
    problem: () => problem,
    take: async () => {
      taking = route([virtualMic, before.output]);
      await taking;
    },
    giveBack: async () => {
      const taken = taking;
      taking = undefined;
      if (taken === undefined) return;
      await taken.catch(() => undefined);
      const given = await Effect.runPromise(giveAudioBack(route, before, virtualMic));
      problem = given.problem;
      if (problem !== "") {
        ctx.io.writeErr(`\u0007[bluebox] ${problem}\n`);
        return;
      }
      writeProgress(ctx, `[bluebox] Restored CoreAudio -> input="${given.route.input}", output="${given.route.output}"\n`);
      if (given.route.input !== before.input || given.route.output !== before.output) fallback = given.route;
    },
    waitForHeadset: async () => {
      if (fallback === undefined) return;
      const now = await Effect.runPromise(waitForOldAudio(route, before, fallback));
      ctx.io.writeErr(
        now.input === before.input
          ? `[bluebox] "${before.input}" is back and in use again.\n`
          : `[bluebox] Your microphone from before, "${before.input}", is gone. This Mac now uses "${now.input}".\n`,
      );
    },
  };
}

function writeToVoice(voice: ReturnType<typeof spawn> | null, payload: Record<string, unknown>): void {
  if (!voice || voice.exitCode !== null || !voice.stdin || voice.stdin.destroyed || !voice.stdin.writable) {
    return;
  }
  try {
    voice.stdin.write(`${JSON.stringify(payload)}\n`);
  } catch {
    return;
  }
}

async function acquireLiveCallLifecycle(params: {
  readonly store: BlueboxStoreHandle;
  readonly callId: string;
  readonly destination: string;
  readonly voiceId: string;
  readonly objective: string;
  readonly outputDevice: string;
  readonly prevRoute: AudioRoute;
}): Promise<{ readonly ok: true } | { readonly ok: false; readonly result: CommandResult }> {
  const { store, callId, destination, voiceId, objective, outputDevice, prevRoute } = params;
  let callState = await Effect.runPromise(store.callMachine.get());
  const idempotencyKey = sha256Hex(`${callId}:${destination}:MacContinuity:${voiceId}`).slice(0, 24);
  if (
    Call.enabled(callState, {
      type: "prepareCall",
      callId,
      idempotencyKey,
      destination,
      voiceId,
      mode: "MacContinuity",
      recordRequested: false,
    })
  ) {
    callState = await Effect.runPromise(
      store.callMachine.send({
        type: "prepareCall",
        callId,
        idempotencyKey,
        destination,
        voiceId,
        mode: "MacContinuity",
        recordRequested: false,
      }),
    );
  }
  if (!Call.canArmCall(callState, callId)) {
    return {
      ok: false,
      result: {
        ok: false,
        exitCode: 1,
        message: `CoreAudio route lease is currently held by "${callState.audioLeaseOwner || "another call"}". Hang up or run "pnpm bluebox call kill-all" first.`,
      },
    };
  }
  const leaseAcquired = await Effect.runPromise(
    store
      .acquireAudioRouteLease({
        callId,
        previousInput: prevRoute.input,
        previousOutput: prevRoute.output,
        activeInput: outputDevice,
        activeOutput: prevRoute.output,
      })
      .pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false))),
  );
  if (!leaseAcquired) {
    return {
      ok: false,
      result: {
        ok: false,
        exitCode: 1,
        message: "CoreAudio route lease conflict: another Bluebox process holds the audio lease. Only one Mac call can run at a time.",
      },
    };
  }
  const taken = whyVirtualMicrophoneIsTaken(prevRoute, outputDevice);
  if (taken !== undefined) {
    await Effect.runPromise(store.releaseAudioRouteLease(callId, true));
    return { ok: false, result: { ok: false, exitCode: 1, message: taken } };
  }
  callState = await Effect.runPromise(store.callMachine.send({ type: "armCall", callId }));
  if (Call.canMarkArmed(callState, callId)) {
    callState = await Effect.runPromise(store.callMachine.send({ type: "markArmed", callId }));
  }
  if (Call.canStartLive(callState, callId)) {
    await Effect.runPromise(store.callMachine.send({ type: "startLive", callId }));
  }
  await ensureLiveCallRecord(store, {
    callId,
    destination,
    voiceId,
    mode: "MacContinuity",
    objective,
    transport: "mac-continuity",
    status: "CallLive",
  });
  return { ok: true };
}

async function releaseLiveCallLifecycle(params: {
  readonly store: BlueboxStoreHandle;
  readonly callId: string;
  readonly destination: string;
  readonly voiceId: string;
  readonly objective: string;
  readonly turnCount: number;
  readonly stoppedBy: string;
  readonly overOutcome: string;
  readonly microphoneProblem: string;
}): Promise<void> {
  const { store, callId, destination, voiceId, objective, turnCount, stoppedBy, overOutcome, microphoneProblem } = params;
  const latestCalls = await Effect.runPromise(store.callMachine.get().pipe(Effect.catch(() => Effect.succeed(undefined))));
  if (
    latestCalls &&
    stoppedBy === "" &&
    Call.enabled(latestCalls, { type: "completeCall", callId, hangupConfirmed: true })
  ) {
    await Effect.runPromise(
      store.callMachine.send({ type: "completeCall", callId, hangupConfirmed: true }).pipe(Effect.catch(() => Effect.void)),
    );
  } else if (latestCalls && Call.enabled(latestCalls, { type: "killCall", callId, hangupConfirmed: true })) {
    await Effect.runPromise(
      store.callMachine.send({ type: "killCall", callId, hangupConfirmed: true }).pipe(Effect.catch(() => Effect.void)),
    );
  }
  await Effect.runPromise(store.releaseAudioRouteLease(callId, true).pipe(Effect.catch(() => Effect.void)));
  await ensureLiveCallRecord(store, {
    callId,
    destination,
    voiceId,
    mode: "MacContinuity",
    objective,
    transport: "mac-continuity",
    status: stoppedBy === "" ? "CallCompleted" : "CallKilled",
    turnCount,
    outcome: microphoneProblem !== "" ? microphoneProblem : stoppedBy === "" ? overOutcome : `stopped: ${stoppedBy}`,
    ended: true,
  });
}

function buildLiveDuplexArgs(params: {
  readonly duplexScript: string;
  readonly options: LiveCallCliOptions;
  readonly audioTapBin: string;
  readonly voiceId: string;
  readonly callId: string;
}): string[] {
  const duplexArgs = [
    params.duplexScript,
    "duplex",
    "--bluebox-url",
    params.options.blueboxUrl,
    "--output-device",
    params.options.outputDevice,
    "--tap-bin",
    params.audioTapBin,
    "--stt-model",
    "phonon-2",
    "--voice",
    params.voiceId,
    "--call-id",
    params.callId,
    "--silence-hold-ms",
    "380",
  ];
  if (params.options.audibleTap) {
    duplexArgs.push("--no-mute-tap");
  }
  if (params.options.monitorDevice && params.options.monitorDevice.trim() !== "") {
    duplexArgs.push("--monitor-device", params.options.monitorDevice.trim());
  }
  return duplexArgs;
}

interface MacLineState {
  readonly store: BlueboxStoreHandle;
  readonly callId: string;
  readonly phoneUi: PhoneUi;
  readonly warn: (text: string) => void;
  dialedAt: number;
  opened: boolean;
  neverOpened: boolean;
  opening: Promise<void>;
  pressing: Promise<void>;
  endSeen: boolean;
  askedForHand: boolean;
  hungUpByHand: boolean;
}

function newMacLine(line: Pick<MacLineState, "store" | "callId" | "phoneUi" | "warn">): MacLineState {
  return {
    ...line,
    dialedAt: 0,
    opened: true,
    neverOpened: false,
    opening: Promise.resolve(),
    pressing: Promise.resolve(),
    endSeen: false,
    askedForHand: false,
    hungUpByHand: false,
  };
}

function openTelUri(line: MacLineState, destination: string, onFailure: (detail: string) => void): void {
  line.dialedAt = Date.now();
  line.opened = false;
  line.opening = new Promise((resolve) => {
    const settle = () => {
      line.opened = true;
      resolve();
    };
    const dialer = spawn("open", [`tel:${destination}`], { stdio: "ignore", detached: true, timeout: OPEN_TIMEOUT_MS });
    dialer.once("error", (err) => {
      line.neverOpened = dialer.pid === undefined;
      settle();
      onFailure(err.message);
    });
    dialer.once("exit", settle);
    dialer.unref();
  });
}

async function openWhenQuiet(route: RouteHelper, isOver: () => boolean, open: () => void): Promise<void> {
  while ((await route(["--call-sound"]).catch(() => "")).trim() !== "on") {
    if (isOver()) return;
    await Effect.runPromise(Effect.sleep(Duration.millis(END_LOOK_MS)));
  }
  await Effect.runPromise(Effect.sleep(Duration.millis(QUIET_AFTER_PICKUP_MS)));
  if (!isOver()) open();
}

async function pressCall(line: MacLineState): Promise<boolean> {
  const pressed = line.phoneUi(["press", "--action", "call"]);
  line.pressing = pressed.then(() => undefined);
  await line.pressing;
  return (await pressed)?.ok === true;
}

async function watchMacLine(line: MacLineState, isOver: () => boolean, onTheyHungUp: () => void): Promise<void> {
  let gone = 0;
  while (!isOver()) {
    const seen = await Effect.runPromise(lookAtMacLine(line.phoneUi));
    line.endSeen ||= seen === "still-there";
    gone = line.endSeen && seen === "gone" ? gone + 1 : 0;
    if (gone >= LOOKS_UNTIL_THEY_HUNG_UP) {
      onTheyHungUp();
      return;
    }
    await Effect.runPromise(Effect.sleep(Duration.millis(END_LOOK_MS)));
  }
}

function isMarkedToStop(line: MacLineState): boolean {
  const record = Effect.runSync(
    line.store.getCallRecord(line.callId).pipe(Effect.catch(() => Effect.succeed(undefined))),
  );
  return record?.outcome !== "";
}

async function pressCallUnlessStopped(line: MacLineState, ctx: CliContext, stopAsked: () => boolean): Promise<void> {
  let pressed = false;
  for (let attempt = 0; attempt < 10 && !pressed; attempt += 1) {
    await Effect.runPromise(Effect.sleep(Duration.millis(attempt === 0 ? 900 : 400)));
    if (stopAsked()) return;
    pressed = await pressCall(line);
  }
  if (pressed) {
    writeProgress(ctx, "[bluebox] Auto-pressed native macOS Call banner via BlueboxHelper AXPress.\n");
  } else {
    writeProgress(ctx, "[bluebox] Waiting on native macOS Call confirmation click: press Call on the banner yourself.\n");
  }
}

async function askWhetherEndedByHand(line: MacLineState, approvals: ApprovalDesk, destination: string): Promise<void> {
  const subject = { action: "line-closed" as const, destination, text: "", mode: "MacContinuity" as const };
  const answer = await Effect.runPromise(approvals.request(subject));
  line.hungUpByHand ||= answer.approved && spendApproval(answer.approval, subject);
}

function untilVoiceEnds(voice: ReturnType<typeof spawn>, ctx: CliContext): Promise<void> {
  return new Promise((resolve) => {
    voice.once("error", (err) => {
      ctx.io.writeErr(`[bluebox] Duplex process error: ${err.message}\n`);
      resolve();
    });
    voice.once("close", () => resolve());
  });
}

async function silenceVoice(voice: ReturnType<typeof spawn> | null): Promise<void> {
  if (voice?.pid === undefined || voice.exitCode !== null || voice.signalCode !== null) return;
  const gone = new Promise<void>((resolve) => {
    voice.once("exit", () => resolve());
  });
  voice.kill("SIGTERM");
  await Promise.race([gone, Effect.runPromise(Effect.sleep(Duration.millis(VOICE_KILL_GRACE_MS)))]);
  voice.kill("SIGKILL");
  await gone;
}

async function closeMacLine(line: MacLineState): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    await line.pressing;
    const { opened } = line;
    if (line.neverOpened) return;
    const seen = await Effect.runPromise(
      hangUpMacLine(line.phoneUi, { endSeen: line.endSeen, justDialed: wasJustDialed(line.dialedAt) }),
    );
    if (seen === "gone" && opened) return;
    if (seen === "gone") {
      line.endSeen = true;
      await line.opening;
      continue;
    }
    line.endSeen ||= seen === "still-there";
    const record = await Effect.runPromise(
      line.store.getCallRecord(line.callId).pipe(Effect.catch(() => Effect.succeed(undefined))),
    );
    if (line.hungUpByHand || record?.outcome === "hung-up-by-hand") {
      if (seen === "cannot-see") return;
      line.hungUpByHand = false;
      await Effect.runPromise(line.store.ignoreHandClaim(line.callId).pipe(Effect.catch(() => Effect.void)));
      line.warn("[bluebox] The End button is still there, so the call is not over yet.\n");
    }
    line.askedForHand = true;
    if (attempt % LOUD_EVERY_TRIES === 0) {
      line.warn(
        `\u0007[bluebox] ${MAC_STILL_ON_THE_LINE} Trying again. Once you have ended it by hand, press Ctrl-C again or run: pnpm bluebox call hangup ${line.callId} --confirm\n`,
      );
    }
    await Effect.runPromise(Effect.sleep(Duration.millis(HANG_UP_RETRY_MS)));
  }
}

function watchGoodbye(hangUp: () => void) {
  let unspoken = 0;
  let isSaid = false;
  const hangUpAfter = (ms: number) => void Effect.runPromise(Effect.sleep(Duration.millis(ms))).then(hangUp);
  return {
    isSaid: () => isSaid,
    speaking: () => {
      unspoken += 1;
    },
    spoken: () => {
      unspoken -= 1;
      if (isSaid && unspoken <= 0) hangUpAfter(GOODBYE_TAIL_MS);
    },
    say: () => {
      isSaid = true;
      hangUpAfter(unspoken <= 0 ? GOODBYE_TAIL_MS : LONGEST_GOODBYE_MS);
    },
  };
}

function createMacSpeech(params: {
  readonly store: BlueboxStoreHandle;
  readonly callId: string;
  readonly voiceId: string;
  readonly voice: () => ReturnType<typeof spawn> | null;
  readonly hangUp: () => void;
}) {
  const { store, callId, voiceId } = params;
  const goodbye = watchGoodbye(params.hangUp);
  let turnCount = 0;
  return {
    goodbye,
    turnCount: () => turnCount,
    recordTurn: (speaker: "TurnAgent" | "TurnCaller", text: string) => {
      turnCount += 1;
      void Effect.runPromise(store.recordCallTurn({ callId, speaker, text })).catch(() => undefined);
    },
    speak: (text: string, onlyIfQuiet = false) => {
      goodbye.speaking();
      writeToVoice(params.voice(), { type: "speak", text, voiceId, ...(onlyIfQuiet ? { onlyIfQuiet } : {}) });
    },
  };
}

async function runLiveDuplexSession(params: {
  readonly store: BlueboxStoreHandle;
  readonly options: LiveCallCliOptions;
  readonly ctx: CliContext;
  readonly destination: string;
  readonly matchedContact?: string;
  readonly brain: DiscoveredBrain;
  readonly relayHub: CallerRelay;
  readonly requireDisclosure: boolean;
  readonly pythonBin: string;
  readonly duplexScript: string;
  readonly audioTapBin: string;
  readonly audioRouteBin: string;
  readonly phoneUi: PhoneUi;
  readonly approvals: ApprovalDesk;
  readonly approval: PersonApproval;
}): Promise<CommandResult> {
  const { store, options, ctx, destination, matchedContact, brain, requireDisclosure, phoneUi } = params;
  const callId = options.prepared?.callId ?? `call-live-${String(Date.now())}`;
  const voiceId = options.voiceId || DEFAULT_VOICE_ID;
  const route = audioRouteHelper(params.audioRouteBin);
  const prevRoute = await readAudioRoute(route);
  const line = newMacLine({ store, callId, phoneUi, warn: (text) => ctx.io.writeErr(text) });

  const lifecycle = await acquireLiveCallLifecycle({
    store,
    callId,
    destination,
    voiceId,
    objective: options.objective,
    outputDevice: options.outputDevice,
    prevRoute,
  });
  if (!lifecycle.ok) {
    return lifecycle.result;
  }

  const microphone = borrowMicrophone(ctx, route, prevRoute, options.outputDevice);
  let shuttingDown = false;
  let placed = false;
  let refused = false;
  let stoppedBy = "";
  let overOutcome = "completed";
  let ending: Promise<void> | undefined;
  let duplex: ReturnType<typeof spawn> | null = null;
  let rl: ReturnType<typeof createInterface> | undefined;

  const shutdown = (reason: string): Promise<void> => {
    ending ??= (async () => {
      shuttingDown = true;
      writeProgress(ctx, `[bluebox] Stopping live call (${reason})...\n`);
      await Promise.all([silenceVoice(duplex), placed ? closeMacLine(line) : undefined]);
      await microphone.giveBack();
    })();
    return ending;
  };

  const onSignal = (name: NodeJS.Signals) => {
    if (name === "SIGINT" && line.askedForHand) void askWhetherEndedByHand(line, params.approvals, destination);
    void shutdown("signal");
  };
  for (const name of STOP_SIGNALS) process.on(name, onSignal);
  const stopsAtStart = store.lastStop();
  const stopAsked = () => shuttingDown || store.lastStop() !== stopsAtStart || isMarkedToStop(line);
  const hangUpAfterGoodbye = () => void shutdown("goodbye");
  const { goodbye, speak, recordTurn, turnCount } = createMacSpeech({ store, callId, voiceId, voice: () => duplex, hangUp: hangUpAfterGoodbye });
  const stopWatching = watchCallStop(store, () => callId, (signal) => {
    stoppedBy = signal.reason;
    line.hungUpByHand ||= signal.hungUpByHand;
    void shutdown(signal.reason);
  }, {
    sayGoodbye: () => {
      if (shuttingDown || goodbye.isSaid()) return;
      writeProgress(ctx, `[bluebox] ${TOO_LONG_MESSAGE}\n`);
      overOutcome = TOO_LONG_OUTCOME;
      if (turnCount() > 0) {
        recordTurn("TurnAgent", TOO_LONG_GOODBYE);
        speak(TOO_LONG_GOODBYE);
      }
      goodbye.say();
    },
    hangUp: hangUpAfterGoodbye,
  });

  try {
    await microphone.take();
    const targetLabel = matchedContact ? `${matchedContact} (${destination})` : destination;
    writeProgress(
      ctx,
      `[bluebox] Live call ${callId} -> ${targetLabel} [brain=${brain.label}, voice=${voiceId}, silent=${String(!options.audibleTap)}]\n`,
    );

    const duplexArgs = buildLiveDuplexArgs({
      duplexScript: params.duplexScript,
      options,
      audioTapBin: params.audioTapBin,
      voiceId,
      callId,
    });

    duplex = spawn(params.pythonBin, duplexArgs, { stdio: ["pipe", "pipe", "pipe"] });
    duplex.stdin?.on("error", () => undefined);
    if (shuttingDown) void silenceVoice(duplex);

    const duplexExitPromise = untilVoiceEnds(duplex, ctx);

    if (!shuttingDown) {
      await Effect.runPromise(store.markAudioLeaseNeedsHangup(callId));
      const approvedCall = { destination, text: options.objective, mode: "MacContinuity" } as const;
      if (takeApprovalToDial(params.approval, approvedCall)) {
        placed = true;
        openTelUri(line, destination, (detail) => void shutdown(`the call could not be started: ${detail}`));
        void watchMacLine(line, () => shuttingDown, () => void shutdown("the other side hung up"));
      } else {
        refused = true;
        stoppedBy = "never dialed";
        void shutdown(stoppedBy);
      }
    }

    if (options.autoUi) await pressCallUnlessStopped(line, ctx, stopAsked);

    const history: ChatTurnMessage[] = [];
    let busy = false;
    let queuedUtterance = "";
    let failure = "";
    let disclosure: "waiting" | "playing" | "played" = requireDisclosure ? "waiting" : "played";
    void openWhenQuiet(route, () => shuttingDown || goodbye.isSaid() || turnCount() > 0, () => {
      if (requireDisclosure) disclosure = "playing";
      speak(requireDisclosure ? AI_DISCLOSURE_LINE : FIRST_HELLO, true);
    });

    duplex.stderr?.on("data", (chunk: Buffer) => {
      ctx.io.writeErr(`[duplex] ${chunk.toString("utf8")}`);
    });

    const processCallerUtterance = (heard: string) => {
      if (shuttingDown || goodbye.isSaid()) return;
      busy = true;
      history.push({ role: "user", content: heard });
      history.splice(0, Math.max(0, history.length - MAX_LIVE_HISTORY_TURNS));
      const turnPrompt = buildTurnSystemPrompt(options.objective, requireDisclosure);
      const startedAt = performance.now();
      void askConnectedAgent({ relayHub: params.relayHub, brain, callId, heard, objective: options.objective })
        .then((agentReply) =>
          agentReply === undefined
            ? generateBrainReply(brain, turnPrompt, history.slice(-12), 42)
            : { ...agentReply, latencyMs: Math.round(performance.now() - startedAt) },
        )
        .then(({ spoken, endCall, latencyMs }) => {
          if (shuttingDown || goodbye.isSaid()) return;
          if (spoken !== "") {
            history.push({ role: "assistant", content: spoken });
            history.splice(0, Math.max(0, history.length - MAX_LIVE_HISTORY_TURNS));
            recordTurn("TurnAgent", spoken);
            writeProgress(ctx, `[BRAIN] (${String(latencyMs)}ms) ${spoken}\n`);
            speak(spoken);
          }
          if (endCall) goodbye.say();
        })
        .catch((err: unknown) => {
          ctx.io.writeErr(`[bluebox] Brain error: ${String(err)}\n`);
        })
        .finally(() => {
          busy = false;
          if (queuedUtterance !== "" && !shuttingDown) {
            const next = queuedUtterance;
            queuedUtterance = "";
            processCallerUtterance(next);
          }
        });
    };

    if (duplex.stdout) {
      rl = createInterface({ input: duplex.stdout });
      rl.on("line", (line) => {
        let evt: DuplexEvent;
        try {
          evt = JSON.parse(line) as DuplexEvent;
        } catch {
          return;
        }
        if (evt.type === "ready") {
          writeProgress(ctx, `[bluebox] Duplex ready (in=${evt.inputSource ?? "tap"}, out=${evt.outputDevice ?? options.outputDevice})\n`);
          return;
        }
        if (evt.type === "error" && evt.stage === "speak" && disclosure === "playing") {
          failure = `The AI disclosure could not be spoken: ${evt.detail ?? "unknown error"}`;
          stoppedBy = "the AI disclosure could not be spoken";
          void shutdown(stoppedBy);
          return;
        }
        if (evt.type === "unsaid" && disclosure === "playing") disclosure = "waiting";
        if (evt.type === "spoke" || evt.type === "unsaid" || (evt.type === "error" && evt.stage === "speak")) goodbye.spoken();
        if (evt.type === "spoke") {
          if (disclosure === "playing") {
            disclosure = "played";
            recordTurn("TurnAgent", AI_DISCLOSURE_LINE);
          }
          writeProgress(ctx, `[AI] (${String(evt.ttsLatencyMs ?? 0)}ms TTS) ${evt.text ?? ""}\n`);
          return;
        }
        if (evt.type === "heard" && typeof evt.text === "string") {
          const heard = evt.text.trim();
          const alnum = heard.replace(/[^a-zA-Z0-9]/g, "");
          if (alnum.length < 2 || (typeof evt.audioMs === "number" && evt.audioMs < 220)) {
            return;
          }
          writeProgress(ctx, `[CALLER] (${String(evt.sttLatencyMs ?? 0)}ms ${evt.engine ?? "stt"}) ${heard}\n`);
          recordTurn("TurnCaller", heard);

          if (disclosure === "waiting" && !goodbye.isSaid()) {
            disclosure = "playing";
            speak(AI_DISCLOSURE_LINE);
          }
          if (busy) {
            const combined = queuedUtterance ? `${queuedUtterance} ${heard}` : heard;
            queuedUtterance = combined.slice(-MAX_QUEUED_UTTERANCE_CHARS);
            return;
          }
          processCallerUtterance(heard);
        }
      });
    }

    await duplexExitPromise;
    await shutdown("the voice stopped");
    if (failure !== "" || microphone.problem() !== "") {
      return { ok: false, exitCode: 1, message: [failure, microphone.problem()].filter(Boolean).join(" ") };
    }

    if (refused) {
      return { ok: false, exitCode: 1, message: NOT_APPROVED_MESSAGE };
    }
    return {
      ok: true,
      data: {
        callId,
        destination,
        matchedContact: matchedContact ?? null,
        brain,
        turns: turnCount(),
      },
      lines: [`Live call ${callId} ${stoppedBy === "" ? "finished (" : `stopped (${stoppedBy}, `}${String(turnCount())} turns).`],
    };
  } finally {
    await shutdown("ended");
    stopWatching();
    rl?.close();
    for (const name of STOP_SIGNALS) process.off(name, onSignal);
    await releaseLiveCallLifecycle({
      store,
      callId,
      destination,
      voiceId,
      objective: options.objective,
      turnCount: turnCount(),
      stoppedBy,
      overOutcome,
      microphoneProblem: microphone.problem(),
    });
    await microphone.waitForHeadset();
  }
}

const NO_SIP_MESSAGE =
  "Carrier SIP mode requires --sip-host / BLUEBOX_SIP_HOST and --sip-user / BLUEBOX_SIP_USER (and BLUEBOX_SIP_PASSWORD).";
const MAC_ONLY_MESSAGE =
  'This call was prepared for a Mac and its iPhone (mode MacContinuity), which only a Mac can place. Prepare it again with "--mode HandsFree" for a paired phone, or "--mode Carrier" for a phone company.';
export const DRY_RUN_NO_CALL = "policy and model are ready, but NO REAL CALL COULD GO OUT from this computer yet";

// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
export function whyNoCallCouldGoOut(
  mode: LiveCallMode | null,
  dataDir: string,
  sipHost: string | undefined,
  sipUser: string,
  platform: string = process.platform,
): string | undefined {
  if (mode === null) return NO_ROUTE_MESSAGE;
  if (mode === "HandsFree") {
    if (readPhone(dataDir) === undefined) return NO_PHONE_MESSAGE;
    return bridgeCommand(dataDir) === undefined ? NO_BRIDGE_PROGRAM_MESSAGE : undefined;
  }
  if (mode === "Carrier") return !sipHost || !sipUser ? NO_SIP_MESSAGE : undefined;
  return platform === "darwin" ? undefined : MAC_ONLY_MESSAGE;
}

export async function runLiveCallCommand(
  store: BlueboxStoreHandle,
  options: LiveCallCliOptions,
  ctx: CliContext,
): Promise<CommandResult> {
  if (options.to.trim() === "") {
    return {
      ok: false,
      exitCode: 2,
      message: 'Usage: pnpm bluebox call live --to "<number-or-contact>" [--voice <id>] [--objective <text>] [--dry-run] [--auto-ui]   or: pnpm bluebox call live --id <prepared call>',
    };
  }

  const resolved = await resolveDestinationOrContact(options.to);
  if (!resolved.ok) {
    return { ok: false, exitCode: 2, message: resolved.message };
  }

  const sipHost = options.sipHost ?? process.env.BLUEBOX_SIP_HOST;
  const sipUser = options.sipUser ?? process.env.BLUEBOX_SIP_USER ?? "";
  const sipPassword = options.sipPassword ?? process.env.BLUEBOX_SIP_PASSWORD ?? "";
  const sipFrom = options.sipFrom ?? process.env.BLUEBOX_SIP_FROM ?? sipUser;
  const resolvedMode =
    options.mode ?? chooseRouteMode({ savedPhone: readPhone(options.dataDir) !== undefined, sipHost, sipUser });

  const policy = await Effect.runPromise(store.policyMachine.get());
  const allowed = Policy.liveDialPermitted(
    policy.posture,
    policy.killSwitch,
    policy.allowlist,
    resolved.destination,
    true,
  );
  const asksNobody = Policy.liveDialPermitted(policy.posture, policy.killSwitch, policy.allowlist, resolved.destination, false);
  if (!allowed || options.dryRun) {
    await recordDialWithoutYes(store, resolved.destination);
  }

  if (!allowed) {
    const reason = explainLiveDialDenial(policy, resolved.destination) ?? "";
    return {
      ok: false,
      exitCode: 1,
      message: `Live dial blocked by policy: ${reason}`,
      data: {
        dryRun: options.dryRun,
        mode: resolvedMode,
        destination: resolved.destination,
        matchedContact: resolved.matchedContact ?? null,
        policyAllowed: false,
        posture: policy.posture,
      },
    };
  }

  const discovery = await discoverLiveBrain({
    ...(options.llmUrl ? { explicitUrl: options.llmUrl } : {}),
    ...(options.llmModel ? { explicitModel: options.llmModel } : {}),
  });

  const systemPrompt = buildTurnSystemPrompt(options.objective, policy.requireDisclosure);
  const env = inspectVoiceEnvironment(options.dataDir);
  const phoneUiBin = resolvePhoneUiBin(options.dataDir);

  if (options.dryRun) {
    const routeProblem = whyNoCallCouldGoOut(resolvedMode, options.dataDir, sipHost, sipUser);
    const target = resolved.matchedContact ? `${resolved.matchedContact} (${resolved.destination})` : resolved.destination;
    let sampleReply: { readonly spoken: string; readonly endCall: boolean; readonly latencyMs: number } | undefined;
    if (discovery.selected.kind !== "chat-relay") {
      sampleReply = await generateBrainReply(discovery.selected, systemPrompt, [
        { role: "user", content: "Hello?" },
      ], 42);
    }
    return {
      ok: true,
      data: {
        dryRun: true,
        mode: resolvedMode,
        routeProblem: routeProblem ?? null,
        sipConfigured: Boolean(sipHost && sipUser),
        destination: resolved.destination,
        matchedContact: resolved.matchedContact ?? null,
        voiceId: options.voiceId || DEFAULT_VOICE_ID,
        policyAllowed: allowed,
        needsPerson: !asksNobody,
        posture: policy.posture,
        brain: discovery.selected,
        phoneUiBinExists: fs.existsSync(phoneUiBin),
        sampleReply: sampleReply ?? null,
      },
      lines: [
        routeProblem === undefined
          ? `Dry-run ready [${resolvedMode ?? "no route"}] -> ${target}`
          : `Dry-run: ${DRY_RUN_NO_CALL} [${resolvedMode ?? "no route"}] -> ${target}`,
        `  Policy: ${policy.posture} (${asksNobody ? "goes out without asking, the number is saved" : "allowed once a person approves this call in the computer's own sign-in window"})`,
        ...(routeProblem === undefined ? [] : [`  Route:  ${routeProblem}`]),
        `  Voice:  ${options.voiceId || DEFAULT_VOICE_ID}`,
        `  Brain:  ${discovery.selected.label} (${discovery.selected.model})`,
        ...(sampleReply ? [`  Sample (${String(sampleReply.latencyMs)}ms): "${sampleReply.spoken}"`] : []),
      ],
    };
  }

  if (resolvedMode === null) {
    return { ok: false, exitCode: 1, message: NO_ROUTE_MESSAGE };
  }

  const relayHub = connectToRelay(options.dataDir);
  if (discovery.selected.kind === "chat-relay" && (await Effect.runPromise(relayHub.activeAgentCount())) === 0) {
    return {
      ok: false,
      exitCode: 1,
      message:
        'Nobody could answer on this call. Start a language model ("pnpm bluebox brain start", Ollama, LM Studio or ElizaOS), pass --llm-url, or keep "pnpm bluebox serve" running and let your agent wait in call_relay_poll first.',
    };
  }

  const pickedVoice =
    options.prepared !== undefined || options.voiceId !== DEFAULT_VOICE_ID ? [`voice ${options.voiceId}`] : [];

  if (resolvedMode === "Carrier") {
    if (!sipHost || !sipUser) {
      return { ok: false, exitCode: 2, message: NO_SIP_MESSAGE };
    }
    const { prepared } = options;
    const voiceClient = createCliVoiceClient({ dataDir: options.dataDir });
    const sipRes = await dialSipCall({
      store,
      voiceClient,
      relayHub,
      sipHost,
      ...(options.sipPort ? { sipPort: options.sipPort } : {}),
      sipUser,
      sipPassword,
      fromNumber: sipFrom,
      toNumber: resolved.destination,
      voiceId: options.voiceId || DEFAULT_VOICE_ID,
      objective: options.objective,
      approvals: (ctx.makeApprovalDesk ?? createApprovalDesk)(store),
      picked: [
        ...(options.sipHost ? [`phone company ${options.sipHost}`] : []),
        ...(options.sipUser ? [`phone account ${options.sipUser}`] : []),
        ...(options.sipFrom ? [`caller number ${options.sipFrom}`] : []),
        ...pickedVoice,
      ],
      ...(prepared ? { unchanged: prepared.unchanged, claim: (placedAs: string) => claimPreparedCall(store, prepared, placedAs) } : {}),
      ...(options.llmUrl ? { llmUrl: options.llmUrl } : {}),
      ...(options.llmModel ? { llmModel: options.llmModel } : {}),
      onEvent: (line) => writeProgress(ctx, `${line}\n`),
    });
    if (!sipRes.ok) {
      return { ok: false, exitCode: 1, message: sipRes.message };
    }
    return {
      ok: true,
      data: {
        mode: "Carrier",
        callId: sipRes.callId,
        destination: resolved.destination,
        turns: sipRes.turns,
      },
      lines: [
        `Carrier SIP call ${sipRes.callId} ${sipRes.stoppedBy ? `stopped (${sipRes.stoppedBy}` : "finished ("}${sipRes.stoppedBy ? ", " : ""}${String(sipRes.turns)} turns).`,
      ],
    };
  }

  if (resolvedMode === "HandsFree") {
    const phone = readPhone(options.dataDir);
    if (phone === undefined) {
      return { ok: false, exitCode: 1, message: NO_PHONE_MESSAGE };
    }
    const { prepared } = options;
    const placed = await dialHandsFreeCall({
      store,
      voiceClient: createCliVoiceClient({ dataDir: options.dataDir }),
      relayHub,
      dataDir: options.dataDir,
      phone,
      toNumber: resolved.destination,
      voiceId: options.voiceId || DEFAULT_VOICE_ID,
      objective: options.objective,
      approvals: (ctx.makeApprovalDesk ?? createApprovalDesk)(store),
      picked: pickedVoice,
      ...(prepared ? { unchanged: prepared.unchanged, claim: (placedAs: string) => claimPreparedCall(store, prepared, placedAs) } : {}),
      ...(options.llmUrl ? { llmUrl: options.llmUrl } : {}),
      ...(options.llmModel ? { llmModel: options.llmModel } : {}),
      onEvent: (line) => writeProgress(ctx, `${line}\n`),
    });
    if (!placed.ok) {
      return { ok: false, exitCode: 1, message: placed.message };
    }
    return {
      ok: true,
      data: {
        mode: "HandsFree",
        callId: placed.callId,
        destination: resolved.destination,
        phone: phone.name,
        turns: placed.turns,
      },
      lines: [
        `Call through the paired phone ${placed.callId} ${placed.stoppedBy ? `stopped (${placed.stoppedBy}, ` : "finished ("}${String(placed.turns)} turns).`,
      ],
    };
  }

  if (process.platform !== "darwin") {
    return { ok: false, exitCode: 1, message: MAC_ONLY_MESSAGE };
  }

  const pythonBin = process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython;
  if (!fs.existsSync(pythonBin) || !fs.existsSync(env.duplexScript) || !fs.existsSync(env.audioRouteBin)) {
    return {
      ok: false,
      exitCode: 1,
      message: `Missing local voice venv or CoreAudio helpers. Run ${voiceSetupCommand()} first.`,
    };
  }

  const phoneUi: PhoneUi = (args) => runBlueboxHelper(options.dataDir, args);
  const couldNotEnd = await Effect.runPromise(whyMacLineCouldNotEnd(phoneUi));
  if (couldNotEnd !== undefined) {
    return { ok: false, exitCode: 1, message: couldNotEnd };
  }
  const busy = await whyMicrophoneIsBusy(store, audioRouteHelper(env.audioRouteBin), options.outputDevice);
  if (busy !== undefined) {
    return { ok: false, exitCode: 1, message: busy };
  }
  const brainWasPicked = chosenBrainUrl(options.llmUrl) !== undefined;
  const subject: ApprovalSubject = {
    action: "call",
    destination: resolved.destination,
    text: options.objective,
    mode: "MacContinuity",
    picked: [
      ...(brainWasPicked ? [`language model ${discovery.selected.baseUrl}`] : []),
      ...(options.blueboxUrl === DEFAULT_BLUEBOX_URL ? [] : [`voice server ${options.blueboxUrl}`]),
      ...pickedVoice,
    ],
  };
  const approvals = (ctx.makeApprovalDesk ?? createApprovalDesk)(store);
  const decision = await approveLiveDial(store, approvals, subject, options.prepared?.unchanged);
  if (!decision.allowed) {
    return { ok: false, exitCode: 1, message: `Live dial blocked by policy: ${decision.reason}` };
  }

  return runLiveDuplexSession({
    store,
    options,
    ctx,
    destination: resolved.destination,
    ...(resolved.matchedContact ? { matchedContact: resolved.matchedContact } : {}),
    brain: discovery.selected,
    relayHub,
    requireDisclosure: policy.requireDisclosure,
    pythonBin,
    duplexScript: env.duplexScript,
    audioTapBin: env.audioTapBin,
    audioRouteBin: env.audioRouteBin,
    phoneUi,
    approvals,
    approval: decision.approval,
  });
}
