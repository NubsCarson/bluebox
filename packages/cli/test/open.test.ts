// spec/policy/index.md, "Story: Keep keys sealed and a true record of every call"
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import { loadConsoleKey } from "../src/console-api.ts";
import { invokeCli, withTmpDir } from "./harness.ts";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

describe('bluebox open starts the local server if needed and opens the Control Panel (spec/policy/index.md, "Story: Keep keys sealed and a true record of every call")', () => {
  test("starts bluebox serve in the background once, opens the Control Panel without leaking its key, and reuses the running server", async () => {
    await withTmpDir(async (dir) => {
      const pageDir = path.join(dir, "console");
      fs.mkdirSync(pageDir, { recursive: true });
      fs.writeFileSync(path.join(pageDir, "index.html"), "<!doctype html><title>Bluebox</title>");
      const openedFile = path.join(dir, "opened.txt");
      fs.writeFileSync(path.join(dir, "open"), `#!/bin/sh\nprintf %s "$1" > "${openedFile}"\n`, { mode: 0o755 });
      const port = await freePort();
      vi.stubEnv("PATH", `${dir}:${process.env.PATH ?? ""}`);
      try {
        const first = await invokeCli(["open", "--port", String(port), "--data-dir", dir, "--console-dir", pageDir, "--json"]);
        expect(first.code).toBe(0);
        expect(first.json).toMatchObject({
          ok: true,
          data: { url: `http://127.0.0.1:${String(port)}/console`, started: true, opened: process.platform === "darwin" },
        });
        const key = loadConsoleKey(dir);
        expect(first.stdout).not.toContain(key);
        if (process.platform === "darwin") {
          expect(fs.readFileSync(openedFile, "utf8")).toBe(`http://127.0.0.1:${String(port)}/console#key=${key}`);
        }

        fs.rmSync(openedFile, { force: true });
        const second = await invokeCli(["open", "--port", String(port), "--data-dir", dir, "--console-dir", pageDir, "--no-open", "--json"]);
        expect(second.code).toBe(0);
        expect(second.json).toMatchObject({
          ok: true,
          data: { url: `http://127.0.0.1:${String(port)}/console`, started: false, opened: false },
        });
        expect(second.stdout).not.toContain(key);
        expect(fs.existsSync(openedFile)).toBe(false);
      } finally {
        await invokeCli(["quit", "--data-dir", dir, "--json"]).catch(() => undefined);
        vi.unstubAllEnvs();
      }
    });
  }, 30_000);
});
