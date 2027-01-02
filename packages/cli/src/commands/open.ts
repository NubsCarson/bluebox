import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { readTextIfExists } from "@bluebox/voice";
import { defineCommand, parsePortFlag } from "../runner.ts";
import { lookAt, until } from "../wake-up.ts";

const LOG_FILE = "awake.log";
const LONGEST_START_MS = 15_000;

function spawnDetachedServe(
  rootDir: string,
  dataDir: string,
  port: number,
  consoleDir: string | undefined,
): () => boolean {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const log = fs.openSync(path.join(dataDir, LOG_FILE), "w", 0o600);
  let hasEnded = false;
  const entry = path.join(rootDir, "packages/cli/src/main.ts");
  const args = [
    entry,
    "serve",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--data-dir",
    dataDir,
    ...(consoleDir ? ["--console-dir", consoleDir] : []),
  ];
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: ["ignore", log, log],
    cwd: dataDir,
  });
  child.once("error", () => {
    hasEnded = true;
  });
  child.once("exit", () => {
    hasEnded = true;
  });
  child.unref();
  fs.closeSync(log);
  return () => hasEnded;
}

function lastServeError(dataDir: string): string {
  const rows = (readTextIfExists(path.join(dataDir, LOG_FILE)) ?? "").trim().split("\n");
  return (rows.findLast((row) => row.startsWith("error: ")) ?? "").replace(/^error: /, "");
}

export const openCommand = defineCommand({
  name: "open",
  summary: "Start Bluebox if needed and open the Control Panel in your browser",
  usage: "bluebox open [--port 4290] [--data-dir <dir>] [--console-dir <dir>] [--no-open] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
    port: { kind: "string", short: "p", description: "Port of the local Bluebox server (default 4290)" },
    "console-dir": { kind: "string", description: "Static directory for built apps/console/dist" },
    "no-open": { kind: "boolean", description: "Ensure Bluebox is running without launching the browser" },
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
    const baseUrl = `http://127.0.0.1:${String(portCheck.value)}`;
    const url = `${baseUrl}/console`;
    let started = false;
    if ((await lookAt(baseUrl)) === undefined) {
      const hasEnded = spawnDetachedServe(ctx.rootDir, dataDir, portCheck.value, flags["console-dir"]);
      const isUp = async () => (await lookAt(baseUrl)) !== undefined;
      const ready = (await until(async () => hasEnded() || (await isUp()), LONGEST_START_MS)) && (await isUp());
      if (!ready) {
        const why = lastServeError(dataDir);
        return {
          ok: false,
          exitCode: 1,
          message: why || `Bluebox did not start on port ${String(portCheck.value)}. Check ${path.join(dataDir, LOG_FILE)}.`,
        };
      }
      started = true;
    }
    const key = loadConsoleKey(dataDir);
    const answer = await fetch(`${baseUrl}/api/console/snapshot`, {
      headers: { "X-Bluebox-Console": key },
    }).catch(() => undefined);
    if (answer?.ok !== true) {
      return {
        ok: false,
        exitCode: 1,
        message: answer
          ? `The server on port ${String(portCheck.value)} does not know this key. If it uses another data folder, name it with --data-dir.`
          : `Bluebox is not answering on port ${String(portCheck.value)}.`,
      };
    }
    const page = await fetch(url).catch(() => undefined);
    if (page?.ok !== true || page.headers.get("content-type")?.includes("text/html") !== true) {
      return {
        ok: false,
        exitCode: 1,
        message: 'The Control Panel page is not built, so there is nothing to open. Run "pnpm build" until it ends without an error, then run "pnpm bluebox open" again.',
      };
    }
    const link = `${url}#key=${key}`;
    if (flags["no-open"] || process.platform !== "darwin") {
      return {
        ok: true,
        data: { url, started, opened: false },
        lines: [
          flags["no-open"]
            ? (started ? `Started Bluebox at ${url}.` : `Bluebox is running at ${url}.`)
            : `Open this link in your browser: ${link}`,
        ],
      };
    }
    await promisify(execFile)("open", [link]);
    return {
      ok: true,
      data: { url, started, opened: true },
      lines: [started ? `Started Bluebox and opened ${url} in your browser.` : `Opened ${url} in your browser.`],
    };
  },
});
