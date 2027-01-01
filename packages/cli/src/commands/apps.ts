// spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens / An AI app is connected with one click in Bluebox, and stays connected until the person takes it back"
import fs from "node:fs";
import path from "node:path";
import { defineCommand } from "../runner.ts";

const METHOD = { connect: "POST", disconnect: "DELETE", list: "GET" } as const;

export const appsCommand = defineCommand({
  name: "apps",
  summary: "See which AI agents on this computer have Bluebox, and give it to one of them or take it back",
  usage: "bluebox apps [list | connect [<agent>] | disconnect <agent>] [--data-dir <dir>] [--json]",
  flags: { "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" } },
  run: async ({ flags, positionals }, ctx) => {
    const [{ appThatAsks, createAiApps }, { clientEntry }, { resolveDataDir }] = await Promise.all([import("../ai-apps.ts"), import("./mcp.ts"), import("../context.ts")]);
    const [what = "list", given] = positionals;
    const entry = clientEntry(ctx, resolveDataDir(flags["data-dir"], ctx.cwd));
    if (!Object.hasOwn(METHOD, what) || positionals.length > 2 || entry.command === undefined) return { ok: false, exitCode: 2, message: "Use: pnpm bluebox apps [list | connect [<agent>] | disconnect <agent>]" };
    const app = given ?? (what === "connect" ? appThatAsks(process.env)?.app : undefined);
    if (what !== "list" && app === undefined) return { ok: false, exitCode: 2, message: 'Name the agent. "pnpm bluebox apps" shows the ones on this computer.' };
    const skill = ["skills/bluebox/SKILL.md", "SKILL.md"].map((place) => path.join(ctx.rootDir, place)).find((place) => fs.existsSync(place));
    const answer = await createAiApps({ entry, skill }).answer(METHOD[what as keyof typeof METHOD], { app });
    if (!answer.ok) return { ok: false, exitCode: 1, message: answer.message };
    const { apps } = answer.gives;
    const one = apps.find((each) => each.app === app);
    const lines =
      one === undefined
        ? apps.map((each) => `${each.isConnected ? "connected" : "not yet  "}  ${each.name} (${each.app})`)
        : [one.isConnected ? `${one.name} has Bluebox from its next start on.` : `${one.name} no longer has Bluebox.`];
    return { ok: true, data: { apps }, lines: lines.length === 0 ? ["No AI agent was found on this computer."] : lines };
  },
});
