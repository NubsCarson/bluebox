import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";
import {
  CoreSpec,
  DEFAULT_VOICE_ID,
  normalizePhoneNumber,
} from "@bluebox/core";
import { searchContacts } from "@bluebox/mcp";
import { type BlueboxStoreHandle } from "@bluebox/phone";
import { inspectVoiceEnvironment } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import {
  discoverLiveBrain,
  generateBrainReply,
  type ChatTurnMessage,
  type DiscoveredBrain,
} from "./brain.ts";
import { resolvePhoneUiBin, runBlueboxHelper } from "./setup.ts";
import { createCliVoiceClient } from "../context.ts";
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
  readonly confirm: boolean;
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
  const raw = execFileSync(routeBin, ["--json"], { encoding: "utf8" });
  const parsed = JSON.parse(raw) as { readonly input?: string; readonly output?: string };
  return {
    input: parsed.input ?? "MacBook Pro Microphone",
    output: parsed.output ?? "MacBook Pro Speakers",
  };
}

function setAudioRoute(routeBin: string, inputDevice: string, outputDevice: string): void {
  execFileSync(routeBin, [inputDevice, outputDevice], { encoding: "utf8" });
}

function tryPhoneUiPress(dataDir: string, action: "call" | "end"): Record<string, unknown> | undefined {
  return runBlueboxHelper(dataDir, ["press", "--action", action]);
}

function formatPolicyDenyReason(
  policy: { readonly killSwitch: boolean; readonly posture: string; readonly allowlist: readonly string[] },
  destination: string,
): string {
  if (policy.killSwitch) return "Kill switch is engaged.";
  if (policy.posture === "LocalSafe") {
    return 'Posture is LocalSafe (switch to Supervised or LiveAutonomous via "bluebox policy posture Supervised").';
  }
  if (!policy.allowlist.includes(destination)) {
    return `Destination ${destination} is not allowlisted (run "bluebox allowlist add ${destination}").`;
  }
  return "Supervised posture requires --confirm.";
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
  readonly phoneUiBin: string;
}): Promise<CommandResult> {
  const { store, options, ctx, destination, matchedContact, brain, requireDisclosure } = params;
  const callId = `call-live-${String(Date.now()).slice(-6)}`;
  const prevRoute = readAudioRoute(params.audioRouteBin);
  let routeSwitched = false;
  let shuttingDown = false;
  let duplex: ReturnType<typeof spawn> | null = null;

  const restoreAudio = () => {
    if (!routeSwitched) return;
    routeSwitched = false;
    try {
      setAudioRoute(params.audioRouteBin, prevRoute.input, prevRoute.output);
      ctx.io.writeOut(`[bluebox] Restored CoreAudio -> input="${prevRoute.input}", output="${prevRoute.output}"\n`);
    } catch (err) {
      ctx.io.writeErr(`[bluebox] Failed restoring CoreAudio: ${String(err)}\n`);
    }
  };

  const shutdown = (reason: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    ctx.io.writeOut(`[bluebox] Stopping live call (${reason})...\n`);
    if (duplex && duplex.exitCode === null) {
      try {
        duplex.stdin?.write(`${JSON.stringify({ type: "stop" })}\n`);
      } catch {
        duplex.kill("SIGTERM");
      }
    }
    if (options.autoUi) {
      tryPhoneUiPress(options.dataDir, "end");
    }
    restoreAudio();
  };

  const onSignal = () => shutdown("signal");
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    setAudioRoute(params.audioRouteBin, options.outputDevice, prevRoute.output);
    routeSwitched = true;
    const targetLabel = matchedContact ? `${matchedContact} (${destination})` : destination;
    ctx.io.writeOut(
      `[bluebox] Live call ${callId} -> ${targetLabel} [brain=${brain.label}, voice=${options.voiceId}, silent=${String(!options.audibleTap)}]\n`,
    );

    const duplexArgs = [
      params.duplexScript,
      "duplex",
      "--bluebox-url",
      options.blueboxUrl,
      "--output-device",
      options.outputDevice,
      "--tap-bin",
      params.audioTapBin,
      "--stt-model",
      "phonon-2",
      "--voice",
      options.voiceId || DEFAULT_VOICE_ID,
      "--call-id",
      callId,
      "--silence-hold-ms",
      "380",
      "--voiced-threshold",
      "0.009",
    ];
    if (options.audibleTap) {
      duplexArgs.push("--no-mute-tap");
    }
    if (options.monitorDevice && options.monitorDevice.trim() !== "") {
      duplexArgs.push("--monitor-device", options.monitorDevice.trim());
    }

    duplex = spawn(params.pythonBin, duplexArgs, { stdio: ["pipe", "pipe", "pipe"] });

    spawn("open", [`tel:${destination}`], { stdio: "ignore", detached: true }).unref();

    if (options.autoUi) {
      let pressed = false;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await Effect.runPromise(Effect.sleep(Duration.millis(attempt === 0 ? 900 : 400)));
        const uiRes = tryPhoneUiPress(options.dataDir, "call");
        if (uiRes?.ok === true) {
          pressed = true;
          ctx.io.writeOut("[bluebox] Auto-pressed native macOS Call banner via BlueboxHelper AXPress.\n");
          break;
        }
      }
      if (!pressed) {
        ctx.io.writeOut("[bluebox] Waiting on native macOS Call confirmation click (enable BlueboxHelper in Accessibility).\n");
      }
    }

    const history: ChatTurnMessage[] = [];
    let busy = false;
    let queuedUtterance = "";
    let turnCount = 0;
    let assistantTurnsSpoken = 0;

    duplex.stderr?.on("data", (chunk: Buffer) => {
      ctx.io.writeErr(`[duplex] ${chunk.toString("utf8")}`);
    });

    const processCallerUtterance = (heard: string) => {
      if (brain.kind === "chat-relay") return;
      busy = true;
      history.push({ role: "user", content: heard });
      const turnPrompt = buildTurnSystemPrompt(options.objective, requireDisclosure, assistantTurnsSpoken);
      void generateBrainReply(brain, turnPrompt, history.slice(-12), 42)
        .then(({ spoken, endCall, latencyMs }) => {
          if (spoken !== "") {
            assistantTurnsSpoken += 1;
            history.push({ role: "assistant", content: spoken });
            turnCount += 1;
            void Effect.runPromise(
              store.recordCallTurn({ callId, speaker: "TurnAgent", text: spoken }),
            ).catch(() => undefined);
            ctx.io.writeOut(`[BRAIN] (${String(latencyMs)}ms) ${spoken}\n`);
            duplex?.stdin?.write(`${JSON.stringify({ type: "speak", text: spoken, voiceId: options.voiceId })}\n`);
          }
          if (endCall) {
            void Effect.runPromise(Effect.sleep(Duration.millis(3500))).then(() => shutdown("caller-goodbye"));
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
      const rl = createInterface({ input: duplex.stdout });
      rl.on("line", (line) => {
        let evt: DuplexEvent;
        try {
          evt = JSON.parse(line) as DuplexEvent;
        } catch {
          return;
        }
        if (evt.type === "ready") {
          ctx.io.writeOut(`[bluebox] Duplex ready (in=${evt.inputSource ?? "tap"}, out=${evt.outputDevice ?? options.outputDevice})\n`);
          return;
        }
        if (evt.type === "spoke") {
          ctx.io.writeOut(`[AI] (${String(evt.ttsLatencyMs ?? 0)}ms TTS) ${evt.text ?? ""}\n`);
          return;
        }
        if (evt.type === "heard" && typeof evt.text === "string") {
          const heard = evt.text.trim();
          const alnum = heard.replace(/[^a-zA-Z0-9]/g, "");
          if (alnum.length < 2 || (typeof evt.audioMs === "number" && evt.audioMs < 220)) {
            return;
          }
          ctx.io.writeOut(`[CALLER] (${String(evt.sttLatencyMs ?? 0)}ms ${evt.engine ?? "stt"}) ${heard}\n`);
          turnCount += 1;
          void Effect.runPromise(
            store.recordCallTurn({ callId, speaker: "TurnCaller", text: heard }),
          ).catch(() => undefined);

          if (busy) {
            queuedUtterance = queuedUtterance ? `${queuedUtterance} ${heard}` : heard;
            return;
          }
          processCallerUtterance(heard);
        }
      });
    }

    await new Promise<void>((resolve) => {
      duplex?.on("close", () => resolve());
    });

    return {
      ok: true,
      data: {
        callId,
        destination,
        matchedContact: matchedContact ?? null,
        brain,
        turns: turnCount,
      },
      lines: [`Live call ${callId} finished (${String(turnCount)} turns).`],
    };
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    restoreAudio();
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
      message: 'Usage: bluebox call live --to "<number-or-contact>" [--voice <id>] [--objective <text>] [--confirm] [--dry-run] [--auto-ui]',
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
  const allowed = CoreSpec.liveDialAllowedByPolicy(
    policy.posture,
    policy.killSwitch,
    policy.allowlist,
    resolved.destination,
    options.confirm,
    resolvedMode,
  );

  if (!allowed) {
    const reason = formatPolicyDenyReason(policy, resolved.destination);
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
        posture: policy.posture,
        brain: discovery.selected,
        phoneUiBinExists: fs.existsSync(phoneUiBin),
        sampleReply: sampleReply ?? null,
      },
      lines: [
        `Dry-run ready [${resolvedMode}] -> ${resolved.matchedContact ? `${resolved.matchedContact} (${resolved.destination})` : resolved.destination}`,
        `  Policy: ${policy.posture} (allowed=${String(allowed)})`,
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
      humanConfirmed: options.confirm,
      ...(options.llmUrl ? { llmUrl: options.llmUrl } : {}),
      ...(options.llmModel ? { llmModel: options.llmModel } : {}),
      onEvent: (line) => ctx.io.writeOut(`${line}\n`),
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
      lines: [`Carrier SIP call ${sipRes.callId} finished (${String(sipRes.turns)} turns).`],
    };
  }

  if (process.platform !== "darwin") {
    return { ok: false, exitCode: 1, message: "Mac Continuity live calling requires macOS." };
  }

  const pythonBin = process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython;
  if (!fs.existsSync(pythonBin) || !fs.existsSync(env.duplexScript) || !fs.existsSync(env.audioRouteBin)) {
    return {
      ok: false,
      exitCode: 1,
      message: "Missing local voice venv or CoreAudio helpers. Run packages/voice/native/setup-voice-env.sh first.",
    };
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
    phoneUiBin,
  });
}
