// spec/cloud/desk.md, "Story: Stop everything with one switch"; spec/cloud/money.md, "Story: Buy a plan or a top-up and get exactly that / A card that Stripe stopped as stolen puts the account on hold"
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { wasStoppedAsStolen } from "../src/money/payments.vibe";
import { whyItStaysClosed } from "../src/watch/needs.ts";
import { openShop, sessionOf, tell, visitor, wallet, type Shop, type Visitor } from "./shop.ts";

describe("Backend safety guards (desk switch env gate & Stripe highest_risk_level hold)", () => {
  test("whyItStaysClosed blocks speaking, listening, free calls, and signups when settings are missing, and never blocks stopped or links", () => {
    expect(whyItStaysClosed("speakingOpen", {})).toContain("CLOUD_VOICE_KIND, CLOUD_VOICE_API, CLOUD_VOICE_KEY");
    expect(whyItStaysClosed("listeningOpen", {})).toContain("Missing: AI.");
    expect(whyItStaysClosed("signupsOpen", { CLOUD_PUBLIC_URL: "https://app.blueboxphone.com" })).toContain(
      "CLOUD_OWNER_EMAIL, CLOUD_MAIL_FROM",
    );
    expect(
      whyItStaysClosed("freeOpen", {
        CLOUD_VOICE_KIND: "cartesia",
        CLOUD_VOICE_API: "https://api.cartesia.ai",
        CLOUD_VOICE_KEY: "k",
        AI: "here",
        CLOUD_BRAIN_KIND: "cloudflare",
      }),
    ).toBe("");
    expect(whyItStaysClosed("stopped", {})).toBe("");
    expect(whyItStaysClosed("linksOpen", {})).toBe("");
  });

  test("wasStoppedAsStolen holds ONLY on Stripe blocked highest_risk_level, never issuer declines or retry blocks", () => {
    expect(wasStoppedAsStolen({ outcome: { type: "blocked", reason: "highest_risk_level" } })).toBe(true);
    expect(wasStoppedAsStolen({ outcome: { type: "blocked", reason: "previously_declined_do_not_retry" } })).toBe(false);
    expect(wasStoppedAsStolen({ outcome: { type: "blocked", reason: "rule" } })).toBe(false);
    expect(wasStoppedAsStolen({ outcome: { type: "blocked", reason: null } })).toBe(false);
    expect(wasStoppedAsStolen({ outcome: { type: "issuer_declined", reason: "highest_risk_level" } })).toBe(false);
    expect(wasStoppedAsStolen({ outcome: null })).toBe(false);
    expect(wasStoppedAsStolen(null)).toBe(false);
  });

  describe("holdForAStolenCard hangs up active Mac links on active accounts", () => {
    let shop: Shop;
    let eve: Visitor;

    beforeAll(async () => {
      shop = await openShop({ CLOUD_MAIL_FROM: "codes@example.com" });
      eve = await visitor(shop.cloud, "eve");
    }, 60_000);

    afterAll(() => shop.close());

    test("freezes the wallet, closes open orders, and clears connected links on highest_risk_level", async () => {
      const { projects } = await eve.ask("POST /api/cloud/projects", { name: "My Mac" });
      const projectId = projects[0]?.id ?? "";
      const oldConnectedAt = Math.floor(Date.now() / 1000) - 300;
      await shop.cloud.env.DB.prepare(
        `INSERT INTO links (id, project_id, name, created_at, connected_at, start_month, start_requests, start_minutes)
         VALUES ('lnk_stolen_test', ?, 'My Mac', ?, ?, 202701, 0, 0)`,
      )
        .bind(projectId, oldConnectedAt, oldConnectedAt)
        .run();

      const { url } = await eve.ask("POST /api/cloud/checkout", { item: "Bluebox" });
      const session = sessionOf(url);
      const refused = shop.stripe.refuseCard(session, "highest_risk_level");
      expect(await tell(shop, refused)).toBe(200);

      expect(await wallet(eve)).toMatchObject({ frozen: true });
      const link = await shop.cloud.env.DB.prepare("SELECT connected_at AS connectedAt FROM links WHERE id = 'lnk_stolen_test'").first<{
        readonly connectedAt: number | null;
      }>();
      expect(link?.connectedAt).toBeNull();
    });
  });
});
