import os from "node:os";
import path from "node:path";
import { defineCommand, parsePortFlag, type CliContext } from "../runner.ts";

function clientEntry(ctx: CliContext, dataDir: string) {
  const installed = process.env.BLUEBOX_COMMAND ?? "";
  if (installed.startsWith("docker ")) {
    return { type: "http", url: "http://127.0.0.1:4290/mcp" };
  }
  const serve = ["mcp", "--stdio", ...(dataDir === path.join(os.homedir(), ".bluebox") ? [] : ["--data-dir", dataDir])];
  const [node, main] = [process.env.BLUEBOX_MCP_NODE?.trim() ?? "", process.env.BLUEBOX_MCP_MAIN?.trim() ?? ""];
  if (node !== "" && main !== "") {
    return { command: node, args: [main, ...serve] };
  }
  return installed === ""
    ? { command: process.execPath, args: [path.join(ctx.rootDir, "packages/cli/src/main.ts"), ...serve] }
    : { command: installed.replace(/^~(?=\/)/, os.homedir()), args: serve };
}

export const mcpCommand = defineCommand({
  name: "mcp",
  summary: "Start the local stdio MCP server or inspect the 14-tool Bluebox MCP catalog",
  usage: "bluebox mcp [--stdio|--describe|--settings] [--data-dir <dir>] [--voice-port <port>] [--actor <name>] [--human-confirmed] [--test-voice] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    "voice-port": { kind: "string", description: "Warm local voice daemon port (default 4291)" },
    actor: { kind: "string", short: "a", description: "Local stdio client actor label (default stdio-agent)" },
    stdio: { kind: "boolean", description: "Run MCP over stdin/stdout (default mode when --describe is not set)" },
    describe: { kind: "boolean", description: "Print MCP server descriptor and 14-tool catalog without starting stdio loop" },
    settings: { kind: "boolean", description: "Print the MCP settings for this computer, ready to paste into any MCP client" },
    "human-confirmed": { kind: "boolean", description: "Has no effect any more: no flag can say yes for a person. The safety posture decides whether a real call asks in the computer's own sign-in window" },
    "test-voice": { kind: "boolean", description: "Use deterministic in-process WAV/STT voice backend" },
  },
  run: async ({ flags }, ctx) => {
    if (flags.settings) {
      const { resolveDataDir } = await import("../context.ts");
      const settings = { mcpServers: { bluebox: clientEntry(ctx, resolveDataDir(flags["data-dir"], ctx.cwd)) } };
      return { ok: true, data: settings, lines: [JSON.stringify(settings, undefined, 2)] };
    }

    const [
      { MCP_TOOL_DEFINITIONS, describeMcpServer, makeBlueboxRuntimeMcpLayer, startStdioMcpServer },
    ] = await Promise.all([import("@bluebox/mcp")]);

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

    const voicePortCheck = parsePortFlag(flags["voice-port"], 4291, { allowZero: false, flagName: "--voice-port" });
    if (!voicePortCheck.ok) {
      return { ok: false, exitCode: 2, message: voicePortCheck.message };
    }

    const [
      { createApprovalDesk },
      { Effect },
      { createCliTransports, createCliVoiceClient, resolveDataDir, waitForShutdownSignal, withBlueboxStore },
      { connectToRelay },
      { createLiveCallBrain },
    ] = await Promise.all([
      import("@bluebox/phone"),
      import("effect"),
      import("../context.ts"),
      import("../relay.ts"),
      import("./brain.ts"),
    ]);

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const voicePort = voicePortCheck.value;

    await withBlueboxStore(dataDir, async (store) => {
      const voiceClient = createCliVoiceClient({
        dataDir,
        voicePort,
        testMode: flags["test-voice"],
      });
      const layer = makeBlueboxRuntimeMcpLayer({
        store,
        voiceClient,
        relayHub: connectToRelay(dataDir),
        brain: await createLiveCallBrain(),
        approvals: (ctx.makeApprovalDesk ?? createApprovalDesk)(store),
        transports: createCliTransports(dataDir, voiceClient),
      });
      const stdio = await Effect.runPromise(
        Effect.provide(
          startStdioMcpServer({
            actorId: flags.actor ?? "stdio-agent",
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
