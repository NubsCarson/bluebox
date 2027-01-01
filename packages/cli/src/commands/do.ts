// spec/core/agents.md, "Story: Have my AI agent make calls for me"
import { LOCAL_FLAG, defineCommand } from "../runner.ts";

export const doCommand = defineCommand({
  name: "do",
  summary: "Use one tool of Bluebox from a shell, for an AI agent that has no MCP door to it yet, such as: pnpm bluebox do setup_next",
  usage: 'bluebox do <tool> [\'{"who":"Luigi\\\'s in Dayton","what":"a table for 4 on Friday at 7"}\'] [--until-over] [--data-dir <dir>]',
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    actor: { kind: "string", short: "a", description: "Name of the agent that asks (found by itself for most of them)" },
    "until-over": { kind: "boolean", description: "For call_status: say nothing until the call is over or the person has to press Call, then say which. Run it in the background and do other work" },
    local: LOCAL_FLAG,
  },
  run: async ({ flags, positionals }, ctx) => {
    const [tool = "", given = "{}"] = positionals;
    const [{ MCP_TOOL_DEFINITIONS, executeMcpToolAsCallResult }, { Effect }, { AgentRules, tryParseJsonRecord }, { resolveDataDir }, { withMcpTools }, { nameOfTheAgent }] = await Promise.all([
      import("@bluebox/mcp"),
      import("effect"),
      import("@bluebox/core"),
      import("../context.ts"),
      import("../mcp-tools.ts"),
      import("../ai-apps.ts"),
    ]);
    const asked = tryParseJsonRecord(given);
    if (tool === "" || asked === undefined || positionals.length > 2) {
      const names = MCP_TOOL_DEFINITIONS.map(({ name }) => name).join(", ");
      return { ok: false, exitCode: 2, message: `Use: pnpm bluebox do <tool> '<one JSON object>'. The tools are ${names}. What each one takes: pnpm bluebox mcp --describe --json` };
    }
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const actorId = flags.actor ?? (nameOfTheAgent(process.env) || "An AI agent");
    const untilOver = flags["until-over"] && tool === "call_status";
    const { text, isError } = await withMcpTools({ dataDir, ctx, local: flags.local }, async (layer) => {
      for (;;) {
        const answer = await Effect.runPromise(Effect.provide(executeMcpToolAsCallResult({ actorId }, tool, untilOver ? { ...asked, waitSeconds: AgentRules.longestWaitSeconds } : asked), layer));
        const said = answer.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
        const { isOver, needsAPress } = tryParseJsonRecord(said) ?? {};
        if (!untilOver || answer.isError === true || isOver !== false || needsAPress === true) return { text: said, isError: answer.isError === true };
      }
    });
    if (!isError) ctx.io.writeOut(`${text}\n`);
    return isError ? { ok: false, exitCode: 1, message: text, data: tryParseJsonRecord(text) } : { ok: true, data: null, silentStdout: true };
  },
});
