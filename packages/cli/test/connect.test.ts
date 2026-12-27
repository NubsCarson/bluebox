// spec/core/link.md, "Story: Reach my own Bluebox from an online agent"
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { commands, runCli } from "../src/index.ts";

async function bluebox(...argv: string[]): Promise<{ readonly code: number; readonly err: string }> {
  let err = "";
  const root = path.resolve(import.meta.dirname, "../../..");
  const code = await runCli({
    argv,
    commands,
    rootDir: root,
    cwd: root,
    io: { writeOut: () => undefined, writeErr: (text) => (err += text) },
  });
  return { code, err };
}

describe("Bluebox on a person's own computer", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test("connects nothing and calls nobody until links are open", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    const { code, err } = await bluebox("connect", "ABCD-1234");
    expect(code).toBe(1);
    expect(err).toContain("Nothing was connected");
    expect(calls).not.toHaveBeenCalled();
  });

  test("never starts as a hosted service for strangers", async () => {
    vi.stubEnv("BLUEBOX_MODE", "hosted");
    const { code, err } = await bluebox("serve", "--port", "0", "--test-voice");
    expect(code).toBe(2);
    expect(err).toContain("no hosted mode");
  });
});
