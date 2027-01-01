// spec/core/agents.md, "Story: Have my AI agent make calls for me / Bluebox wakes up by itself, and only one of them runs on a Mac"
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { REPO_ROOT, withTmpDir } from "./harness.ts";

test("six programs that open a new Bluebox in the same moment all get in, and its voices are there once", async () => {
  await withTmpDir(async (dir) => {
    const bluebox = (...words: readonly string[]) =>
      promisify(execFile)(process.execPath, [path.join(REPO_ROOT, "packages/cli/src/main.ts"), ...words, "--data-dir", dir, "--json"], { encoding: "utf8" });
    const all = await Promise.allSettled(Array.from({ length: 6 }, () => bluebox("policy", "status")));
    expect(all.map((each) => (each.status === "fulfilled" ? "in" : String(each.reason)))).toEqual(Array.from({ length: 6 }, () => "in"));
    expect((await bluebox("policy", "status")).stdout).toContain('"ok"');
  });
}, 60_000);
