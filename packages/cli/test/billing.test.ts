// spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveHostedBillingConfig } from "@bluebox/core";
import type { RawHttpRequest } from "@bluebox/mcp";
import { describe, expect, test } from "vitest";
import {
  buildStripeSignatureHeader,
  commands,
  computeStripeWebhookSignature,
  createBillingCommand,
  createHostedBillingHttpHandler,
  createHostedBillingLedger,
  parseStripeSignatureHeader,
  runCli,
  verifyStripeWebhookSignature,
  type RegisteredCommand,
} from "../src/index.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

function makeRawRequest(options: {
  readonly method: string;
  readonly pathname: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly rawBody?: string;
}): RawHttpRequest {
  return {
    method: options.method,
    url: options.pathname,
    pathname: options.pathname,
    searchParams: {},
    headers: options.headers ?? {},
    rawBody: options.rawBody ?? "",
    incoming: {} as RawHttpRequest["incoming"],
    response: {} as RawHttpRequest["response"],
  };
}

async function invokeCli(
  argv: readonly string[],
  customCommands: readonly RegisteredCommand[] = commands,
): Promise<{
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly json?: Record<string, unknown>;
}> {
  let stdout = "";
  let stderr = "";
  const code = await runCli({
    argv,
    commands: customCommands,
    rootDir: REPO_ROOT,
    cwd: REPO_ROOT,
    io: {
      writeOut: (text) => {
        stdout += text;
      },
      writeErr: (text) => {
        stderr += text;
      },
    },
  });
  let json: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      json = parsed as Record<string, unknown>;
    }
  } catch {
    json = undefined;
  }
  return { code, stdout, stderr, ...(json ? { json } : {}) };
}

describe('Stripe webhook HMAC-SHA256 verification & hosted billing (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', () => {
  const testSecret = "bluebox_offline_webhook_hmac_signing_key_001";
  const sampleBody = JSON.stringify({
    id: "evt_bluebox_001",
    type: "invoice.paid",
    data: {
      object: {
        amount_paid: 2000,
        metadata: { project_id: "proj-alpha", bluebox_plan_id: "pro" },
      },
    },
  });

  test("verifies valid, rotated, expired, future, tampered, and malformed Stripe-Signature headers offline", () => {
    const nowSec = 1_750_000_000;
    const validHeader = buildStripeSignatureHeader(sampleBody, testSecret, nowSec - 15);
    const parsed = parseStripeSignatureHeader(validHeader);
    expect(parsed.ok).toBe(true);

    const valid = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: validHeader,
      webhookSecret: testSecret,
      nowSec,
      toleranceSec: 300,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.timestampSec).toBe(nowSec - 15);
    }

    const oldDigest = computeStripeWebhookSignature(sampleBody, "old_rotated_secret", nowSec - 5);
    const activeDigest = computeStripeWebhookSignature(sampleBody, testSecret, nowSec - 5);
    const rotatedHeader = `t=${String(nowSec - 5)},v1=${oldDigest},v1=${activeDigest}`;
    const rotatedResult = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: rotatedHeader,
      webhookSecret: testSecret,
      nowSec,
    });
    expect(rotatedResult.ok).toBe(true);

    const expiredHeader = buildStripeSignatureHeader(sampleBody, testSecret, nowSec - 301);
    const expired = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: expiredHeader,
      webhookSecret: testSecret,
      nowSec,
      toleranceSec: 300,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.code).toBe("TIMESTAMP_EXPIRED");
    }

    const futureHeader = buildStripeSignatureHeader(sampleBody, testSecret, nowSec + 305);
    const future = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: futureHeader,
      webhookSecret: testSecret,
      nowSec,
      toleranceSec: 300,
    });
    expect(future.ok).toBe(false);
    if (!future.ok) {
      expect(future.code).toBe("TIMESTAMP_FUTURE");
    }

    const tamperedBody = sampleBody.replace("2000", "999999");
    const tampered = verifyStripeWebhookSignature({
      rawBody: tamperedBody,
      signatureHeader: validHeader,
      webhookSecret: testSecret,
      nowSec,
    });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) {
      expect(tampered.code).toBe("SIGNATURE_MISMATCH");
    }

    const wrongSecret = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: validHeader,
      webhookSecret: "wrong_signing_key",
      nowSec,
    });
    expect(wrongSecret.ok).toBe(false);
    if (!wrongSecret.ok) {
      expect(wrongSecret.code).toBe("SIGNATURE_MISMATCH");
    }

    const missingHeader = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: undefined,
      webhookSecret: testSecret,
      nowSec,
    });
    expect(missingHeader.ok).toBe(false);
    if (!missingHeader.ok) {
      expect(missingHeader.code).toBe("INVALID_SIGNATURE_HEADER");
    }

    const malformedHex = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: `t=${String(nowSec)},v1=not-hex`,
      webhookSecret: testSecret,
      nowSec,
    });
    expect(malformedHex.ok).toBe(false);
    if (!malformedHex.ok) {
      expect(malformedHex.code).toBe("INVALID_SIGNATURE_HEADER");
    }

    const missingSecret = verifyStripeWebhookSignature({
      rawBody: sampleBody,
      signatureHeader: validHeader,
      webhookSecret: "",
      nowSec,
    });
    expect(missingSecret.ok).toBe(false);
    if (!missingSecret.ok) {
      expect(missingSecret.code).toBe("MISSING_WEBHOOK_SECRET");
    }
  });

  test("tracks idempotent inflows, rollover top-ups, daily spend caps, and dispute-reversal freezes", () => {
    const config = resolveHostedBillingConfig({
      BLUEBOX_MODE: "hosted",
      BLUEBOX_PUBLIC_URL: "https://blueboxphone.com",
      STRIPE_SECRET_KEY: "offline-stripe-secret",
      STRIPE_WEBHOOK_SECRET: testSecret,
      ENFORCE_NET_INFLOW_POOL: "true",
      PROJECT_DAILY_SPEND_CAP_CENTS: "1500",
      BLUEBOX_DISPUTE_RESERVE_BPS: "1500",
    });
    const ledger = createHostedBillingLedger({ config });

    const beforeFunding = ledger.authorizeSpend({
      projectId: "proj-alpha",
      operation: "hosted-telephony",
      estimatedCostCents: 100,
      utcDay: "2026-12-26",
    });
    expect(beforeFunding.allowed).toBe(false);

    const sub = ledger.applyStripeEvent({
      id: "evt_sub_1",
      type: "invoice.paid",
      data: {
        object: {
          amount_paid: 2000,
          metadata: { project_id: "proj-alpha", bluebox_plan_id: "pro" },
        },
      },
    });
    expect(sub.applied).toBe(true);
    expect(sub.duplicate).toBe(false);
    expect(sub.pool.spendableNetPoolCents).toBe(1700);

    const dupSub = ledger.applyStripeEvent({
      id: "evt_sub_1",
      type: "invoice.paid",
      data: { object: { amount_paid: 2000 } },
    });
    expect(dupSub.duplicate).toBe(true);
    expect(dupSub.pool.settledInflowCents).toBe(2000);

    const topUp = ledger.applyStripeEvent({
      id: "evt_topup_1",
      type: "checkout.session.completed",
      data: {
        object: {
          payment_status: "paid",
          amount_total: 1000,
          metadata: { project_id: "proj-alpha", bluebox_topup_id: "topup-10" },
        },
      },
    });
    expect(topUp.applied).toBe(true);
    expect(topUp.pool.settledInflowCents).toBe(3000);
    expect(topUp.pool.disputeReserveCents).toBe(450);
    expect(topUp.pool.spendableNetPoolCents).toBe(2550);
    expect(ledger.snapshot().rolloverTopUpCentsByProject["proj-alpha"]).toBe(1000);
    expect(ledger.snapshot().activePlans["proj-alpha"]).toBe("pro");

    const day1Spend = ledger.authorizeSpend({
      projectId: "proj-alpha",
      operation: "hosted-tts",
      estimatedCostCents: 1500,
      utcDay: "2026-12-26",
    });
    expect(day1Spend.allowed).toBe(true);
    expect(ledger.getProjectDailySpentCents("proj-alpha", "2026-12-26")).toBe(1500);

    const day1OverCap = ledger.authorizeSpend({
      projectId: "proj-alpha",
      operation: "hosted-tts",
      estimatedCostCents: 1,
      utcDay: "2026-12-26",
    });
    expect(day1OverCap.allowed).toBe(false);
    if (!day1OverCap.allowed) {
      expect(day1OverCap.code).toBe("DAILY_SPEND_CAP_EXCEEDED");
    }

    const dispute = ledger.applyStripeEvent({
      id: "evt_dispute_1",
      type: "charge.dispute.created",
      data: { object: { amount: 1500 } },
    });
    expect(dispute.applied).toBe(true);
    expect(dispute.pool.netInflowCents).toBe(1500);
    expect(dispute.pool.disputeReserveCents).toBe(225);
    expect(dispute.pool.spendableNetPoolCents).toBe(-225);

    const day2Blocked = ledger.authorizeSpend({
      projectId: "proj-alpha",
      operation: "hosted-stt",
      estimatedCostCents: 50,
      utcDay: "2026-12-27",
    });
    expect(day2Blocked.allowed).toBe(false);
    if (!day2Blocked.allowed) {
      expect(day2Blocked.code).toBe("NET_INFLOW_POOL_EXHAUSTED");
    }

    const reinstated = ledger.applyStripeEvent({
      id: "evt_dispute_won_1",
      type: "charge.dispute.funds_reinstated",
      data: { object: { amount: 1500 } },
    });
    expect(reinstated.pool.spendableNetPoolCents).toBe(1050);

    const day2Admitted = ledger.authorizeSpend({
      projectId: "proj-alpha",
      operation: "hosted-stt",
      estimatedCostCents: 50,
      utcDay: "2026-12-27",
    });
    expect(day2Admitted.allowed).toBe(true);
  });

  test("rejects unpaid checkout sessions and $0 coupon/trial events from crediting net-inflow pool", () => {
    const config = resolveHostedBillingConfig({
      BLUEBOX_MODE: "hosted",
      BLUEBOX_PUBLIC_URL: "https://blueboxphone.com",
      STRIPE_SECRET_KEY: "offline-stripe-secret",
      STRIPE_WEBHOOK_SECRET: testSecret,
      ENFORCE_NET_INFLOW_POOL: "true",
      PROJECT_DAILY_SPEND_CAP_CENTS: "2500",
      BLUEBOX_DISPUTE_RESERVE_BPS: "1500",
    });
    const ledger = createHostedBillingLedger({ config });

    const unpaidCheckout = ledger.applyStripeEvent({
      id: "evt_checkout_unpaid_1",
      type: "checkout.session.completed",
      data: {
        object: {
          payment_status: "unpaid",
          amount_total: 2500,
          metadata: { project_id: "proj-beta", bluebox_plan_id: "pro", bluebox_topup_id: "topup-25" },
        },
      },
    });
    expect(unpaidCheckout.applied).toBe(false);
    expect(unpaidCheckout.deltaInflowCents).toBe(0);
    expect(unpaidCheckout.pool.settledInflowCents).toBe(0);
    expect(ledger.snapshot().activePlans["proj-beta"]).toBeUndefined();
    expect(ledger.snapshot().rolloverTopUpCentsByProject["proj-beta"]).toBeUndefined();

    const zeroInvoice = ledger.applyStripeEvent({
      id: "evt_invoice_zero_1",
      type: "invoice.paid",
      data: {
        object: {
          amount_paid: 0,
          metadata: { project_id: "proj-beta", bluebox_plan_id: "scale" },
        },
      },
    });
    expect(zeroInvoice.applied).toBe(false);
    expect(zeroInvoice.deltaInflowCents).toBe(0);
    expect(zeroInvoice.pool.settledInflowCents).toBe(0);

    const zeroCheckout = ledger.applyStripeEvent({
      id: "evt_checkout_zero_1",
      type: "checkout.session.completed",
      data: {
        object: {
          payment_status: "paid",
          amount_total: 0,
          metadata: { project_id: "proj-beta", bluebox_topup_id: "topup-10" },
        },
      },
    });
    expect(zeroCheckout.applied).toBe(false);
    expect(zeroCheckout.deltaInflowCents).toBe(0);

    const omittedAmount = ledger.applyStripeEvent({
      id: "evt_invoice_omitted_1",
      type: "invoice.paid",
      data: {
        object: {
          metadata: { project_id: "proj-beta", bluebox_plan_id: "pro" },
        },
      },
    });
    expect(omittedAmount.applied).toBe(false);
    expect(omittedAmount.pool.settledInflowCents).toBe(0);

    const stillBlocked = ledger.authorizeSpend({
      projectId: "proj-beta",
      operation: "hosted-telephony",
      estimatedCostCents: 100,
      utcDay: "2026-12-26",
    });
    expect(stillBlocked.allowed).toBe(false);
    if (!stillBlocked.allowed) {
      expect(stillBlocked.code).toBe("NET_INFLOW_POOL_EXHAUSTED");
    }

    const asyncSettled = ledger.applyStripeEvent({
      id: "evt_checkout_async_paid_1",
      type: "checkout.session.async_payment_succeeded",
      data: {
        object: {
          amount_total: 2500,
          metadata: { project_id: "proj-beta", bluebox_topup_id: "topup-25" },
        },
      },
    });
    expect(asyncSettled.applied).toBe(true);
    expect(asyncSettled.deltaInflowCents).toBe(2500);
    expect(asyncSettled.pool.spendableNetPoolCents).toBe(2125);
    expect(ledger.snapshot().rolloverTopUpCentsByProject["proj-beta"]).toBe(2500);

    const admittedAfterSettlement = ledger.authorizeSpend({
      projectId: "proj-beta",
      operation: "hosted-telephony",
      estimatedCostCents: 100,
      utcDay: "2026-12-26",
    });
    expect(admittedAfterSettlement.allowed).toBe(true);
  });

  test("gates HTTP billing endpoints strictly by BLUEBOX_MODE and never leaks raw Stripe secrets", () => {
    const localHandler = createHostedBillingHttpHandler({ env: {} });
    const localStatus = localHandler.handleHttp(
      makeRawRequest({ method: "GET", pathname: "/api/billing/status" }),
    );
    expect(localStatus?.status).toBe(200);
    const localBody = JSON.parse(String(localStatus?.body)) as Record<string, unknown>;
    expect(localBody.mode).toBe("local");
    expect(localBody.zeroCloudCalls).toBe(true);
    expect(localBody.hostedBillingEnabled).toBe(false);

    const localWebhook = localHandler.handleHttp(
      makeRawRequest({ method: "POST", pathname: "/api/billing/webhooks/stripe", rawBody: sampleBody }),
    );
    expect(localWebhook?.status).toBe(404);

    const nowSec = 1_750_000_000;
    const hostedSecret = "offline_stripe_api_secret_do_not_expose";
    const hostedHandler = createHostedBillingHttpHandler({
      env: {
        BLUEBOX_MODE: "hosted",
        BLUEBOX_PUBLIC_URL: "https://blueboxphone.com",
        STRIPE_SECRET_KEY: hostedSecret,
        STRIPE_WEBHOOK_SECRET: testSecret,
        PROJECT_DAILY_SPEND_CAP_CENTS: "2500",
      },
      nowSec: () => nowSec,
    });

    const hostedStatus = hostedHandler.handleHttp(
      makeRawRequest({ method: "GET", pathname: "/api/billing/status" }),
    );
    expect(hostedStatus?.status).toBe(200);
    const hostedStatusText = String(hostedStatus?.body);
    expect(hostedStatusText.includes(hostedSecret)).toBe(false);
    expect(hostedStatusText.includes(testSecret)).toBe(false);
    const hostedStatusJson = JSON.parse(hostedStatusText) as Record<string, unknown>;
    expect(hostedStatusJson.mode).toBe("hosted");
    expect(hostedStatusJson.publicUrl).toBe("https://blueboxphone.com");
    expect(hostedStatusJson.stagingUrl).toBe("https://bluebox-voice.pages.dev");

    const badSigResp = hostedHandler.handleHttp(
      makeRawRequest({
        method: "POST",
        pathname: "/api/billing/webhooks/stripe",
        headers: { "stripe-signature": `t=${String(nowSec)},v1=${"0".repeat(64)}` },
        rawBody: sampleBody,
      }),
    );
    expect(badSigResp?.status).toBe(400);

    const validHeader = buildStripeSignatureHeader(sampleBody, testSecret, nowSec - 10);
    const okWebhook = hostedHandler.handleHttp(
      makeRawRequest({
        method: "POST",
        pathname: "/api/billing/webhooks/stripe",
        headers: { "Stripe-Signature": validHeader },
        rawBody: sampleBody,
      }),
    );
    expect(okWebhook?.status).toBe(200);
    const okJson = JSON.parse(String(okWebhook?.body)) as {
      readonly ok: boolean;
      readonly duplicate: boolean;
      readonly deltaInflowCents: number;
    };
    expect(okJson.ok).toBe(true);
    expect(okJson.duplicate).toBe(false);
    expect(okJson.deltaInflowCents).toBe(2000);

    const replayWebhook = hostedHandler.handleHttp(
      makeRawRequest({
        method: "POST",
        pathname: "/api/billing/webhooks/stripe",
        headers: { "stripe-signature": validHeader },
        rawBody: sampleBody,
      }),
    );
    expect(replayWebhook?.status).toBe(200);
    const replayJson = JSON.parse(String(replayWebhook?.body)) as { readonly duplicate: boolean };
    expect(replayJson.duplicate).toBe(true);

    const missingSecretHandler = createHostedBillingHttpHandler({
      env: { BLUEBOX_MODE: "hosted" },
      nowSec: () => nowSec,
    });
    const unconfiguredWebhook = missingSecretHandler.handleHttp(
      makeRawRequest({
        method: "POST",
        pathname: "/api/billing/webhooks/stripe",
        headers: { "stripe-signature": validHeader },
        rawBody: sampleBody,
      }),
    );
    expect(unconfiguredWebhook?.status).toBe(503);
  });

  test("executes bluebox billing CLI subcommands cleanly across local and hosted env configs", async () => {
    const localCmds = [createBillingCommand(() => ({}))];
    const plansRes = await invokeCli(["billing", "plans", "--json"], localCmds);
    expect(plansRes.code).toBe(0);
    expect((plansRes.json?.data as { readonly plans: readonly unknown[] }).plans).toHaveLength(3);
    expect((plansRes.json?.data as { readonly topUpPacks: readonly unknown[] }).topUpPacks).toHaveLength(3);

    const localCheck = await invokeCli(["billing", "check", "--json"], localCmds);
    expect(localCheck.code).toBe(0);
    expect((localCheck.json?.data as { readonly mode: string }).mode).toBe("local");

    const brokenHostedCmds = [createBillingCommand(() => ({ BLUEBOX_MODE: "hosted" }))];
    const brokenCheck = await invokeCli(["billing", "check", "--json"], brokenHostedCmds);
    expect(brokenCheck.code).toBe(1);
    expect(brokenCheck.json?.ok).toBe(false);

    const hostedSecret = "cli_hosted_secret_must_never_print";
    const okHostedCmds = [
      createBillingCommand(() => ({
        BLUEBOX_MODE: "hosted",
        BLUEBOX_PUBLIC_URL: "https://blueboxphone.com",
        STRIPE_SECRET_KEY: hostedSecret,
        STRIPE_WEBHOOK_SECRET: testSecret,
      })),
    ];
    const okCheck = await invokeCli(["billing", "status", "--json"], okHostedCmds);
    expect(okCheck.code).toBe(0);
    expect(okCheck.stdout.includes(hostedSecret)).toBe(false);
    expect(okCheck.stdout.includes(testSecret)).toBe(false);
    expect((okCheck.json?.data as { readonly publicUrl: string }).publicUrl).toBe("https://blueboxphone.com");
  });

  test("verifies dry-run console dist verifier passes clean bundles and rejects missing files or leaks", () => {
    const verifierScript = path.join(REPO_ROOT, "scripts/verify-console-dist.mjs");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-dist-check-"));
    try {
      const skillText = "# Bluebox Skill\nLocal-first MIT Voice OS.\n";
      fs.mkdirSync(path.join(tmpDir, "assets"), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, ".well-known/agent-skills/bluebox"), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, "index.html"), "<!doctype html><title>bluebox</title>");
      fs.writeFileSync(
        path.join(tmpDir, "_headers"),
        [
          "/*",
          "  X-Content-Type-Options: nosniff",
          "  X-Frame-Options: DENY",
          "/SKILL.md",
          "  Content-Type: text/markdown; charset=utf-8",
          "/.well-known/agent-skills/bluebox/SKILL.md",
          "  Content-Type: text/markdown; charset=utf-8",
        ].join("\n"),
      );
      fs.writeFileSync(path.join(tmpDir, "SKILL.md"), skillText);
      fs.writeFileSync(path.join(tmpDir, ".well-known/agent-skills/bluebox/SKILL.md"), skillText);
      fs.writeFileSync(path.join(tmpDir, "assets/index.js"), "export const ok = true;\n");
      fs.writeFileSync(path.join(tmpDir, "assets/index.css"), "body { color: black; }\n");

      const cleanOut = execFileSync(process.execPath, [verifierScript, "--dir", tmpDir, "--json"], {
        encoding: "utf8",
      });
      const cleanReport = JSON.parse(cleanOut) as { readonly ok: boolean; readonly leaks: readonly unknown[] };
      expect(cleanReport.ok).toBe(true);
      expect(cleanReport.leaks).toHaveLength(0);

      const syntheticLeak = ["sk", "live", "abcdef1234567890"].join("_");
      fs.writeFileSync(
        path.join(tmpDir, "assets/index.js"),
        `export const leaked = "${syntheticLeak}";\nexport const home = "/Users/exampleuser/bluebox";\n`,
      );
      let failed = false;
      try {
        execFileSync(process.execPath, [verifierScript, "--dir", tmpDir, "--json"], {
          encoding: "utf8",
          stdio: "pipe",
        });
      } catch (error: unknown) {
        failed = true;
        const errObj = error as { readonly stdout?: string };
        const dirtyReport = JSON.parse(String(errObj.stdout ?? "{}")) as {
          readonly ok: boolean;
          readonly leaks: readonly { readonly rule: string }[];
        };
        expect(dirtyReport.ok).toBe(false);
        expect(dirtyReport.leaks.some((entry) => entry.rule === "stripe-live-secret")).toBe(true);
        expect(dirtyReport.leaks.some((entry) => entry.rule === "personal-home-path")).toBe(true);
      }
      expect(failed).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
