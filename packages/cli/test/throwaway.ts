import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { commands, runCli } from "../src/index.ts";

export const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

export interface Throwaway {
  readonly url: string;
  readonly dir: string;
  readonly output: () => string;
}

export async function withFolder<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-throwaway-"));
  try {
    return await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function serveIn<T>(
  dir: string,
  args: readonly string[],
  run: (server: Throwaway) => Promise<T>,
): Promise<T> {
  const child = spawn(
    process.execPath,
    [path.join(REPO_ROOT, "packages/cli/src/main.ts"), "serve", "--port", "0", "--test-voice", "--data-dir", dir, ...args],
    { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const read = (chunk: Buffer) => {
        output += chunk.toString("utf8");
        const listening = /listening on (http:\S+)[\s\S]*Telephony/.exec(output)?.[1];
        if (listening) resolve(listening);
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.once("exit", () => reject(new Error(`bluebox serve stopped: ${output}`)));
    });
    return await run({ url, dir, output: () => output });
  } finally {
    child.kill("SIGTERM");
    await ended;
  }
}

export async function bluebox(...argv: string[]): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  let out = "";
  let err = "";
  const code = await runCli({
    argv,
    commands,
    rootDir: REPO_ROOT,
    cwd: REPO_ROOT,
    io: { writeOut: (text) => (out += text), writeErr: (text) => (err += text) },
  });
  return { code, out, err };
}

export function knock(
  url: string,
  init: { readonly method?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: string } = {},
): Promise<{ readonly status: number; readonly body: string }> {
  return new Promise((resolve, reject) => {
    const request = http.request(url, { method: init.method ?? "GET", headers: init.headers }, (response) => {
      let body = "";
      response.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
    });
    request.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode ?? 0, body: "" });
    });
    request.on("error", reject);
    request.end(init.body);
  });
}
