import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { defineCommand, parsePortFlag } from "../runner.ts";

export const consoleCommand = defineCommand({
  name: "console",
  summary: "Open the Control Panel of the running Bluebox server in your browser",
  usage: "bluebox console [--port 4290] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
    port: { kind: "string", short: "p", description: "Port of the running server (found by itself)" },
  },
  run: async ({ flags }, ctx) => {
    const [{ resolveDataDir }, { loadConsoleKey }, { readRelayAddress }] = await Promise.all([
      import("../context.ts"),
      import("../console-api.ts"),
      import("../relay.ts"),
    ]);
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const awakeAt = Number(new URL(readRelayAddress(dataDir) ?? "http://127.0.0.1:4290").port);
    const portCheck = parsePortFlag(flags.port, awakeAt, { allowZero: false, flagName: "--port" });
    if (!portCheck.ok) {
      return { ok: false, exitCode: 2, message: portCheck.message };
    }
    const url = `http://127.0.0.1:${String(portCheck.value)}/console`;
    const key = loadConsoleKey(dataDir);
    const answer = await fetch(new URL("/api/console/snapshot", url), { headers: { "X-Bluebox-Console": key } }).catch(
      () => undefined,
    );
    if (answer?.ok !== true) {
      return {
        ok: false,
        exitCode: 1,
        message: answer
          ? `The server on port ${String(portCheck.value)} does not know this key. If it uses another data folder, name it with --data-dir.`
          : `Bluebox is not running on port ${String(portCheck.value)}. Start it with "pnpm bluebox serve".`,
      };
    }
    const page = await fetch(url).catch(() => undefined);
    if (page?.ok !== true || page.headers.get("content-type")?.includes("text/html") !== true) {
      return {
        ok: false,
        exitCode: 1,
        message: 'The Control Panel page is not built, so there is nothing to open. Run "pnpm build" until it ends without an error, then start "pnpm bluebox serve" again.',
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
