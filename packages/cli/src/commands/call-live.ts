import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";
import {
  Call,
  DEFAULT_VOICE_ID,
  Policy,
  normalizePhoneNumber,
  sha256Hex,
} from "@bluebox/core";
import { searchContacts } from "@bluebox/mcp";
import {
  CANNOT_HANG_UP_MESSAGE,
  MAC_STILL_ON_THE_LINE,
  canHangUpMacLine,
  createApprovalDesk,
  hangUpMacLine,
  type BlueboxStoreHandle,
  type PhoneUi,
} from "@bluebox/phone";
import { inspectVoiceEnvironment } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import {
  discoverLiveBrain,
  generateBrainReply,
  type ChatTurnMessage,
  type DiscoveredBrain,
} from "./brain.ts";
import { resolvePhoneUiBin, runBlueboxHelper } from "./setup.ts";
import {
  approveLiveDial,
  createCliVoiceClient,
  ensureLiveCallRecord,
  evaluateLiveDialPolicy,
  explainLiveDialDenial,
  watchCallStop,
} from "../context.ts";
import type { CliContext, CommandResult } from "../runner.ts";
import { dialSipCall } from "../sip-client.ts";

export interface LiveCallCliOptions {
  readonly to: string;
  readonly voiceId: string;
  readonly objective: string;
  readonly blueboxUrl: string;
  readonly dataDir: string;
  readonly mode?: "MacContinuity" | "Carrier";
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

function writeProgress(ctx: CliContext, text: string): void {
  if (ctx.json) {
    ctx.io.writeErr(text);
  } else {
    ctx.io.writeOut(text);
  }
}

function buildTurnSystemPrompt(objective: string, requireDisclosure: boolean, assistantTurnsSpoken: number): string {
  const parts = [
    `You are on a live phone call. Goal: ${objective}`,
    assistantTurnsSpoken === 0 && requireDisclosure
      ? "For this first reply ONLY, briefly and casually say you are an AI voice assistant calling on Bluebox, then respond naturally to what they said."
      : "You already introduced yourself. NEVER repeat that you are an AI or mention Bluebox again unless they ask. Respond directly to what they just said.",
    "Talk like a real human on the phone: warm, casual, direct, 1 short sentence (max 18 words), zero markdown, zero robotic filler.",
    "Only when the conversation is genuinely over and they say bye, say a short bye and append [END_CALL].",
  ];
  return parts.join(" ");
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
  for (const contact of contacts.contacts) {
    const phone = contact.phones.find((p) => typeof p.e164 === "string" && p.e164 !== "");
    if (phone?.e164) {
      return { ok: true, destination: phone.e164, matchedContact: contact.name };
    }
  }
  return {
    ok: false,
    message: `No phone number found for contact "${rawTo}". Pass an E.164 number or run "bluebox contacts search ${rawTo}".`,
  };
}

function readAudioRoute(routeBin: string): { readonly input: string; readonly output: string } {
  const raw = execFileSync(routeBin, ["--json"], { encoding: "utf8", timeout: 4000 });
  const parsed = JSON.parse(raw) as { readonly input?: string; readonly output?: string };
  return {
    input: parsed.input ?? "MacBook Pro Microphone",
    output: parsed.output ?? "MacBook Pro Speakers",
  };
}

function setAudioRoute(routeBin: string, inputDevice: string, outputDevice: string): void {
  execFileSync(routeBin, [inputDevice, outputDevice], { encoding: "utf8", timeout: 4000 });
}


async function acquireLiveCallLifecycle(params: {
  readonly store: BlueboxStoreHandle;
  readonly callId: string;
  readonly destination: string;
  readonly voiceId: string;
  readonly objective: string;
  readonly outputDevice: string;
  readonly prevRoute: { readonly input: string; readonly output: string };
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
        message: `CoreAudio route lease is currently held by "${callState.audioLeaseOwner || "another call"}". Hang up or run "bluebox call kill-all" first.`,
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
        message: "CoreAudio route lease conflict: another Bluebox process holds the audio lease.",
      },
    };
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
}): Promise<void> {
  const { store, callId, destination, voiceId, objective, turnCount, stoppedBy } = params;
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
    outcome: stoppedBy === "" ? "completed" : `stopped: ${stoppedBy}`,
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
    "--voiced-threshold",
    "0.009",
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
  askedForHand: boolean;
  hungUpByHand: boolean;
}

function openTelUri(destination: string, onFailure: (detail: string) => void): void {
  const dialer = spawn("open", [`tel:${destination}`], { stdio: "ignore", detached: true });
  dialer.once("error", (err) => onFailure(err.message));
  dialer.unref();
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
    const record = await Effect.runPromise(
      line.store.getCallRecord(line.callId).pipe(Effect.catch(() => Effect.succeed(undefined))),
    );
    if (line.hungUpByHand || record?.outcome === "hung-up-by-hand") return;
    if ((await Effect.runPromise(hangUpMacLine(line.phoneUi))) === "gone") return;
    line.askedForHand = true;
    if (attempt % LOUD_EVERY_TRIES === 0) {
      line.warn(
        `\u0007[bluebox] ${MAC_STILL_ON_THE_LINE} Trying again. Once you have ended it by hand, press Ctrl-C again or run: bluebox call hangup ${line.callId} --confirm\n`,
      );
    }
    await Effect.runPromise(Effect.sleep(Duration.millis(HANG_UP_RETRY_MS)));
  }
}

async function runLiveDuplexSession(params: {
  readonly store: BlueboxStoreHandle;
  readonly options: LiveCallCliOptions;
  readonly ctx: CliContext;
  readonly destination: string;
  readonly matchedContact?: string;
  readonly brain: DiscoveredBrain;
  readonly requireDisclosure: boolean;
  readonly pythonBin: string;
  readonly duplexScript: string;
  readonly audioTapBin: string;
  readonly audioRouteBin: string;
  readonly phoneUi: PhoneUi;
}): Promise<CommandResult> {
  const { store, options, ctx, destination, matchedContact, brain, requireDisclosure, phoneUi } = params;
  const callId = `call-live-${String(Date.now())}`;
  const voiceId = options.voiceId || DEFAULT_VOICE_ID;
  const prevRoute = readAudioRoute(params.audioRouteBin);
  const line: MacLineState = {
    store,
    callId,
    phoneUi,
    warn: (text) => ctx.io.writeErr(text),
    askedForHand: false,
    hungUpByHand: false,
  };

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

  let routeSwitched = false;
  let shuttingDown = false;
  let placed = false;
  let stoppedBy = "";
  let ending: Promise<void> | undefined;
  let turnCount = 0;
  let duplex: ReturnType<typeof spawn> | null = null;
  let rl: ReturnType<typeof createInterface> | undefined;

  const restoreAudio = () => {
    if (!routeSwitched) return;
    routeSwitched = false;
    try {
      setAudioRoute(params.audioRouteBin, prevRoute.input, prevRoute.output);
      writeProgress(ctx, `[bluebox] Restored CoreAudio -> input="${prevRoute.input}", output="${prevRoute.output}"\n`);
    } catch (err) {
      ctx.io.writeErr(`[bluebox] Failed restoring CoreAudio: ${String(err)}\n`);
    }
  };

  const writeToDuplex = (payload: Record<string, unknown>) => {
    if (!duplex || duplex.exitCode !== null || !duplex.stdin || duplex.stdin.destroyed || !duplex.stdin.writable) {
      return;
    }
    try {
      duplex.stdin.write(`${JSON.stringify(payload)}\n`);
    } catch {
      return;
    }
  };

  const shutdown = (reason: string): Promise<void> => {
    ending ??= (async () => {
      shuttingDown = true;
      writeProgress(ctx, `[bluebox] Stopping live call (${reason})...\n`);
      await Promise.all([silenceVoice(duplex), placed ? closeMacLine(line) : undefined]);
      restoreAudio();
    })();
    return ending;
  };

  const onSignal = () => {
    line.hungUpByHand ||= line.askedForHand;
    void shutdown("signal");
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  const stopWatching = watchCallStop(store, () => callId, (signal) => {
    stoppedBy = signal.reason;
    line.hungUpByHand ||= signal.hungUpByHand;
    void shutdown(signal.reason);
  });

  try {
    setAudioRoute(params.audioRouteBin, options.outputDevice, prevRoute.output);
    routeSwitched = true;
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

    const duplexExitPromise = new Promise<void>((resolve) => {
      duplex?.once("error", (err) => {
        ctx.io.writeErr(`[bluebox] Duplex process error: ${err.message}\n`);
        resolve();
      });
      duplex?.once("close", () => resolve());
    });

    if (!shuttingDown) {
      await Effect.runPromise(store.markAudioLeaseNeedsHangup(callId));
      placed = true;
      openTelUri(destination, (detail) => void shutdown(`the call could not be started: ${detail}`));
    }

    if (options.autoUi) {
      let pressed = false;
      for (let attempt = 0; attempt < 10 && !shuttingDown; attempt += 1) {
        await Effect.runPromise(Effect.sleep(Duration.millis(attempt === 0 ? 900 : 400)));
        const uiRes = await phoneUi(["press", "--action", "call"]);
        if (uiRes?.ok === true) {
          pressed = true;
          writeProgress(ctx, "[bluebox] Auto-pressed native macOS Call banner via BlueboxHelper AXPress.\n");
          break;
        }
      }
      if (!pressed && !shuttingDown) {
        writeProgress(ctx, "[bluebox] Waiting on native macOS Call confirmation click (enable BlueboxHelper in Accessibility).\n");
      }
    }

    const history: ChatTurnMessage[] = [];
    let busy = false;
    let queuedUtterance = "";
    let assistantTurnsSpoken = 0;

    duplex.stderr?.on("data", (chunk: Buffer) => {
      ctx.io.writeErr(`[duplex] ${chunk.toString("utf8")}`);
    });

    const processCallerUtterance = (heard: string) => {
      if (brain.kind === "chat-relay" || shuttingDown) return;
      busy = true;
      history.push({ role: "user", content: heard });
      if (history.length > MAX_LIVE_HISTORY_TURNS) {
        history.splice(0, history.length - MAX_LIVE_HISTORY_TURNS);
      }
      const turnPrompt = buildTurnSystemPrompt(options.objective, requireDisclosure, assistantTurnsSpoken);
      void generateBrainReply(brain, turnPrompt, history.slice(-12), 42)
        .then(({ spoken, endCall, latencyMs }) => {
          if (spoken !== "" && !shuttingDown) {
            assistantTurnsSpoken += 1;
            history.push({ role: "assistant", content: spoken });
            if (history.length > MAX_LIVE_HISTORY_TURNS) {
              history.splice(0, history.length - MAX_LIVE_HISTORY_TURNS);
            }
            turnCount += 1;
            void Effect.runPromise(
              store.recordCallTurn({ callId, speaker: "TurnAgent", text: spoken }),
            ).catch(() => undefined);
            writeProgress(ctx, `[BRAIN] (${String(latencyMs)}ms) ${spoken}\n`);
            writeToDuplex({ type: "speak", text: spoken, voiceId });
          }
          if (endCall && !shuttingDown) {
            void Effect.runPromise(Effect.sleep(Duration.millis(3500)))
              .then(() => shutdown("caller-goodbye"))
              .catch(() => undefined);
          }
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
        if (evt.type === "spoke") {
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
          turnCount += 1;
          void Effect.runPromise(
            store.recordCallTurn({ callId, speaker: "TurnCaller", text: heard }),
          ).catch(() => undefined);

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

    return {
      ok: true,
      data: {
        callId,
        destination,
        matchedContact: matchedContact ?? null,
        brain,
        turns: turnCount,
      },
      lines: [`Live call ${callId} ${stoppedBy === "" ? "finished (" : `stopped (${stoppedBy}, `}${String(turnCount)} turns).`],
    };
  } finally {
    await shutdown("ended");
    restoreAudio();
    stopWatching();
    rl?.close();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await releaseLiveCallLifecycle({
      store,
      callId,
      destination,
      voiceId,
      objective: options.objective,
      turnCount,
      stoppedBy,
    });
  }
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
      message: 'Usage: bluebox call live --to "<number-or-contact>" [--voice <id>] [--objective <text>] [--dry-run] [--auto-ui]',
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
  const resolvedMode: "MacContinuity" | "Carrier" = options.mode ?? (sipHost ? "Carrier" : "MacContinuity");

  const policy = await Effect.runPromise(store.policyMachine.get());
  const allowed = Policy.liveDialPermitted(
    policy.posture,
    policy.killSwitch,
    policy.allowlist,
    resolved.destination,
    true,
  );
  if (!allowed || options.dryRun) {
    await evaluateLiveDialPolicy(store, resolved.destination, false, resolvedMode);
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

  const systemPrompt = buildTurnSystemPrompt(options.objective, policy.requireDisclosure, 0);
  const env = inspectVoiceEnvironment(options.dataDir);
  const phoneUiBin = resolvePhoneUiBin(options.dataDir);

  if (options.dryRun) {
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
        sipConfigured: Boolean(sipHost && sipUser),
        destination: resolved.destination,
        matchedContact: resolved.matchedContact ?? null,
        voiceId: options.voiceId || DEFAULT_VOICE_ID,
        policyAllowed: allowed,
        needsPerson: true,
        posture: policy.posture,
        brain: discovery.selected,
        phoneUiBinExists: fs.existsSync(phoneUiBin),
        sampleReply: sampleReply ?? null,
      },
      lines: [
        `Dry-run ready [${resolvedMode}] -> ${resolved.matchedContact ? `${resolved.matchedContact} (${resolved.destination})` : resolved.destination}`,
        `  Policy: ${policy.posture} (allowed once a person approves this call with Touch ID or password)`,
        `  Voice:  ${options.voiceId || DEFAULT_VOICE_ID}`,
        `  Brain:  ${discovery.selected.label} (${discovery.selected.model})`,
        ...(sampleReply ? [`  Sample (${String(sampleReply.latencyMs)}ms): "${sampleReply.spoken}"`] : []),
      ],
    };
  }

  if (resolvedMode === "Carrier") {
    if (!sipHost || !sipUser) {
      return {
        ok: false,
        exitCode: 2,
        message: "Carrier SIP mode requires --sip-host / BLUEBOX_SIP_HOST and --sip-user / BLUEBOX_SIP_USER (and BLUEBOX_SIP_PASSWORD).",
      };
    }
    const voicePort = Number.parseInt(process.env.BLUEBOX_VOICE_PORT ?? "4291", 10) || 4291;
    const voiceClient = createCliVoiceClient({
      dataDir: options.dataDir,
      voiceHost: "127.0.0.1",
      voicePort,
      testMode: false,
    });
    const sipRes = await dialSipCall({
      store,
      voiceClient,
      sipHost,
      ...(options.sipPort ? { sipPort: options.sipPort } : {}),
      sipUser,
      sipPassword,
      fromNumber: sipFrom,
      toNumber: resolved.destination,
      voiceId: options.voiceId || DEFAULT_VOICE_ID,
      objective: options.objective,
      approvals: createApprovalDesk(ctx.askPerson),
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

  if (process.platform !== "darwin") {
    return { ok: false, exitCode: 1, message: "Mac Continuity live calling requires macOS." };
  }

  if (discovery.selected.kind === "chat-relay") {
    return {
      ok: false,
      exitCode: 1,
      message:
        'No local LLM or ElizaOS brain detected for standalone Mac Continuity live call. Start one ("bluebox brain start", Ollama, LM Studio, or ElizaOS), pass --llm-url, or drive live calls via MCP/Console Chat-Relay.',
    };
  }

  const pythonBin = process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython;
  if (!fs.existsSync(pythonBin) || !fs.existsSync(env.duplexScript) || !fs.existsSync(env.audioRouteBin)) {
    return {
      ok: false,
      exitCode: 1,
      message: "Missing local voice venv or CoreAudio helpers. Run packages/voice/native/setup-voice-env.sh first.",
    };
  }

  const phoneUi: PhoneUi = (args) => runBlueboxHelper(options.dataDir, args);
  if (!(await Effect.runPromise(canHangUpMacLine(phoneUi)))) {
    return { ok: false, exitCode: 1, message: CANNOT_HANG_UP_MESSAGE };
  }
  const decision = await approveLiveDial(
    store,
    createApprovalDesk(ctx.askPerson),
    resolved.destination,
    options.objective,
  );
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
    requireDisclosure: policy.requireDisclosure,
    pythonBin,
    duplexScript: env.duplexScript,
    audioTapBin: env.audioTapBin,
    audioRouteBin: env.audioRouteBin,
    phoneUi,
  });
}
