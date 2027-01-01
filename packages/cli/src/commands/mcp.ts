import os from "node:os";
import path from "node:path";
import { LOCAL_FLAG, defineCommand, parsePortFlag, refuseLocalFlags, type CliContext } from "../runner.ts";

export function clientEntry(ctx: CliContext, dataDir: string) {
  const installed = process.env.BLUEBOX_COMMAND ?? "";
  if (installed.startsWith("docker ")) {
    return { type: "http", url: "http://127.0.0.1:4290/mcp" };
  }
  const serve = ["mcp", "--stdio", ...(dataDir === path.join(os.homedir(), ".bluebox") ? [] : ["--data-dir", dataDir])];
  return installed === ""
    ? { command: process.execPath, args: [path.join(ctx.rootDir, "packages/cli/src/main.ts"), ...serve] }
    : { command: installed.replace(/^~(?=\/)/, os.homedir()), args: serve };
}

export const mcpCommand = defineCommand({
  name: "mcp",
  summary: "The door for an AI app on this computer (MCP over stdio), or the list of its tools",
  usage: "bluebox mcp [--stdio|--describe|--settings] [--data-dir <dir>] [--local] [--actor <name>] [--test-voice] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    "voice-port": { kind: "string", description: "Port of the voices on this computer (default 4291, with --local)" },
    actor: { kind: "string", short: "a", description: "Local stdio client actor label (default stdio-agent)" },
    stdio: { kind: "boolean", description: "Run MCP over stdin/stdout (default mode when --describe is not set)" },
    describe: { kind: "boolean", description: "Print what the server is and its tools without starting it" },
    settings: { kind: "boolean", description: "Print the MCP settings for this computer, ready to paste into any MCP client" },
    "test-voice": { kind: "boolean", description: "Use deterministic in-process WAV/STT voice backend" },
    local: LOCAL_FLAG,
  },
  run: async ({ flags }, ctx) => {
    if (flags.settings) {
      const { resolveDataDir } = await import("../context.ts");
      const settings = { mcpServers: { bluebox: clientEntry(ctx, resolveDataDir(flags["data-dir"], ctx.cwd)) } };
      return { ok: true, data: settings, lines: [JSON.stringify(settings, undefined, 2)] };
    }

    const [
      { MCP_TOOL_DEFINITIONS, describeMcpServer, startStdioMcpServer },
    ] = await Promise.all([import("@bluebox/mcp")]);

    if (flags.describe) {
      const descriptor = describeMcpServer("stdio");
      const tools = MCP_TOOL_DEFINITIONS.map((t) => ({ name: t.name, description: t.description, takes: t.inputSchema.properties }));
      return {
        ok: true,
        data: { descriptor, toolCount: tools.length, tools },
        lines: [
          `${descriptor.serverName} (${descriptor.transport}, v${descriptor.version}) — ${String(tools.length)} tools:`,
          ...tools.map((t) => `  ${t.name}`),
        ],
      };
    }

    const refused = flags.local ? undefined : refuseLocalFlags(flags, ["voice-port"]);
    if (refused !== undefined) return refused;
    const voicePortCheck = parsePortFlag(flags["voice-port"], 4291, { allowZero: false, flagName: "--voice-port" });
    if (!voicePortCheck.ok) {
      return { ok: false, exitCode: 2, message: voicePortCheck.message };
    }

    const [{ Effect }, { resolveDataDir, waitForShutdownSignal }, { withMcpTools }] = await Promise.all([import("effect"), import("../context.ts"), import("../mcp-tools.ts")]);
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    await withMcpTools({ dataDir, ctx, local: flags.local, voicePort: voicePortCheck.value, testMode: flags["test-voice"] }, async (layer) => {
      const stdio = await Effect.runPromise(Effect.provide(startStdioMcpServer({ actorId: flags.actor ?? "stdio-agent" }), layer));
      try {
        await waitForShutdownSignal(true);
      } finally {
        await stdio.close();
      }
    });

    return { ok: true, data: { stopped: true }, silentStdout: true };
  },
});
