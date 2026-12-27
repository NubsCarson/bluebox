import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { defineCommand, parsePortFlag } from "../runner.ts";

export const consoleCommand = defineCommand({
  name: "console",
  summary: "Open the Control Panel of the running Bluebox server in your browser",
  usage: "bluebox console [--port 4290] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
    port: { kind: "string", short: "p", description: "Port of the running server (default 4290)" },
  },
  run: async ({ flags }, ctx) => {
    const portCheck = parsePortFlag(flags.port, 4290, { allowZero: false, flagName: "--port" });
    if (!portCheck.ok) {
      return { ok: false, exitCode: 2, message: portCheck.message };
    }
    const [{ resolveDataDir }, { loadConsoleKey }] = await Promise.all([
      import("../context.ts"),
      import("../console-api.ts"),
    ]);
    const url = `http://127.0.0.1:${String(portCheck.value)}/console`;
    const key = loadConsoleKey(resolveDataDir(flags["data-dir"], ctx.cwd));
    const answer = await fetch(new URL("/api/console/snapshot", url), { headers: { "X-Bluebox-Console": key } }).catch(
      () => undefined,
    );
    if (answer?.ok !== true) {
      return {
        ok: false,
        exitCode: 1,
        message: answer
          ? `The server on port ${String(portCheck.value)} does not know this key. If it uses another data folder, name it with --data-dir.`
          : `Bluebox is not running on port ${String(portCheck.value)}. Start it with "bluebox serve".`,
      };
    }
    const link = `${url}#key=${key}`;
    if (process.platform !== "darwin") {
      return { ok: true, data: { url, opened: false }, lines: [`Open this link in your browser: ${link}`] };
    }
    await promisify(execFile)("open", [link]);
    return { ok: true, data: { url, opened: true }, lines: [`Opened ${url} in your browser.`] };
  },
});
