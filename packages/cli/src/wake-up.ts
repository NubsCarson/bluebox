// spec/core/agents.md, "Story: Have my AI agent make calls for me / Bluebox wakes up by itself, and only one of them runs on a Mac"
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AgentRules, tryParseJsonRecord } from "@bluebox/core";
import { readTextIfExists } from "@bluebox/voice";
import { Effect } from "effect";
import { readRelay } from "./relay.ts";

const LOG_FILE = "awake.log";
const LOOK_MS = 1_500;
const LOOK_AGAIN = "250 millis";
const LONGEST_START_MS = 30_000;
const LONGEST_GOODBYE_MS = 15_000;
const LONGEST_HELLO_OF_ANOTHER_MS = 5_000;
const PORT_IS_TAKEN = /^Port \d+ is already in use/;

export interface WakeUpAnswer {
  readonly isAwake: boolean;
  readonly why: string;
}

interface Awake {
  readonly calls: number;
}

export async function lookAt(address: string | undefined): Promise<Awake | undefined> {
  if (address === undefined) return undefined;
  try {
    const answer = await fetch(`${address}/health`, { signal: AbortSignal.timeout(LOOK_MS) });
    const said = tryParseJsonRecord(await answer.text());
    return answer.ok && said?.service === "bluebox" ? { calls: typeof said.activeCalls === "number" ? said.activeCalls : 0 } : undefined;
  } catch {
    return undefined;
  }
}

export async function until(isSo: () => Promise<boolean>, longestMs: number): Promise<boolean> {
  for (const end = Date.now() + longestMs; Date.now() < end; await Effect.runPromise(Effect.sleep(LOOK_AGAIN))) if (await isSo()) return true;
  return false;
}

function installedCommand(): string {
  const command = process.env.BLUEBOX_COMMAND ?? "";
  return command.startsWith("docker ") ? "" : command.replace(/^~(?=\/)/, os.homedir());
}

function startOne(command: string, dataDir: string, port: readonly string[]): () => boolean {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const log = fs.openSync(path.join(dataDir, LOG_FILE), "w", 0o600);
  let hasEnded = false;
  const own = dataDir === path.join(os.homedir(), ".bluebox") ? [] : ["--data-dir", dataDir];
  const program = spawn(command, ["serve", ...own, ...port], { detached: true, stdio: ["ignore", log, log], cwd: dataDir });
  program.once("error", () => {
    hasEnded = true;
  });
  program.once("exit", () => {
    hasEnded = true;
  });
  program.unref();
  fs.closeSync(log);
  return () => hasEnded;
}

function lastWords(dataDir: string): string {
  const rows = (readTextIfExists(path.join(dataDir, LOG_FILE)) ?? "").trim().split("\n");
  return (rows.findLast((row) => row.startsWith("error: ")) ?? "").replace(/^error: /, "");
}

export async function wakeBluebox(dataDir: string, root: string): Promise<WakeUpAnswer> {
  const command = installedCommand();
  const mayWake = fs.existsSync(command) && process.env.BLUEBOX_STAY_ASLEEP !== "1";
  const relay = readRelay(dataDir);
  const awake = await lookAt(relay?.url);
  const isOld = relay?.pid !== undefined && relay.root !== undefined && relay.root !== root && path.dirname(relay.root) === path.dirname(root);
  const what = AgentRules.wakeUp(awake !== undefined, isOld, (awake?.calls ?? 0) > 0, mayWake);
  if (what === "UseTheOneThatIsAwake") return { isAwake: true, why: "" };
  if (what === "SayThatItSleeps") return { isAwake: false, why: "" };
  if (what === "ReplaceTheOldOne" && relay?.pid !== undefined) {
    try {
      process.kill(relay.pid, "SIGTERM");
    } catch {
      return { isAwake: true, why: "" };
    }
    if (!(await until(async () => (await lookAt(relay.url)) === undefined, LONGEST_GOODBYE_MS))) return { isAwake: true, why: "" };
  }
  const isUp = async () => (await lookAt(readRelay(dataDir)?.url)) !== undefined;
  const start = async (port: readonly string[]): Promise<WakeUpAnswer> => {
    const hasEnded = startOne(command, dataDir, port);
    const isAwake = (await until(async () => hasEnded() || (await isUp()), LONGEST_START_MS)) && (await isUp());
    return { isAwake, why: isAwake ? "" : lastWords(dataDir) };
  };
  const first = await start([]);
  if (first.isAwake || !PORT_IS_TAKEN.test(first.why)) return first;
  return (await until(isUp, LONGEST_HELLO_OF_ANOTHER_MS)) ? { isAwake: true, why: "" } : start(["--port", "0"]);
}
