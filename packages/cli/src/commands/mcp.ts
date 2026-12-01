import {
  MCP_TOOL_DEFINITIONS,
  describeMcpServer,
  makeBlueboxRuntimeMcpLayer,
  startStdioMcpServer,
} from "@bluebox/mcp";
import { createChatRelayHub } from "@bluebox/phone";
import { DEFAULT_VOICE_DAEMON_PORT } from "@bluebox/voice";
import { Effect } from "effect";
import {
  createCliVoiceClient,
  resolveDataDir,
  waitForShutdownSignal,
  withBlueboxStore,
} from "../context.ts";
import { defineCommand } from "../runner.ts";

export const mcpCommand = defineCommand({
  name: "mcp",
  summary: "Start the local stdio MCP server or inspect the 14-tool Bluebox MCP catalog",
  usage: "bluebox mcp [--stdio|--describe] [--data-dir <dir>] [--voice-port <port>] [--actor <name>] [--human-confirmed] [--test-voice] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    "voice-port": { kind: "string", description: "Warm local voice daemon port (default 4291)" },
    actor: { kind: "string", short: "a", description: "Local stdio client actor label (default stdio-agent)" },
    stdio: { kind: "boolean", description: "Run MCP over stdin/stdout (default mode when --describe is not set)" },
    describe: { kind: "boolean", description: "Print MCP server descriptor and 14-tool catalog without starting stdio loop" },
    "human-confirmed": { kind: "boolean", description: "Mark local stdio session as human-confirmed" },
    "test-voice": { kind: "boolean", description: "Use deterministic in-process WAV/STT voice backend" },
  },
  run: async ({ flags }, ctx) => {
    if (flags.describe) {
      const descriptor = describeMcpServer("stdio");
      const tools = MCP_TOOL_DEFINITIONS.map((t) => ({ name: t.name, description: t.description }));
      return {
        ok: true,
        data: { descriptor, toolCount: tools.length, tools },
        lines: [
          `${descriptor.serverName} (${descriptor.transport}, v${descriptor.version}) — ${String(tools.length)} tools:`,
          ...tools.map((t) => `  ${t.name}`),
        ],
      };
    }

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const parsedVoicePort = flags["voice-port"] !== undefined ? Number.parseInt(flags["voice-port"], 10) : DEFAULT_VOICE_DAEMON_PORT;
    const voicePort = Number.isFinite(parsedVoicePort) ? parsedVoicePort : DEFAULT_VOICE_DAEMON_PORT;

    await withBlueboxStore(dataDir, async (store) => {
      const voiceClient = createCliVoiceClient({
        dataDir,
        voicePort,
        testMode: flags["test-voice"],
      });
      const relayHub = await Effect.runPromise(createChatRelayHub());
      const layer = makeBlueboxRuntimeMcpLayer({ store, voiceClient, relayHub });
      const stdio = await Effect.runPromise(
        Effect.provide(
          startStdioMcpServer({
            actorId: flags.actor ?? "stdio-agent",
            humanConfirmed: flags["human-confirmed"],
          }),
          layer,
        ),
      );
      try {
        await waitForShutdownSignal(true);
      } finally {
        await stdio.close();
      }
    });

    return { ok: true, data: { stopped: true }, silentStdout: true };
  },
});
