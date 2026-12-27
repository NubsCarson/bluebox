// spec/core/link.md, "Story: Reach my own Bluebox from an online agent"
import { defineCommand } from "../runner.ts";

export const connectCommand = defineCommand({
  name: "connect",
  summary: "Let an online agent reach this Bluebox through one web address (off until you connect it)",
  usage: "bluebox connect <code|status|off> [--allow calls,relay,safety] [--json]",
  flags: {
    allow: { kind: "string", description: "Also allow: calls (prepare a call), relay (talk in a live call), safety (read safety settings)" },
  },
  run: () => ({
    ok: false,
    exitCode: 1,
    message: "Links are not open yet. Nothing was connected and nothing was sent.",
  }),
});
