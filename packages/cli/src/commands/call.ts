import { defineCommand, parsePortFlag } from "../runner.ts";

export const callCommand = defineCommand({
  name: "call",
  summary: "Rehearse, prepare, dial, live-stream, inspect, hang up, or emergency-kill Bluebox phone calls",
  usage: "bluebox call <rehearse|prepare|dial|live|status|hangup|kill-all> [--data-dir <dir>] [--to <number-or-contact>] [--objective <text>] [--voice <id>] [--mode Rehearsal|MacContinuity|Carrier] [--llm-url <url>] [--id <callId>] [--confirm] [--dry-run] [--auto-ui] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    to: { kind: "string", description: "Destination phone number (E.164/NANP) or macOS Contact name (for live)" },
    objective: { kind: "string", description: "Plain-English purpose of the call" },
    voice: { kind: "string", short: "v", description: "Voice ID (default af_heart)" },
    mode: { kind: "string", description: "Call mode: Rehearsal | MacContinuity | Carrier" },
    id: { kind: "string", description: "Call ID (for dial, status, hangup, or prepare)" },
    "idempotency-key": { kind: "string", description: "Optional idempotency key" },
    "caller-turn": { kind: "string", description: "Simulated caller turn for rehearsal" },
    "llm-url": { kind: "string", description: "Explicit OpenAI-compatible brain URL (for call live and rehearse)" },
    "llm-model": { kind: "string", description: "Explicit brain model ID (for call live and rehearse)" },
    "sip-host": { kind: "string", description: "Direct SIP trunk host (Telnyx, Twilio SIP, VoIP.ms, SignalWire)" },
    "sip-port": { kind: "string", description: "Direct SIP trunk UDP port (default 5060)" },
    "sip-user": { kind: "string", description: "Direct SIP trunk username" },
    "sip-from": { kind: "string", description: "Direct SIP caller ID / From number" },
    "bluebox-url": { kind: "string", description: "Bluebox daemon URL (default http://127.0.0.1:4290)" },
    monitor: { kind: "string", description: "Optional local monitor speaker device (omitted by default to keep calls silent and avoid AEC echo)" },
    "audible-tap": { kind: "boolean", description: "Keep tapped Phone/FaceTime audio audible on speakers instead of muting locally" },
    output: { kind: "string", description: "Virtual mic device (default BlackHole 2ch)" },
    "dry-run": { kind: "boolean", description: "Verify contact, policy, and brain latency without dialing" },
    "auto-ui": { kind: "boolean", description: "Attempt non-activating AXPress via bluebox-phone-ui for Phone Call/End" },
    confirm: { kind: "boolean", description: "Explicit human confirmation (for Supervised dial or hangup confirmation)" },
  },
  run: async ({ flags, positionals }, ctx) => {
    const sub = positionals[0] ?? "status";
    if (sub === "live") {
      if (flags.mode !== undefined && flags.mode !== "Carrier" && flags.mode !== "MacContinuity") {
        return {
          ok: false,
          exitCode: 2,
          message: `Invalid --mode "${flags.mode}" for "call live". Use MacContinuity or Carrier.`,
        };
      }
      if (flags["sip-port"] !== undefined) {
        const sipPortCheck = parsePortFlag(flags["sip-port"], 5060, { allowZero: false, flagName: "--sip-port" });
        if (!sipPortCheck.ok) {
          return { ok: false, exitCode: 2, message: sipPortCheck.message };
        }
      }
    }

    const [
      { Call, DEFAULT_VOICE_ID, REHEARSAL_DEFAULT_DESTINATION },
      { createCallOrchestrator },
      { createLiveCallBrain },
      { Effect },
      { createCliTransports, createCliVoiceClient, describeStillRunning, resolveDataDir, withBlueboxStore },
    ] = await Promise.all([
      import("@bluebox/core"),
      import("@bluebox/phone"),
      import("./brain.ts"),
      import("effect"),
      import("../context.ts"),
    ]);

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    return withBlueboxStore(dataDir, async (store) => {
      const orchestrator = createCallOrchestrator({
        store,
        brain: await createLiveCallBrain({
          ...(flags["llm-url"] ? { explicitUrl: flags["llm-url"] } : {}),
          ...(flags["llm-model"] ? { explicitModel: flags["llm-model"] } : {}),
        }),
        transports: createCliTransports(dataDir, createCliVoiceClient({ dataDir })),
      });

      if (sub === "status") {
        const callId = flags.id ?? positionals[1];
        const callState = await Effect.runPromise(store.callMachine.get());
        if (callId) {
          const session = Call.findCall(callState.calls, callId);
          if (session.callId === "") {
            return { ok: false, exitCode: 1, message: `Unknown callId "${callId}"` };
          }
          const record = await Effect.runPromise(store.getCallRecord(callId));
          const turns = await Effect.runPromise(store.listCallTurns(callId));
          return {
            ok: true,
            data: { session, record, turns, audioLeaseOwner: callState.audioLeaseOwner },
            lines: [
              `Call ${session.callId}: ${session.status} (${session.mode} -> ${session.destination}, turns=${String(session.turnCount)})`,
              ...turns.map((t) => `  [${t.speaker}] ${t.text}`),
            ],
          };
        }
        const records = await Effect.runPromise(store.listCalls(50));
        return {
          ok: true,
          data: { audioLeaseOwner: callState.audioLeaseOwner, calls: callState.calls, records },
          lines: [
            `Calls (${String(callState.calls.length)}, audioLeaseOwner=${callState.audioLeaseOwner || "none"}):`,
            ...callState.calls.map((c) => `  ${c.callId} [${c.status}] ${c.mode} -> ${c.destination} (turns=${String(c.turnCount)})`),
          ],
        };
      }

      if (sub === "rehearse") {
        const destination = flags.to ?? positionals[1] ?? REHEARSAL_DEFAULT_DESTINATION;
        const objective = flags.objective ?? "Rehearse local Bluebox assistant call";
        const callerTurns = flags["caller-turn"] ? [flags["caller-turn"]] : ["Hello, how can I help you today?"];
        const result = await Effect.runPromise(
          orchestrator.rehearseCall({
            ...(flags.id ? { callId: flags.id } : {}),
            ...(flags["idempotency-key"] ? { idempotencyKey: flags["idempotency-key"] } : {}),
            destination,
            voiceId: flags.voice ?? DEFAULT_VOICE_ID,
            objective,
            callerTurns,
          }),
        );
        return {
          ok: true,
          data: result,
          lines: [
            `Rehearsal ${result.session.callId} completed (${String(result.turns.length)} turns, ${String(result.synthesizedBytes)}B synthesized)`,
            ...result.turns.map((t) => `  [${t.speaker}] ${t.text}`),
          ],
        };
      }

      if (sub === "prepare") {
        const destination = flags.to ?? positionals[1] ?? "";
        const objective = flags.objective ?? "Prepared call";
        if (destination === "") {
          return { ok: false, exitCode: 2, message: "Usage: bluebox call prepare --to <number> --objective <text>" };
        }
        const modeRaw = flags.mode ?? "MacContinuity";
        if (modeRaw !== "Rehearsal" && modeRaw !== "MacContinuity" && modeRaw !== "Carrier") {
          return { ok: false, exitCode: 2, message: `Invalid mode "${modeRaw}". Use Rehearsal, MacContinuity, or Carrier.` };
        }
        const result = await Effect.runPromise(
          orchestrator.prepareCall({
            ...(flags.id ? { callId: flags.id } : {}),
            ...(flags["idempotency-key"] ? { idempotencyKey: flags["idempotency-key"] } : {}),
            destination,
            voiceId: flags.voice ?? DEFAULT_VOICE_ID,
            mode: modeRaw,
            objective,
          }),
        );
        return {
          ok: true,
          data: { ...result, telUri: `tel:${result.session.destination}` },
          lines: [
            `Prepared ${result.session.callId} (${result.session.mode} -> ${result.session.destination}, deduplicated=${String(result.deduplicated)})`,
          ],
        };
      }

      if (sub === "dial") {
        const callId = flags.id ?? positionals[1] ?? "";
        if (callId === "") {
          return { ok: false, exitCode: 2, message: "Usage: bluebox call dial <callId> [--confirm]" };
        }
        const result = await Effect.runPromise(
          orchestrator.dialCall({ callId, humanConfirmed: flags.confirm }),
        );
        return {
          ok: true,
          data: result,
          lines: [`Dialed ${result.session.callId} (${result.session.status}, mode=${result.session.mode})`],
        };
      }

      if (sub === "live") {
        const { runLiveCallCommand } = await import("./call-live.ts");
        const modeChoice =
          flags.mode === "Carrier" || flags.mode === "MacContinuity" ? flags.mode : undefined;
        const sipPortRes = flags["sip-port"]
          ? parsePortFlag(flags["sip-port"], 5060, { allowZero: false, flagName: "--sip-port" })
          : undefined;
        return runLiveCallCommand(
          store,
          {
            to: flags.to ?? positionals[1] ?? "",
            voiceId: flags.voice ?? DEFAULT_VOICE_ID,
            objective: flags.objective ?? "Hold a natural, helpful phone conversation via Bluebox.",
            blueboxUrl: flags["bluebox-url"] ?? process.env.BLUEBOX_URL ?? "http://127.0.0.1:4290",
            dataDir,
            ...(modeChoice ? { mode: modeChoice } : {}),
            ...(flags["sip-host"] ? { sipHost: flags["sip-host"] } : {}),
            ...(sipPortRes?.ok ? { sipPort: sipPortRes.value } : {}),
            ...(flags["sip-user"] ? { sipUser: flags["sip-user"] } : {}),
            ...(flags["sip-from"] ? { sipFrom: flags["sip-from"] } : {}),
            ...(flags["llm-url"] ? { llmUrl: flags["llm-url"] } : {}),
            ...(flags["llm-model"] ? { llmModel: flags["llm-model"] } : {}),
            confirm: flags.confirm === true,
            dryRun: flags["dry-run"] === true,
            autoUi: flags["auto-ui"] === true,
            audibleTap: flags["audible-tap"] === true,
            ...(flags.monitor ? { monitorDevice: flags.monitor } : {}),
            outputDevice: flags.output ?? "BlackHole 2ch",
          },
          ctx,
        );
      }

      if (sub === "hangup") {
        const callId = flags.id ?? positionals[1] ?? "";
        if (callId === "") {
          return { ok: false, exitCode: 2, message: "Usage: bluebox call hangup <callId> [--confirm]" };
        }
        const result = await Effect.runPromise(
          orchestrator.hangupCall({ callId, hangupConfirmed: flags.confirm }),
        );
        return {
          ok: true,
          data: result,
          lines: [`Ended ${result.session.callId} (status=${result.session.status})`],
        };
      }

      if (sub === "kill-all") {
        const result = await Effect.runPromise(orchestrator.emergencyKillAll("CLI emergency kill-all"));
        if (result.stillRunning.length > 0) {
          return { ok: false, exitCode: 1, message: describeStillRunning(result.stillRunning), data: result };
        }
        return {
          ok: true,
          data: result,
          lines: [
            `Kill switch engaged; terminated ${String(result.killedCallIds.length)} call(s), leaseReleased=${String(result.releasedLease)}`,
          ],
        };
      }

      return { ok: false, exitCode: 2, message: `Unknown call subcommand "${sub}".` };
    });
  },
});
