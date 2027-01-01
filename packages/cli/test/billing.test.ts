// spec/core/plans.md, "Story: See what hosting costs"
import { afterEach, describe, expect, test, vi } from "vitest";
import { CLOUD_ITEMS, CLOUD_METERS, Plans } from "@bluebox/core";
import { invokeCli } from "./harness.ts";

describe("The prices a person sees on their own computer", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test("come from the one price list, say what this program costs, and ask nobody", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    const { code, stdout } = await invokeCli(["billing"]);
    expect(code).toBe(0);
    expect(stdout).toContain("Your first call is free. Then $9.99 a month. Whether it is open yet stands here: https://app.blueboxphone.com/plans");
    expect(stdout).toContain("This program costs nothing. The voice, the ears and the brain it uses are the hosted ones. After the first call they are paid from your plan.");
    expect(stdout).toContain("What hosted Bluebox costs:");
    expect(stdout).toContain("Bluebox: $9.99 a month, $9.99 to spend, about 140 minutes of calls, or about 99 minutes of typed speech, 1 copied voice, 1 link\n");
    expect(stdout).toContain("Top-up: $25.00 once, $25.00 to spend, about 350 minutes of calls, or about 250 minutes of typed speech\n");
    expect(stdout).toContain("Top-up: $100.00 once, $100.00 to spend, about 1420 minutes of calls, or about 1000 minutes of typed speech\n");
    expect(stdout).toContain("A call: about 7 cents a minute\n");
    expect(stdout).toContain("$0.10 for 1,000 letters");
    expect(stdout).toContain("$0.0108 a minute");
    expect(stdout).toContain("Thinking: $0.002 for 1,000 tokens in or out, about 750 words\n");

    const json = JSON.parse((await invokeCli(["billing", "plans", "--json"])).stdout) as {
      readonly data: {
        readonly items: readonly { readonly item: Plans.Item; readonly priceCents: number }[];
        readonly prices: readonly { readonly meter: Plans.Meter; readonly unitPriceMicros: number }[];
      };
    };
    expect(json.data.items.map(({ item, priceCents }) => [item, priceCents])).toEqual(
      CLOUD_ITEMS.map((item) => [item, Plans.priceCents(item)]),
    );
    expect(json.data.prices).toEqual(CLOUD_METERS.map((meter) => ({ meter, unitPriceMicros: Plans.unitPriceMicros(meter) })));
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
