// spec/core/agents.md, "Story: Have my AI agent make calls for me / Whoever wants Bluebox gone gets it gone, and hears what is left"
import { defineCommand } from "../runner.ts";

export const quitCommand = defineCommand({
  name: "quit",
  summary: "Let Bluebox sleep: nothing runs and no call is picked up until somebody asks it for something again",
  usage: "bluebox quit [--data-dir <dir>] [--json]",
  flags: { "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" } },
  run: async ({ flags }, ctx) => {
    const [{ goToSleep }, { resolveDataDir }] = await Promise.all([import("../way-out.ts"), import("../context.ts")]);
    const answer = await goToSleep(resolveDataDir(flags["data-dir"], ctx.cwd));
    if (!answer.ok) return { ok: false, exitCode: 1, message: answer.message, data: { reason: answer.error } };
    const again = "It wakes up by itself when you or your AI agent ask it for something. Nothing was deleted.";
    return { ok: true, data: answer.gives, lines: [answer.gives.wasAwake ? "Bluebox sleeps now. It picks up no calls." : "Bluebox was asleep already.", again] };
  },
});
