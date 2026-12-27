// spec/core/plans.md, "Story: See what hosting costs"
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CLOUD_ITEMS, Plans } from "@bluebox/core";
import { commands, runCli } from "../src/index.ts";

async function bluebox(...argv: string[]): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  let out = "";
  let err = "";
  const root = path.resolve(import.meta.dirname, "../../..");
  const code = await runCli({
    argv,
    commands,
    rootDir: root,
    cwd: root,
    io: { writeOut: (text) => (out += text), writeErr: (text) => (err += text) },
  });
  return { code, out, err };
}

describe("The prices a person sees on their own computer", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test("come from the one price list, say that running it yourself is free, and ask nobody", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    const { code, out } = await bluebox("billing");
    expect(code).toBe(0);
    expect(out).toContain("Running Bluebox yourself is free and complete. It needs no account.");
    expect(out).toContain("What hosting costs, once it is open:");
    expect(out).toContain("Link: $5.00 a month, 1 link\n");
    expect(out).toContain("Pro: $20.00 a month, 1 link and $20.00 to spend\n");
    expect(out).toContain("Top-up: $25.00 once, $25.00 to spend\n");
    expect(out).toContain("Scale: $60.00 a month, 5 links and $60.00 to spend (not for sale yet)");
    expect(out).toContain("Top-up: $100.00 once, $100.00 to spend (not for sale yet)");
    expect(out).toContain("$0.03 for 1,000 letters");
    expect(out).toContain("$0.006 a minute");

    const json = JSON.parse((await bluebox("billing", "plans", "--json")).out) as {
      readonly data: { readonly items: readonly { readonly item: Plans.Item; readonly priceCents: number }[] };
    };
    expect(json.data.items.map(({ item, priceCents }) => [item, priceCents])).toEqual(
      CLOUD_ITEMS.map((item) => [item, Plans.priceCents(item)]),
    );
    expect(calls).not.toHaveBeenCalled();
  });

  test("never print a Stripe secret, and offer no hosted mode to check", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "cli_hosted_secret_must_never_print");
    vi.stubEnv("BLUEBOX_MODE", "hosted");
    for (const wanted of ["plans", "status", "check"]) {
      const { code, out, err } = await bluebox("billing", wanted, "--json");
      expect(code).toBe(wanted === "plans" ? 0 : 2);
      expect(out + err).not.toContain("cli_hosted_secret_must_never_print");
    }
  });
});
