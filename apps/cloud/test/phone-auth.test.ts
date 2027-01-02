// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/free.md, "Story: Try one real call before I pay"
import fs from "node:fs";
import path from "node:path";
import { CLOUD_WORDS_VERSION, sha256Hex } from "@bluebox/core";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { unstable_splitSqlQuery } from "wrangler";
import { maskPhoneNumber, phoneHashOf, startPhoneAuth, type SmsSender } from "../src/access/phone-auth.vibe";
import { listAccountNumbers } from "../src/calls/number.vibe";
import { recordPayment } from "../src/money/wallet.vibe";
import { codeOf, run } from "./cloud.ts";
import { startFakeCarrier, type FakeCarrierServer } from "./fake-carrier.ts";
import { startOpenCloud, type OpenCloud } from "./home.ts";

const NOW = Math.floor(Date.now() / 1000);
const ONLY_ADDS = /^(?:CREATE (?:TABLE|INDEX|UNIQUE INDEX|TRIGGER|VIRTUAL TABLE)|INSERT INTO|DROP TRIGGER|ALTER TABLE \w+ ADD COLUMN)\s/;

describe("Phone-number SMS sign-in, automatic Verified Caller ID, and Agent Browser Airgap (0021)", () => {
  let carrier: FakeCarrierServer;
  let cloud: OpenCloud;

  beforeAll(async () => {
    carrier = await startFakeCarrier();
    cloud = await startOpenCloud({
      ...carrier.envVars(),
      CLOUD_NEVER_KEY: "test-never-key-".repeat(3),
    });
    await cloud.env.DB.prepare(
      "UPDATE desk SET calls_open = 1, phone_sign_in_open = 1, signups_open = 1, stopped = 0, day_limit = 500000000",
    ).run();
  }, 60_000);

  afterAll(async () => {
    await cloud.close();
    await carrier.close();
  });

  function browserHeaders(ip = "198.51.100.10", cookie = ""): Readonly<Record<string, string>> {
    return {
      "content-type": "application/json",
      "x-bluebox": "1",
      origin: new URL(cloud.address).origin,
      "cf-connecting-ip": ip,
      ...(cookie ? { cookie } : {}),
    };
  }

  function latestSmsFor(e164: string): string {
    const matches = carrier.verificationCodes.filter((entry) => entry.to === e164 && entry.channel === "sms");
    return matches.at(-1)?.code ?? "";
  }

  test("0021_phone_auth_and_caller_id.sql is strictly forward-only (ONLY_ADDS) and leaves zero FK violations", async () => {
    const migrationPath = path.resolve(import.meta.dirname, "../migrations/0021_phone_auth_and_caller_id.sql");
    const statements = unstable_splitSqlQuery(fs.readFileSync(migrationPath, "utf8"));
    expect(statements.length).toBeGreaterThanOrEqual(8);
    for (const stmt of statements) {
      expect(stmt).toMatch(ONLY_ADDS);
      if (/ADD COLUMN/.test(stmt) && /NOT NULL/.test(stmt)) {
        expect(stmt).toContain("DEFAULT");
      }
    }
    const fk = await cloud.env.DB.prepare("PRAGMA foreign_key_check").all();
    expect(fk.results).toEqual([]);
    expect(maskPhoneNumber("+14155550199")).toBe("+1\u2022\u2022\u20225550199");
  });

  test("full SMS sign-in auto-unlocks Verified Caller ID for Cloud Phone outbound calls and never leaks OTP code", async () => {
    const phone = "+14155550199";
    const startResp = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
      method: "POST",
      headers: browserHeaders("198.51.100.11"),
      body: JSON.stringify({ phone }),
    });
    expect(startResp.status).toBe(200);
    const startText = await startResp.text();
    const code = latestSmsFor(phone);
    expect(code).toMatch(/^\d{6}$/);
    expect(startText).not.toContain(code);
    expect(startText).not.toContain(phone);

    const started = JSON.parse(startText) as { readonly challengeId: string; readonly phoneMasked: string; readonly expiresAt: number };
    expect(started.phoneMasked).toBe("+1\u2022\u2022\u20225550199");
    expect(started.expiresAt).toBeGreaterThan(NOW);

    const dbRow = await cloud.env.DB.prepare("SELECT code_hash AS hash FROM phone_auth_codes WHERE id = ?")
      .bind(started.challengeId)
      .first<{ readonly hash: string }>();
    expect(dbRow?.hash).toBeDefined();
    expect(dbRow?.hash).not.toBe(code);

    for (const more of [{}, { agreed: CLOUD_WORDS_VERSION - 1 }]) {
      const withoutTheYes = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
        method: "POST",
        headers: browserHeaders("198.51.100.11"),
        body: JSON.stringify({ challengeId: started.challengeId, code, ...more }),
      });
      expect(withoutTheYes.headers.get("set-cookie")).toBeNull();
      expect(((await withoutTheYes.json()) as { readonly error: string }).error).toBe("MUST_AGREE");
    }
    expect(await cloud.env.DB.prepare("SELECT 1 FROM accounts WHERE phone_hash IS NOT NULL").first()).toBeNull();

    const verifyResp = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
      method: "POST",
      headers: browserHeaders("198.51.100.11"),
      body: JSON.stringify({ challengeId: started.challengeId, code, agreed: CLOUD_WORDS_VERSION }),
    });
    expect(verifyResp.status).toBe(200);
    const setCookie = verifyResp.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("__Host-bluebox=");
    const sessionCookie = setCookie.split(";")[0] ?? "";
    const verifyText = await verifyResp.text();
    expect(verifyText).not.toContain(code);
    expect(verifyText).not.toContain(phone);

    const verified = JSON.parse(verifyText) as {
      readonly accountId: string;
      readonly isNewAccount: boolean;
      readonly phoneMasked: string;
      readonly freeCallEligible: boolean;
      readonly agentPaired: boolean;
    };
    expect(verified.isNewAccount).toBe(true);
    expect(verified.freeCallEligible).toBe(true);
    expect(verified.phoneMasked).toBe("+1\u2022\u2022\u20225550199");

    const wipedRow = await cloud.env.DB.prepare("SELECT phone_e164 AS raw, used_at AS usedAt FROM phone_auth_codes WHERE id = ?")
      .bind(started.challengeId)
      .first<{ readonly raw: string; readonly usedAt: number | null }>();
    expect(wipedRow?.raw).toBe("");
    expect(wipedRow?.usedAt).not.toBeNull();

    const replayResp = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
      method: "POST",
      headers: browserHeaders("198.51.100.11"),
      body: JSON.stringify({ challengeId: started.challengeId, code }),
    });
    expect(replayResp.status).toBe(403);

    const ownedNumbers = await run(listAccountNumbers(cloud.env.DB, verified.accountId));
    expect(ownedNumbers).toHaveLength(1);
    expect(ownedNumbers[0]).toMatchObject({
      e164: phone,
      kind: "verified_caller_id",
      outboundEnabled: true,
      inboundEnabled: false,
      monthlyCents: 0,
    });

    await cloud.env.DB.prepare(
      "INSERT INTO plans (account_id, item, subscription_id, paid_until, ending, as_of, card_said_no) VALUES (?, 'Bluebox', ?, ?, 0, ?, 0) ON CONFLICT (account_id) DO UPDATE SET paid_until = excluded.paid_until, as_of = excluded.as_of",
    )
      .bind(verified.accountId, `sub_${verified.accountId}`, NOW + 30 * 86_400, NOW)
      .run();
    await run(
      recordPayment(
        cloud.env.DB,
        verified.accountId,
        { id: "pi_phone_user_1", item: "TopUp10", charged: 1000, returned: 0, disputed: false, readAt: 1 },
        NOW,
      ),
    );
    const callResp = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers: browserHeaders("198.51.100.11", sessionCookie),
      body: JSON.stringify({
        to: "+14155550201",
        from: phone,
        callerName: "Alex",
        task: "Check business hours",
      }),
    });
    expect(callResp.status).toBe(201);
    const placed = (await callResp.json()) as { readonly fromNumber: string; readonly toNumber: string };
    expect(placed.fromNumber).toBe(phone);
    expect(placed.toNumber).toBe("+14155550201");
  }, 30_000);

  test("blocks duplicate free-call farming and duplicate accounts on the same phone number", async () => {
    const phone = "+14155550210";

    const firstStart = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders("198.51.100.20"),
        body: JSON.stringify({ phone }),
      })
    ).json() as { readonly challengeId: string };
    const firstVerify = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
        method: "POST",
        headers: browserHeaders("198.51.100.20"),
        body: JSON.stringify({ challengeId: firstStart.challengeId, code: latestSmsFor(phone), agreed: CLOUD_WORDS_VERSION }),
      })
    ).json() as { readonly accountId: string; readonly isNewAccount: boolean; readonly freeCallEligible: boolean };
    expect(firstVerify.isNewAccount).toBe(true);
    expect(firstVerify.freeCallEligible).toBe(true);

    const secondStart = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders("198.51.100.21"),
        body: JSON.stringify({ phone }),
      })
    ).json() as { readonly challengeId: string };
    const secondVerify = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
        method: "POST",
        headers: browserHeaders("198.51.100.21"),
        body: JSON.stringify({ challengeId: secondStart.challengeId, code: latestSmsFor(phone) }),
      })
    ).json() as { readonly accountId: string; readonly isNewAccount: boolean; readonly freeCallEligible: boolean };
    expect(secondVerify.accountId).toBe(firstVerify.accountId);
    expect(secondVerify.isNewAccount).toBe(false);
    expect(secondVerify.freeCallEligible).toBe(false);

    const hash = await run(phoneHashOf(cloud.env.DB, phone));
    await expect(
      cloud.env.DB.prepare("INSERT INTO accounts (id, email, created_at, phone_hash) VALUES ('acc_dup_phone', 'dup@example.com', 1, ?)")
        .bind(hash)
        .run(),
    ).rejects.toThrow(/UNIQUE/i);
  }, 20_000);

  test("locks out after 5 wrong guesses and rejects expired codes", async () => {
    const phone = "+14155550220";
    const start = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders("198.51.100.30"),
        body: JSON.stringify({ phone }),
      })
    ).json() as { readonly challengeId: string };
    const realCode = latestSmsFor(phone);
    const wrongCode = realCode === "000000" ? "111111" : "000000";

    for (let i = 0; i < 4; i += 1) {
      const bad = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
        method: "POST",
        headers: browserHeaders("198.51.100.30"),
        body: JSON.stringify({ challengeId: start.challengeId, code: wrongCode }),
      });
      expect(bad.status).toBe(400);
    }

    const fifth = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
      method: "POST",
      headers: browserHeaders("198.51.100.30"),
      body: JSON.stringify({ challengeId: start.challengeId, code: wrongCode }),
    });
    expect(fifth.status).toBe(429);

    const lockedEvenWithReal = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
      method: "POST",
      headers: browserHeaders("198.51.100.30"),
      body: JSON.stringify({ challengeId: start.challengeId, code: realCode }),
    });
    expect(lockedEvenWithReal.status).toBe(429);

    const expStart = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders("198.51.100.31"),
        body: JSON.stringify({ phone: "+14155550221" }),
      })
    ).json() as { readonly challengeId: string };
    const expCode = latestSmsFor("+14155550221");
    await cloud.env.DB.prepare("UPDATE phone_auth_codes SET expires_at = 1 WHERE id = ?").bind(expStart.challengeId).run();

    const expVerify = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
      method: "POST",
      headers: browserHeaders("198.51.100.31"),
      body: JSON.stringify({ challengeId: expStart.challengeId, code: expCode }),
    });
    expect(expVerify.status).toBe(403);
  }, 20_000);

  test("enforces per-phone (3/hr) and per-IP (10/hr) flooding rate limits plus pluggable SmsSender", async () => {
    const floodPhone = "+14155550230";
    for (let i = 0; i < 3; i += 1) {
      const ok = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders(`198.51.100.${String(40 + i)}`),
        body: JSON.stringify({ phone: floodPhone }),
      });
      expect(ok.status).toBe(200);
    }
    const fourthSamePhone = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
      method: "POST",
      headers: browserHeaders("198.51.100.49"),
      body: JSON.stringify({ phone: floodPhone }),
    });
    expect(fourthSamePhone.status).toBe(429);

    const floodIp = "198.51.100.99";
    for (let i = 0; i < 10; i += 1) {
      const ok = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders(floodIp),
        body: JSON.stringify({ phone: `+141555503${String(i).padStart(2, "0")}` }),
      });
      expect(ok.status).toBe(200);
    }
    const eleventhSameIp = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
      method: "POST",
      headers: browserHeaders(floodIp),
      body: JSON.stringify({ phone: "+14155550399" }),
    });
    expect(eleventhSameIp.status).toBe(429);

    const captured: { readonly to: string; readonly code: string }[] = [];
    const customSender: SmsSender = {
      sendOtp: (_env, to, code) =>
        Effect.sync(() => {
          captured.push({ to, code });
        }),
    };
    const fakeReq = new Request(`${cloud.address}/api/cloud/auth/phone/start`, {
      method: "POST",
      headers: browserHeaders("198.51.100.88"),
    });
    const customResult = await run(
      startPhoneAuth(
        {
          request: fakeReq,
          url: new URL(fakeReq.url),
          env: cloud.env,
          params: {},
          now: NOW,
          later: () => undefined,
        },
        { phone: "+14155550444" },
        customSender,
      ),
    );
    expect(customResult.phoneMasked).toBe("+1\u2022\u2022\u20225550444");
    expect(captured).toHaveLength(1);
    expect(captured[0]?.to).toBe("+14155550444");
    expect(captured[0]?.code).toMatch(/^\d{6}$/);

    const badNumberCode = await codeOf(
      startPhoneAuth(
        {
          request: fakeReq,
          url: new URL(fakeReq.url),
          env: cloud.env,
          params: {},
          now: NOW,
          later: () => undefined,
        },
        { phone: "911" },
        customSender,
      ),
    );
    expect(badNumberCode).toBe("BAD_REQUEST");
  }, 20_000);

  test("enforces strict Agent Human Airgap: agent cannot call phone auth directly, completes browser handoff without seeing phone or OTP", async () => {
    const phone = "+14155550555";
    const directNoCsrf = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.60" },
      body: JSON.stringify({ phone }),
    });
    expect(directNoCsrf.status).toBe(403);

    const directWithAgentBearer = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
      method: "POST",
      headers: { ...browserHeaders("198.51.100.60"), authorization: "Bearer bbx_key_fakeagent" },
      body: JSON.stringify({ phone }),
    });
    expect(directWithAgentBearer.status).toBe(403);

    const agentSecret = "agent-ephemeral-secret-32-bytes-ok";
    const initResp = await fetch(`${cloud.address}/api/cloud/auth/phone/agent/init`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.61" },
      body: JSON.stringify({ proof: sha256Hex(agentSecret) }),
    });
    expect(initResp.status).toBe(200);
    const handoff = (await initResp.json()) as { readonly pairCode: string; readonly verifyUrl: string };
    expect(handoff.verifyUrl).toContain(`/sign-in/phone?pair=${handoff.pairCode}`);

    const prematureClaim = await fetch(`${cloud.address}/api/cloud/auth/phone/agent/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pairCode: handoff.pairCode, secret: agentSecret }),
    });
    expect(prematureClaim.status).toBe(403);

    const humanStart = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders("198.51.100.62"),
        body: JSON.stringify({ phone, agentPairCode: handoff.pairCode }),
      })
    ).json() as { readonly challengeId: string };
    const otp = latestSmsFor(phone);
    expect(otp).toMatch(/^\d{6}$/);

    const humanVerify = await (
      await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
        method: "POST",
        headers: browserHeaders("198.51.100.62"),
        body: JSON.stringify({ challengeId: humanStart.challengeId, code: otp, agreed: CLOUD_WORDS_VERSION }),
      })
    ).json() as { readonly accountId: string; readonly agentPaired: boolean };
    expect(humanVerify.agentPaired).toBe(true);

    const wrongSecretClaim = await fetch(`${cloud.address}/api/cloud/auth/phone/agent/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pairCode: handoff.pairCode, secret: "wrong-secret" }),
    });
    expect(wrongSecretClaim.status).toBe(403);

    const claimResp = await fetch(`${cloud.address}/api/cloud/auth/phone/agent/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pairCode: handoff.pairCode, secret: agentSecret }),
    });
    expect(claimResp.status).toBe(200);
    const claimRaw = await claimResp.text();
    expect(claimRaw).not.toContain(phone);
    expect(claimRaw).not.toContain("5550555");
    expect(claimRaw).not.toContain(otp);

    const claimed = JSON.parse(claimRaw) as {
      readonly ok: boolean;
      readonly accountId: string;
      readonly apiKey: string;
      readonly verifiedCallerIdReady: boolean;
    };
    expect(claimed.ok).toBe(true);
    expect(claimed.accountId).toBe(humanVerify.accountId);
    expect(claimed.apiKey).toMatch(/^bbx_key_/);
    expect(claimed.verifiedCallerIdReady).toBe(true);

    const replayClaim = await fetch(`${cloud.address}/api/cloud/auth/phone/agent/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pairCode: handoff.pairCode, secret: agentSecret }),
    });
    expect(replayClaim.status).toBe(403);
  }, 25_000);

  test("keeps phone sign-in OFF by default behind desk.phone_sign_in_open=0 (no SMS sent, no typed phone number stored, /v1/health false)", async () => {
    await cloud.env.DB.prepare("UPDATE desk SET phone_sign_in_open = 0 WHERE id = 1").run();
    try {
      const smsBefore = carrier.verificationCodes.length;
      const healthRes = await fetch(`${cloud.address}/v1/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { readonly capabilities: { readonly phone_sms_auth: boolean } };
      expect(health.capabilities.phone_sms_auth).toBe(false);

      const startOff = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: browserHeaders("198.51.100.77"),
        body: JSON.stringify({ phone: "+14155550777" }),
      });
      expect(startOff.status).toBe(503);
      expect(((await startOff.json()) as { readonly error: string }).error).toBe("NOT_OPEN");
      expect(carrier.verificationCodes.length).toBe(smsBefore);

      const leakedPhone = await cloud.env.DB.prepare("SELECT id FROM phone_auth_codes WHERE phone_e164 = '+14155550777'").first();
      expect(leakedPhone).toBeNull();

      const verifyOff = await fetch(`${cloud.address}/api/cloud/auth/phone/verify`, {
        method: "POST",
        headers: browserHeaders("198.51.100.77"),
        body: JSON.stringify({ challengeId: "pauth_fake", code: "123456" }),
      });
      expect(verifyOff.status).toBe(503);

      const handoffOff = await fetch(`${cloud.address}/api/cloud/auth/phone/agent/init`, {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.77" },
        body: JSON.stringify({ proof: sha256Hex("secret-off") }),
      });
      expect(handoffOff.status).toBe(503);
    } finally {
      await cloud.env.DB.prepare("UPDATE desk SET phone_sign_in_open = 1 WHERE id = 1").run();
    }
  });
});
