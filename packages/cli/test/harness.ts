import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

export async function withTmpDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-cli-"));
  try {
    return await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function withServe<T>(
  args: readonly string[],
  run: (server: { readonly url: string; readonly dir: string; readonly output: () => string }) => Promise<T>,
): Promise<T> {
  return withTmpDir(async (dir) => {
    const child = spawn(
      process.execPath,
      [path.join(REPO_ROOT, "packages/cli/src/main.ts"), "serve", "--port", "0", "--data-dir", dir, ...args],
      { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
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
      await exited;
    }
  });
}
