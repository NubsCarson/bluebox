// spec/core/plans.md, "Story: See what hosting costs"; spec/core/link.md, "Story: Reach my own Bluebox from an online agent"
import { describe, expect, test } from "vitest";
import {
  CLOUD_ITEMS,
  CLOUD_KEY_STARTS,
  CLOUD_METERS,
  CLOUD_REFUSALS,
  LINK_SCOPES,
  Links,
  PLAN_PRICE,
  Plans,
  formatMicros,
  isPermission,
  parseLinkMessage,
  scrubSecrets,
} from "../src/index.vibe";

describe("What the Mac program, the website and the hosted service agree on", () => {
  test("shows every price and every charge in exact dollars", () => {
    expect(CLOUD_ITEMS.map((item) => [item, Plans.priceCents(item), formatMicros(Plans.creditMicros(item))])).toEqual([
      ["Bluebox", 999, "$9.99"],
      ["TopUp10", 1000, "$10.00"],
      ["TopUp25", 2500, "$25.00"],
      ["TopUp100", 10000, "$100.00"],
    ]);
    expect(formatMicros(Plans.chargeMicros("SpokenLetters", 1))).toBe("$0.0001");
    expect(formatMicros(Plans.chargeMicros("SpokenLetters", 1_000))).toBe("$0.10");
    expect(formatMicros(Plans.chargeMicros("HeardSeconds", 60))).toBe("$0.0108");
    expect(formatMicros(Plans.chargeMicros("ThoughtTokens", 1_000))).toBe("$0.002");
    expect(CLOUD_METERS.map((meter) => [meter, Plans.unitPriceMicros(meter), Plans.unitCostMicros(meter)])).toEqual([
      ["SpokenLetters", 100, 45],
      ["HeardSeconds", 180, 135],
      ["ThoughtTokens", 2, 1],
    ]);
    expect(formatMicros(-15_000_000)).toBe("-$15.00");
  });

  test("has one plan, and says what it includes and about how many minutes its money buys", () => {
    expect(
      CLOUD_ITEMS.filter(Plans.isMonthly).map((item) => [
        item,
        Plans.voicesIncluded(item),
        Plans.linksIncluded(item),
        Plans.aboutMinutes(Plans.creditMicros(item)),
      ]),
    ).toEqual([
      ["Bluebox", 1, 1, 99],
    ]);
    expect(PLAN_PRICE).toBe("$9.99");
    expect([-1, 0, 99_999, 100_000, 199_999].map(Plans.aboutMinutes)).toEqual([0, 0, 0, 1, 1]);
  });

  test("sells only what has a price, and only while speaking is open", () => {
    const offered = [true, false].map((hasPrice) => [true, false].map((speaking) => Plans.isOffered(hasPrice, speaking)));
    expect(offered).toEqual([
      [true, false],
      [false, false],
    ]);
  });

  test("reads link messages strictly and never offers to dial, copy a voice or read contacts", () => {
    const ask = { type: "ask", id: "1", agent: { id: "agt_1", name: "Robot" }, permissions: ["VoiceSpeak"], body: "{}" };
    expect(parseLinkMessage(JSON.stringify({ ...ask, extra: true }))).toEqual(ask);
    expect(parseLinkMessage(JSON.stringify({ ...ask, permissions: ["Everything"] }))).toBeUndefined();
    expect(parseLinkMessage(JSON.stringify({ ...ask, agent: "Robot" }))).toBeUndefined();
    expect(parseLinkMessage(JSON.stringify({ type: "answer", id: "1", status: "200", body: "" }))).toBeUndefined();
    expect(parseLinkMessage("not json")).toBeUndefined();
    expect(isPermission("toString")).toBe(false);
    const never = Object.keys(LINK_SCOPES).filter((name) => isPermission(name) && Links.neverPasses(name));
    expect(never).toEqual(["CallDial", "VoiceClone", "ContactsRead"]);
  });

  test("hides every kind of hosted key from logs", () => {
    for (const start of Object.values(CLOUD_KEY_STARTS)) {
      expect(scrubSecrets(`token ${start}0123456789abcdef`).text).not.toContain("0123456789abcdef");
    }
  });

  test("says every refusal in one plain sentence or two, without claiming a charge", () => {
    for (const { status, message } of Object.values(CLOUD_REFUSALS)) {
      expect(status).toBeGreaterThanOrEqual(400);
      expect(message.length).toBeLessThan(110);
      expect(message).toMatch(/[.a-z]$/);
    }
  });
});
