// spec/core/agents.md, "Story: Have my AI agent make calls for me / Whoever wants Bluebox gone gets it gone, and hears what is left"
import { defineCommand } from "../runner.ts";

const named = (names: readonly string[]) => names.join(", ");

export const uninstallCommand = defineCommand({
  name: "uninstall",
  summary: "Take Bluebox off this computer. Without --yes it deletes nothing and says what would go",
  usage: "bluebox uninstall [--yes] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    yes: { kind: "boolean", description: "The person has read what goes and said yes. It cannot be undone" },
  },
  run: async ({ flags }, ctx) => {
    const [{ wayOut }, { clientEntry }, { resolveDataDir }] = await Promise.all([import("../way-out.ts"), import("./mcp.ts"), import("../context.ts")]);
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const { command = "", args = [] } = clientEntry(ctx, dataDir);
    const answer = await wayOut({ dataDir, rootDir: ctx.rootDir, entry: { command, args } }, flags.yes);
    if (!answer.ok) return { ok: false, exitCode: 1, message: answer.message, data: { reason: answer.error } };
    const { calls, agents, plugins, folders, stays, left, isGone, isSignedIn } = answer.gives;
    if (!flags.yes) {
      const lines = [
        "Nothing was deleted yet. Taking Bluebox off this computer deletes for good:",
        `  ${String(calls)} ${calls === 1 ? "call" : "calls"} with every word, the saved names and numbers, and the settings${isSignedIn ? ", with the key of your account" : ""}`,
        ...folders.map((place) => `  ${place}`),
        ...(agents.length === 0 ? [] : [`It also takes Bluebox back from ${named(agents)}.`]),
        ...stays,
        "An AI agent says this to its person first, and waits for their yes. Then: pnpm bluebox uninstall --yes",
      ];
      return { ok: true, data: answer.gives, lines };
    }
    if (!isGone) return { ok: false, exitCode: 1, message: `Bluebox is not gone from this computer. Still there: ${left.length === 0 ? "one that is awake" : named(left)}`, data: answer.gives };
    const lines = [
      "Bluebox is gone from this computer.",
      ...(agents.length === 0 ? [] : [`${named(agents)} no longer ${agents.length === 1 ? "has" : "have"} it, from the next start on.`]),
      ...(plugins.length === 0 ? [] : [`${named(plugins)} got it as a plugin and still ${plugins.length === 1 ? "has" : "have"} that. Take it away there, in the list of plugins.`]),
      ...stays,
    ];
    return { ok: true, data: answer.gives, lines };
  },
});
