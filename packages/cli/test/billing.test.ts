// spec/core/plans.md, "Story: See what hosting costs"
import { afterEach, describe, expect, test, vi } from "vitest";
import { CLOUD_ITEMS, Plans } from "@bluebox/core";
import { invokeCli } from "./harness.ts";

describe("The prices a person sees on their own computer", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test("come from the one price list, say that running it yourself is free, and ask nobody", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    const { code, stdout } = await invokeCli(["billing"]);
    expect(code).toBe(0);
    expect(stdout).toContain("Running Bluebox yourself is free and complete. It needs no account.");
    expect(stdout).toContain("What hosting costs, once it is open:");
    expect(stdout).toContain("Link: $5.00 a month, 1 link\n");
    expect(stdout).toContain("Pro: $20.00 a month, 1 link and $20.00 to spend\n");
    expect(stdout).toContain("Top-up: $25.00 once, $25.00 to spend\n");
    expect(stdout).toContain("Scale: $60.00 a month, 5 links and $60.00 to spend (not for sale yet)");
    expect(stdout).toContain("Top-up: $100.00 once, $100.00 to spend (not for sale yet)");
    expect(stdout).toContain("$0.03 for 1,000 letters");
    expect(stdout).toContain("$0.006 a minute");
    expect(stdout).toContain("Thinking: $0.40 for a million tokens read, $3.00 for a million written");

    const json = JSON.parse((await invokeCli(["billing", "plans", "--json"])).stdout) as {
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
      const { code, stdout, stderr } = await invokeCli(["billing", wanted, "--json"]);
      expect(code).toBe(wanted === "plans" ? 0 : 2);
      expect(stdout + stderr).not.toContain("cli_hosted_secret_must_never_print");
    }
  });
});
