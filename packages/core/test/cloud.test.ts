// spec/core/plans.md, "Story: See what hosting costs"; spec/core/link.md, "Story: Reach my own Bluebox from an online agent"
import { describe, expect, test } from "vitest";
import {
  CLOUD_ITEMS,
  CLOUD_KEY_STARTS,
  CLOUD_REFUSALS,
  CLOUD_TOKEN_KINDS,
  LINK_SCOPES,
  Links,
  Plans,
  formatMicros,
  isPermission,
  parseLinkMessage,
  scrubSecrets,
} from "../src/index.vibe";

describe("What the Mac program, the website and the hosted service agree on", () => {
  test("shows every price and every charge in exact dollars", () => {
    expect(CLOUD_ITEMS.map((item) => [item, Plans.priceCents(item), formatMicros(Plans.creditMicros(item))])).toEqual([
      ["Link", 500, "$0.00"],
      ["Pro", 2000, "$20.00"],
      ["Scale", 6000, "$60.00"],
      ["TopUp10", 1000, "$10.00"],
      ["TopUp25", 2500, "$25.00"],
      ["TopUp100", 10000, "$100.00"],
    ]);
    expect(formatMicros(Plans.chargeMicros("SpokenLetters", 1))).toBe("$0.00003");
    expect(formatMicros(Plans.chargeMicros("SpokenLetters", 1_000))).toBe("$0.03");
    expect(formatMicros(Plans.chargeMicros("HeardSeconds", 60))).toBe("$0.006");
    expect(formatMicros(-15_000_000)).toBe("-$15.00");
  });

  test("prices thinking by the token, rounds each kind up to a millionth, and never charges more than was set aside", () => {
    expect(CLOUD_TOKEN_KINDS.map((kind) => [kind, formatMicros(Plans.tokenChargeMicros(kind, 1_000_000))])).toEqual([
      ["TokensRead", "$0.40"],
      ["TokensWritten", "$3.00"],
    ]);
    expect([0, 1, 2, 3, 1_000].map((tokens) => Plans.tokenChargeMicros("TokensRead", tokens))).toEqual([0, 1, 1, 2, 400]);
    expect(Plans.thinkingPriceMicros(1_200, 80)).toBe(720);
    expect(Plans.thinkingHoldMicros(2_000, 1_024)).toBe(800 + 3_072);
    expect(Plans.thinkingChargeMicros(2_000, 1_024, 1_200, 80)).toBe(720);
    expect(Plans.thinkingChargeMicros(100, 5, 50_000, 80)).toBe(Plans.thinkingHoldMicros(100, 5));
    expect(formatMicros(Plans.thinkingHoldMicros(Plans.thinkingRequestBytes, Plans.thinkingAnswerTokens))).toBe("$0.037888");
    expect([Plans.thinkingFits(1, 1), Plans.thinkingFits(64_001, 1), Plans.thinkingFits(1, 4_097), Plans.thinkingFits(0, 1)]).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  test("keeps Scale and the $100 top-up off sale, and sells money for use only while something paid by use is open", () => {
    const offered = (links: boolean, speech: boolean) =>
      CLOUD_ITEMS.filter((item) => Plans.isOffered(item, true, links, speech));
    expect(offered(false, false)).toEqual([]);
    expect(offered(true, false)).toEqual(["Link"]);
    expect(offered(true, true)).toEqual(["Link", "Pro", "TopUp10", "TopUp25"]);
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
