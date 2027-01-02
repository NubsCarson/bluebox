// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/desk.md, "Story: Stop everything with one switch"; spec/cloud/never.md, "Story: Be left alone by every Bluebox"
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { WebSocket } from "ws";
import { left } from "../gen/cloud__money.ts";
import { addKey } from "../src/access/account.vibe";
import {
  CLOUD_CALL_RATE_MICROS_PER_SECOND,
  DEFAULT_INBOUND_MAX_SECONDS,
  acceptInboundCall,
  getAccountCallSummary,
  getCloudCall,
  hangUpAllCloudCalls,
  mayRing,
  settleCall,
  startOutboundCall,
  tidyCloudCalls,
} from "../src/calls/book.vibe";
import {
  DEDICATED_NUMBER_PRICE_MICROS,
  GLOBAL_SMS_OTP_PER_DAY,
  MAX_DEDICATED_PER_ACCOUNT,
  NUMBER_BILL_CYCLE_SECONDS,
  NUMBER_GRACE_SECONDS,
  billAndReleaseDedicatedNumbers,
  listAccountNumbers,
} from "../src/calls/number.vibe";
import { hold, readWallet, recordPayment, setWallet } from "../src/money/wallet.vibe";
import { setNever } from "../src/never/never.vibe";
import { addUpBooks } from "../src/watch/money.vibe";
import { OWNER_EMAIL, PUBLIC_URL, addAccount, codeOf, run, signIn, startCloud, type RunningCloud } from "./cloud.ts";
import { startFakeCarrier, type FakeCarrierServer } from "./fake-carrier.ts";
import { cartesiaVars, startCartesia, type FakeCartesia } from "./fake-cartesia.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { startOpenCloud, type OpenCloud } from "./home.ts";

const NEVER_KEY = "test-never-key-".repeat(3);
const NOW = Math.floor(Date.now() / 1000);

describe("Cloud Phone P0 & P1 Hardening Regressions (PR #15)", () => {
  let carrier: FakeCarrierServer;
  let cartesia: FakeCartesia;
  let mail: FakeMail;
  let cloud: OpenCloud;

  beforeAll(async () => {
    carrier = await startFakeCarrier();
    cartesia = await startCartesia();
    mail = await startMail();
    cloud = await startOpenCloud({
      ...carrier.envVars(),
      ...cartesiaVars(cartesia),
      CLOUD_MAIL_API: mail.url,
      CLOUD_MAIL_FROM: "codes@example.com",
      CLOUD_NEVER_KEY: NEVER_KEY,
    });
    await cloud.env.DB.prepare("UPDATE desk SET calls_open = 1, speaking_open = 1, stopped = 0, day_limit = 500000000").run();
  }, 60_000);

  afterAll(async () => {
    await cloud.close();
    await carrier.close();
    await cartesia.close();
    await mail.close();
  });

  async function setupPaidAccount(
    accountId: string,
    email: string,
    options: { readonly item?: "TopUp10" | "TopUp100"; readonly withPlan?: boolean; readonly verifiedPhone?: string } = {},
  ): Promise<{ readonly headers: Readonly<Record<string, string>>; readonly apiKey: string }> {
    const { item = "TopUp10", withPlan = true, verifiedPhone } = options;
    await addAccount(cloud.env, accountId, email);
    await cloud.env.DB.prepare("INSERT OR IGNORE INTO projects (id, account_id, name, created_at) VALUES (?, ?, 'Default', ?)")
      .bind(`prj_${accountId}`, accountId, NOW)
      .run();
    if (withPlan) {
      await cloud.env.DB.prepare(
        "INSERT INTO plans (account_id, item, subscription_id, paid_until, ending, as_of, card_said_no) VALUES (?, 'Bluebox', ?, ?, 0, ?, 0) ON CONFLICT (account_id) DO UPDATE SET paid_until = excluded.paid_until, as_of = excluded.as_of",
      )
        .bind(accountId, `sub_${accountId}`, NOW + 30 * 86_400, NOW)
        .run();
    }
    if (item !== undefined) {
      await run(
        recordPayment(
          cloud.env.DB,
          accountId,
          { id: `pi_${accountId}`, item, charged: item === "TopUp100" ? 10_000 : 1_000, returned: 0, disputed: false, readAt: 1 },
          NOW,
        ),
      );
    }
    if (verifiedPhone !== undefined) {
      await cloud.env.DB.prepare(
        `INSERT OR IGNORE INTO cloud_phone_numbers
           (id, account_id, e164, kind, carrier, carrier_number_id, monthly_cents, status, inbound_enabled, outbound_enabled, is_default, verified_at, created_at)
         VALUES (?, ?, ?, 'verified_caller_id', 'telnyx', NULL, 0, 'active', 0, 1, 0, ?, ?)`,
      )
        .bind(`num_ver_${accountId}`, accountId, verifiedPhone, NOW, NOW)
        .run();
    }
    const cookie = await signIn(cloud.env, accountId, `tok_${accountId}`);
    const apiKey = await run(addKey(cloud.env.DB, `prj_${accountId}`, "Test Key", NOW));
    return {
      headers: {
        ...cookie,
        "x-bluebox": "1",
        origin: new URL(cloud.address).origin,
        "content-type": "application/json",
      },
      apiKey,
    };
  }

  test("P0-1: dedicated number provision requires active paid plan + $1.00 wallet debit, refunds on carrier failure, and caps at 2 numbers", async () => {
    await addAccount(cloud.env, "acc_p0_unpaid", "p0-unpaid@example.com");
    const unpaidCookie = await signIn(cloud.env, "acc_p0_unpaid", "tok_p0_unpaid");
    const unpaidHeaders = { ...unpaidCookie, "x-bluebox": "1", origin: new URL(cloud.address).origin, "content-type": "application/json" };

    const unpaidProv = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers: unpaidHeaders,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(unpaidProv.status).toBe(402);
    expect(((await unpaidProv.json()) as { readonly error: string }).error).toBe("NO_PLAN");

    await cloud.env.DB.prepare(
      "INSERT INTO plans (account_id, item, subscription_id, paid_until, ending, as_of, card_said_no) VALUES ('acc_p0_unpaid', 'Bluebox', 'sub_p0_empty', ?, 0, ?, 0)",
    )
      .bind(NOW + 30 * 86_400, NOW)
      .run();
    const zeroBalanceProv = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers: unpaidHeaders,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(zeroBalanceProv.status).toBe(402);
    expect(((await zeroBalanceProv.json()) as { readonly error: string }).error).toBe("NO_MONEY");

    const { headers } = await setupPaidAccount("acc_p0_paidnum", "p0-paidnum@example.com", { item: "TopUp10", withPlan: true });
    const beforeLeft = left(await run(readWallet(cloud.env.DB, "acc_p0_paidnum")));
    expect(beforeLeft).toBe(10_000_000);

    carrier.failNextProvision(1);
    const failedProv = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(failedProv.status).toBe(502);
    expect(left(await run(readWallet(cloud.env.DB, "acc_p0_paidnum")))).toBe(beforeLeft);

    for (let i = 0; i < MAX_DEDICATED_PER_ACCOUNT; i += 1) {
      const okProv = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
        method: "POST",
        headers,
        body: JSON.stringify({ areaCode: "415" }),
      });
      expect(okProv.status).toBe(201);
    }
    expect(left(await run(readWallet(cloud.env.DB, "acc_p0_paidnum")))).toBe(beforeLeft - MAX_DEDICATED_PER_ACCOUNT * DEDICATED_NUMBER_PRICE_MICROS);

    const thirdProv = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(thirdProv.status).toBe(429);
    expect(((await thirdProv.json()) as { readonly error: string }).error).toBe("TOO_OFTEN");

    await run(addUpBooks(cloud.env, NOW));
    const booksAlert = await cloud.env.DB.prepare("SELECT id FROM attention WHERE id = 'money:books' AND seen_at IS NULL").first();
    expect(booksAlert).toBeNull();
  });

  test("P0-2: never falls back to shared TELNYX_FROM_NUMBER/TWILIO_FROM_NUMBER — refuses unverified users with 403 CALLER_ID_REQUIRED across /api/cloud/calls, /v1/calls, and /mcp", async () => {
    const { headers, apiKey } = await setupPaidAccount("acc_p0_nocid", "p0-nocid@example.com", { item: "TopUp10", withPlan: true });
    const placedBefore = carrier.placedCalls.length;

    const webRes = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: "+14155550191", callerName: "Alex", task: "Check hours" }),
    });
    expect(webRes.status).toBe(403);
    expect(((await webRes.json()) as { readonly error: string }).error).toBe("CALLER_ID_REQUIRED");

    const v1Res = await fetch(`${cloud.address}/v1/calls`, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ to: "+14155550191", caller_name: "Alex", task: "Check hours" }),
    });
    expect(v1Res.status).toBe(403);
    expect(((await v1Res.json()) as { readonly error: string }).error).toBe("CALLER_ID_REQUIRED");

    const mcpRes = await fetch(`${cloud.address}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "bluebox_call_start", arguments: { to: "+14155550191", task: "Check hours", caller_name: "Alex" } },
      }),
    });
    expect(mcpRes.status).toBe(200);
    const mcpBody = (await mcpRes.json()) as { readonly result: { readonly isError: boolean; readonly structuredContent: { readonly error: string } } };
    expect(mcpBody.result.isError).toBe(true);
    expect(mcpBody.result.structuredContent.error).toBe("CALLER_ID_REQUIRED");
    expect(carrier.placedCalls).toHaveLength(placedBefore);
  });

  test("P0-3: synchronizes Cloud Call reserves & settlements with wallets.state + wallet_lines, prevents double-spend across TTS, enforces active plan and wallet.dayLimit", async () => {
    await setupPaidAccount("acc_p0_noplan", "p0-noplan@example.com", {
      item: "TopUp10",
      withPlan: false,
      verifiedPhone: "+14155550201",
    });
    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_p0_noplan", email: "p0-noplan@example.com" },
          { to: "+14155550299", callerName: "Alex", task: "Check hours" },
          NOW,
        ),
      ),
    ).toBe("NO_PLAN");

    const { headers, apiKey } = await setupPaidAccount("acc_p0_wallet", "p0-wallet@example.com", {
      item: "TopUp10",
      withPlan: true,
      verifiedPhone: "+14155550202",
    });
    const started = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_p0_wallet", email: "p0-wallet@example.com" },
        { to: "+14155550298", callerName: "Alex", task: "Check hours", maxSeconds: 600 },
        NOW,
      ),
    );
    const reserved = 600 * CLOUD_CALL_RATE_MICROS_PER_SECOND;

    const walletResp = await fetch(`${cloud.address}/api/cloud/wallet`, { headers });
    expect(walletResp.status).toBe(200);
    const walletView = (await walletResp.json()) as { readonly left: number; readonly held: number };
    expect(walletView.held).toBe(reserved);
    expect(walletView.left).toBe(10_000_000 - reserved);

    const mcpBal = await fetch(`${cloud.address}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "bluebox_balance", arguments: {} } }),
    });
    const mcpBalBody = (await mcpBal.json()) as { readonly result: { readonly structuredContent: { readonly left_micros: number } } };
    expect(mcpBalBody.result.structuredContent.left_micros).toBe(10_000_000 - reserved);

    const doubleSpendTts = await codeOf(
      hold(
        cloud.env.DB,
        { accountId: "acc_p0_wallet", projectId: "prj_acc_p0_wallet", service: "Speaking", meter: "SpokenLetters", mostUnits: 95_000 },
        NOW,
      ),
    );
    expect(doubleSpendTts).toBe("NO_MONEY");

    await run(settleCall(cloud.env, started.callId, { seconds: 60, status: "done", result: "Done" }, NOW));
    const expectedCharge = 60 * CLOUD_CALL_RATE_MICROS_PER_SECOND;
    const afterWallet = await run(readWallet(cloud.env.DB, "acc_p0_wallet"));
    expect(afterWallet.used).toBe(expectedCharge);
    expect(left(afterWallet)).toBe(10_000_000 - expectedCharge);

    await run(setWallet(cloud.env.DB, "acc_p0_wallet", { type: "setDayLimit", limit: 200_000 }, NOW));
    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_p0_wallet", email: "p0-wallet@example.com" },
          { to: "+14155550297", callerName: "Alex", task: "Check hours", maxSeconds: 120 },
          NOW,
        ),
      ),
    ).toBe("DAY_LIMIT");

    await cloud.env.DB.prepare("UPDATE watch SET books_day = 0 WHERE id = 1").run();
    await run(addUpBooks(cloud.env, NOW));
    const booksAlert = await cloud.env.DB.prepare("SELECT id FROM attention WHERE id = 'money:books' AND seen_at IS NULL").first();
    expect(booksAlert).toBeNull();
  });

  test("P0-4: tidyCloudCalls cron reaper reaps stale calls older than max_seconds + 120s, releases reserves/slots, hangs up carrier, and prunes expired rate limits", async () => {
    await setupPaidAccount("acc_p0_stale", "p0-stale@example.com", {
      item: "TopUp10",
      withPlan: true,
      verifiedPhone: "+14155550203",
    });
    const staleCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_p0_stale", email: "p0-stale@example.com" },
        { to: "+14155550296", callerName: "Alex", task: "Orphan webhook test", maxSeconds: 120 },
        NOW,
      ),
    );
    await cloud.env.DB.prepare("INSERT INTO cloud_call_rate_limits (scope, key_hash, window_start, count) VALUES ('old-scope', 'h1', 1, 1)").run();
    await cloud.env.DB.prepare("INSERT INTO cloud_call_unique_targets (caller_hash, window_start, target_hash) VALUES ('c1', 1, 't1')").run();

    expect(await run(tidyCloudCalls(cloud.env, NOW + 200))).toBe(0);
    expect((await run(getAccountCallSummary(cloud.env.DB, "acc_p0_stale"))).activeOutbound).toBe(1);

    const reaped = await run(tidyCloudCalls(cloud.env, NOW + 120 + 120));
    expect(reaped).toBe(1);
    const afterRow = await run(getCloudCall(cloud.env.DB, "acc_p0_stale", staleCall.callId));
    expect(afterRow?.status).toBe("failed");
    expect(afterRow?.chargedMicros).toBe(0);
    const afterSummary = await run(getAccountCallSummary(cloud.env.DB, "acc_p0_stale"));
    expect(afterSummary.activeOutbound).toBe(0);
    expect(afterSummary.reservedMicros).toBe(0);
    expect(carrier.hungUp.some((h) => h.carrierCallId === staleCall.carrierCallId)).toBe(true);
    expect(await cloud.env.DB.prepare("SELECT COUNT(*) AS n FROM cloud_call_rate_limits WHERE window_start = 1").first()).toEqual({ n: 0 });
    expect(await cloud.env.DB.prepare("SELECT COUNT(*) AS n FROM cloud_call_unique_targets WHERE window_start = 1").first()).toEqual({ n: 0 });
  });

  test("P0-5 + P1: /desk callsOpen switch hangs up active calls when turned OFF; enforces global 5-call cap, 1/user cap, 10/day cap, $5 desk brake, 180s inbound cap, and refused numbers on all 3 entrypoints", async () => {
    await addAccount(cloud.env, "acc_owner_p0", OWNER_EMAIL);
    const ownerCookie = await signIn(cloud.env, "acc_owner_p0", "tok_owner_p0");
    const ownerHeaders = { ...ownerCookie, "x-bluebox": "1", origin: new URL(cloud.address).origin, "content-type": "application/json" };

    const activeIds: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      await setupPaidAccount(`acc_glob_${String(i)}`, `glob-${String(i)}@example.com`, {
        item: "TopUp10",
        withPlan: true,
        verifiedPhone: `+1415555031${String(i)}`,
      });
      const started = await run(
        startOutboundCall(
          cloud.env,
          { accountId: `acc_glob_${String(i)}`, email: `glob-${String(i)}@example.com` },
          { to: `+1415555041${String(i)}`, callerName: "Alex", task: "Global cap test", maxSeconds: 120 },
          NOW,
        ),
      );
      activeIds.push(started.carrierCallId);
    }

    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_glob_0", email: "glob-0@example.com" },
          { to: "+14155550499", callerName: "Alex", task: "Second call on same account", maxSeconds: 120 },
          NOW,
        ),
      ),
    ).toBe("BUSY");

    await setupPaidAccount("acc_glob_5", "glob-5@example.com", {
      item: "TopUp10",
      withPlan: true,
      verifiedPhone: "+14155550315",
    });
    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_glob_5", email: "glob-5@example.com" },
          { to: "+14155550415", callerName: "Alex", task: "6th global active call", maxSeconds: 120 },
          NOW,
        ),
      ),
    ).toBe("BUSY");

    const closeDesk = await fetch(`${cloud.address}/api/cloud/desk/switch`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ name: "callsOpen", on: false }),
    });
    expect(closeDesk.status).toBe(200);
    expect(((await closeDesk.json()) as { readonly callsOpen: boolean }).callsOpen).toBe(false);
    for (const cid of activeIds) {
      expect(carrier.hungUp.some((h) => h.carrierCallId === cid)).toBe(true);
    }
    const stillActive = await cloud.env.DB.prepare("SELECT SUM(active_inbound + active_outbound) AS n FROM cloud_call_accounts").first<{ readonly n: number }>();
    expect(stillActive?.n ?? 0).toBe(0);

    const reopenDesk = await fetch(`${cloud.address}/api/cloud/desk/switch`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ name: "callsOpen", on: true }),
    });
    expect(reopenDesk.status).toBe(200);
    expect(((await reopenDesk.json()) as { readonly callsOpen: boolean }).callsOpen).toBe(true);

    const { headers: guardHeaders, apiKey: guardKey } = await setupPaidAccount("acc_p1_guard", "p1-guard@example.com", {
      item: "TopUp10",
      withPlan: true,
      verifiedPhone: "+14155550399",
    });
    await run(setNever(cloud.env, "+14155550888", true, NOW));

    for (const bad of ["911", "933", "988", "+19005550101", "+14159760101", "+14165550199", "+442079460958", "+14155550888"]) {
      const r1 = await fetch(`${cloud.address}/api/cloud/calls`, {
        method: "POST",
        headers: guardHeaders,
        body: JSON.stringify({ to: bad, callerName: "Alex", task: "Blocked number check" }),
      });
      expect(r1.status, `/api/cloud/calls ${bad}`).toBeGreaterThanOrEqual(400);

      const r2 = await fetch(`${cloud.address}/v1/calls`, {
        method: "POST",
        headers: { authorization: `Bearer ${guardKey}`, "content-type": "application/json" },
        body: JSON.stringify({ to: bad, caller_name: "Alex", task: "Blocked number check" }),
      });
      expect(r2.status, `/v1/calls ${bad}`).toBeGreaterThanOrEqual(400);

      const r3 = await fetch(`${cloud.address}/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${guardKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 9,
          method: "tools/call",
          params: { name: "bluebox_call_start", arguments: { to: bad, task: "Blocked number check", caller_name: "Alex" } },
        }),
      });
      const r3Body = (await r3.json()) as { readonly result: { readonly isError: boolean } };
      expect(r3Body.result.isError, `/mcp ${bad}`).toBe(true);
    }

    for (let i = 0; i < 10; i += 1) {
      await run(mayRing(cloud.env.DB, "daycap@example.com", `+141555591${String(i).padStart(2, "0")}`, NOW, true));
    }
    expect(await codeOf(mayRing(cloud.env.DB, "daycap@example.com", "+14155559199", NOW + 7200, true))).toBe("TOO_OFTEN");

    await cloud.env.DB.prepare("UPDATE desk SET day_limit = 5000000, day = ?, day_total = 4900000 WHERE id = 1")
      .bind(Math.floor(NOW / 86_400))
      .run();
    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_p1_guard", email: "p1-guard@example.com" },
          { to: "+14155550777", callerName: "Alex", task: "Over $5 desk cap", maxSeconds: 120 },
          NOW,
        ),
      ),
    ).toBe("HOUSE_LIMIT");
    await cloud.env.DB.prepare("UPDATE desk SET day_limit = 500000000, day_total = 0 WHERE id = 1").run();

    const dedRes = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers: guardHeaders,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(dedRes.status).toBe(201);
    const dedE164 = ((await dedRes.json()) as { readonly number: { readonly e164: string } }).number.e164;
    const inbound = await run(
      acceptInboundCall(
        cloud.env,
        { carrier: "telnyx", fromNumber: "+14155550778", toNumber: dedE164, carrierCallId: "v3:in-180-check" },
        NOW,
      ),
    );
    const inboundRec = await run(getCloudCall(cloud.env.DB, "acc_p1_guard", inbound.callId));
    expect(inboundRec?.maxSeconds).toBe(DEFAULT_INBOUND_MAX_SECONDS);
    expect(inboundRec?.maxSeconds).toBe(180);
    await run(settleCall(cloud.env, inbound.callId, { seconds: 0, status: "failed", result: "Cleanup", broke: true }, NOW));
  }, 45_000);

  test("fail-closes never_call protection when CLOUD_NEVER_KEY is missing or shorter than 32 chars", async () => {
    let bareCloud: RunningCloud | undefined;
    try {
      bareCloud = await startCloud({
        ...carrier.envVars(),
        CLOUD_NEVER_KEY: "too-short",
      });
      await bareCloud.env.DB.prepare("UPDATE desk SET calls_open = 1, stopped = 0, day_limit = 500000000").run();
      await addAccount(bareCloud.env, "acc_no_never", "nonever@example.com");
      await bareCloud.env.DB.prepare(
        "INSERT INTO plans (account_id, item, subscription_id, paid_until, ending, as_of, card_said_no) VALUES ('acc_no_never', 'Bluebox', 'sub_nonever', ?, 0, ?, 0)",
      )
        .bind(NOW + 30 * 86_400, NOW)
        .run();
      await run(
        recordPayment(
          bareCloud.env.DB,
          "acc_no_never",
          { id: "pi_nonever", item: "TopUp10", charged: 1_000, returned: 0, disputed: false, readAt: 1 },
          NOW,
        ),
      );
      await bareCloud.env.DB.prepare(
        `INSERT INTO cloud_phone_numbers
           (id, account_id, e164, kind, carrier, carrier_number_id, monthly_cents, status, inbound_enabled, outbound_enabled, is_default, verified_at, created_at)
         VALUES ('num_nonever', 'acc_no_never', '+14155550911', 'verified_caller_id', 'telnyx', NULL, 0, 'active', 0, 1, 0, ?, ?)`,
      )
        .bind(NOW, NOW)
        .run();

      expect(
        await codeOf(
          startOutboundCall(
            bareCloud.env,
            { accountId: "acc_no_never", email: "nonever@example.com" },
            { to: "+14155550999", callerName: "Alex", task: "Should fail closed" },
            NOW,
          ),
        ),
      ).toBe("NOT_OPEN");
    } finally {
      await bareCloud?.close();
    }
  }, 30_000);

  test("recurring monthly $1.00 dedicated-number billing renews when paid, warns via email + releases at carrier after 7d grace when unpaid, and releases on account deletion", async () => {
    const { headers } = await setupPaidAccount("acc_rebill", "rebill@example.com", { item: "TopUp10", withPlan: true });
    const provRes = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(provRes.status).toBe(201);
    const num = ((await provRes.json()) as { readonly number: { readonly id: string; readonly e164: string; readonly carrierNumberId: string } }).number;
    expect(left(await run(readWallet(cloud.env.DB, "acc_rebill")))).toBe(9_000_000);

    const { headers: delHeaders } = await setupPaidAccount("acc_del_did", "deldid@example.com", { item: "TopUp10", withPlan: true });
    const delProv = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers: delHeaders,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(delProv.status).toBe(201);
    const delNum = ((await delProv.json()) as { readonly number: { readonly id: string; readonly carrierNumberId: string } }).number;

    const delAcc = await fetch(`${cloud.address}/api/cloud/account`, { method: "DELETE", headers: delHeaders });
    expect(delAcc.status).toBe(200);
    expect(carrier.released.some((r) => r.carrierNumberId === delNum.carrierNumberId)).toBe(true);
    expect(await run(listAccountNumbers(cloud.env.DB, "acc_del_did"))).toHaveLength(0);

    const due1Row = (await cloud.env.DB.prepare(
      "SELECT next_bill_at AS nextBillAt, created_at AS createdAt FROM cloud_phone_numbers WHERE id = ?",
    )
      .bind(num.id)
      .first<{ readonly nextBillAt: number; readonly createdAt: number }>())!;
    expect(due1Row.nextBillAt - due1Row.createdAt).toBe(NUMBER_BILL_CYCLE_SECONDS);
    const month1 = due1Row.nextBillAt + 10;
    await cloud.env.DB.prepare("UPDATE plans SET paid_until = ? WHERE account_id = 'acc_rebill'").bind(month1 + 30 * 86_400).run();
    const renewedRes = await run(billAndReleaseDedicatedNumbers(cloud.env, month1));
    expect(renewedRes.renewed).toBeGreaterThanOrEqual(1);
    expect(left(await run(readWallet(cloud.env.DB, "acc_rebill")))).toBe(8_000_000);

    const due2 = (
      await cloud.env.DB.prepare("SELECT next_bill_at AS nextBillAt FROM cloud_phone_numbers WHERE id = ?")
        .bind(num.id)
        .first<{ readonly nextBillAt: number }>()
    )!.nextBillAt;
    const month2 = due2 + 10;
    await cloud.env.DB.prepare("UPDATE plans SET paid_until = ? WHERE account_id = 'acc_rebill'").bind(month1).run();
    const mailCountBefore = mail.letters.length;
    const warnedRes = await run(billAndReleaseDedicatedNumbers(cloud.env, month2));
    expect(warnedRes.warned).toBeGreaterThanOrEqual(1);
    expect(mail.letters.length).toBeGreaterThan(mailCountBefore);
    expect(mail.letters.some((l) => l.to === "rebill@example.com" && l.text.includes("7 days"))).toBe(true);
    expect(await run(listAccountNumbers(cloud.env.DB, "acc_rebill"))).toHaveLength(1);

    const graceRow = (await cloud.env.DB.prepare(
      "SELECT grace_until AS graceUntil, warned_at AS warnedAt FROM cloud_phone_numbers WHERE id = ?",
    )
      .bind(num.id)
      .first<{ readonly graceUntil: number; readonly warnedAt: number }>())!;
    expect(graceRow.graceUntil - graceRow.warnedAt).toBe(NUMBER_GRACE_SECONDS);
    const afterGrace = graceRow.graceUntil + 10;
    const releasedRes = await run(billAndReleaseDedicatedNumbers(cloud.env, afterGrace));
    expect(releasedRes.released).toBeGreaterThanOrEqual(1);
    expect(carrier.released.some((r) => r.carrierNumberId === num.carrierNumberId)).toBe(true);
    expect(await run(listAccountNumbers(cloud.env.DB, "acc_rebill"))).toHaveLength(0);

    await cloud.env.DB.prepare("UPDATE desk SET day = ?, day_total = 0 WHERE id = 1").bind(Math.floor(NOW / 86_400)).run();
    await cloud.env.DB.prepare("UPDATE watch SET books_day = 0 WHERE id = 1").run();
    await run(addUpBooks(cloud.env, month1));
    const booksAlert = await cloud.env.DB.prepare("SELECT id FROM attention WHERE id = 'money:books' AND seen_at IS NULL").first();
    expect(booksAlert).toBeNull();
  });

  test("charges no rented number and takes none away while calls are closed, and charges once when they open again", async () => {
    const { headers } = await setupPaidAccount("acc_closed_rent", "closedrent@example.com", { item: "TopUp10", withPlan: true });
    const rented = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, { method: "POST", headers, body: JSON.stringify({ areaCode: "415" }) });
    const { number } = (await rented.json()) as { readonly number: { readonly id: string } };
    const read = () => cloud.env.DB.prepare("SELECT next_bill_at AS dueAt, grace_until AS grace, status FROM cloud_phone_numbers WHERE id = ?").bind(number.id).first<{ readonly dueAt: number; readonly grace: number | null; readonly status: string }>();
    const leftNow = async () => left(await run(readWallet(cloud.env.DB, "acc_closed_rent")));
    const dueAt = (await read())?.dueAt ?? 0;
    const muchLater = dueAt + 100 * 86_400;
    await cloud.env.DB.prepare("UPDATE plans SET paid_until = ? WHERE account_id = 'acc_closed_rent'").bind(muchLater + 86_400).run();
    await cloud.env.DB.prepare("UPDATE cloud_phone_numbers SET grace_until = ?, warned_at = ? WHERE id = ?").bind(dueAt + 7 * 86_400, dueAt, number.id).run();
    const paid = await leftNow();
    for (const closed of ["calls_open = 0", "stopped = 1"]) {
      await cloud.env.DB.prepare(`UPDATE desk SET ${closed}`).run();
      expect(await run(billAndReleaseDedicatedNumbers(cloud.env, muchLater))).toEqual({ renewed: 0, warned: 0, released: 0 });
      await cloud.env.DB.prepare("UPDATE desk SET calls_open = 1, stopped = 0").run();
      expect([await leftNow(), await read()]).toEqual([paid, { dueAt, grace: null, status: "active" }]);
    }
    await run(billAndReleaseDedicatedNumbers(cloud.env, muchLater));
    await run(billAndReleaseDedicatedNumbers(cloud.env, muchLater + 10));
    expect([await leftNow(), await read()]).toEqual([paid - 1_000_000, { dueAt: muchLater + NUMBER_BILL_CYCLE_SECONDS, grace: null, status: "active" }]);
    await cloud.env.DB.prepare("UPDATE desk SET day = ?, day_total = 0 WHERE id = 1").bind(Math.floor(NOW / 86_400)).run();
  });

  test("a running call can be hung up and its end message counts, also after the whole service was switched off for calls", async () => {
    const off = await startCloud({ ...carrier.envVars(), CLOUD_CALLS_ENABLED: "0", CLOUD_NEVER_KEY: NEVER_KEY });
    try {
      await addAccount(off.env, "acc_off", "off@example.com");
      await off.env.DB.prepare("INSERT INTO projects (id, account_id, name, created_at) VALUES ('prj_off', 'acc_off', 'Mine', 1)").run();
      const key = await run(addKey(off.env.DB, "prj_off", "Robot", NOW));
      const cookie = await signIn(off.env, "acc_off", "tok_off");
      for (const id of ["call_page", "call_key", "call_message"]) {
        await off.env.DB.prepare(
          `INSERT INTO cloud_calls (id, account_id, direction, carrier, from_number, to_number, caller_name, task, voice, status, secret_hash, carrier_call_id, reserved_micros, max_seconds, day, created_at)
           VALUES (?1, 'acc_off', 'outbound', 'telnyx', '+14155550166', '+14155550188', '', 'Ask', 'ready', 'talking', 'x', ?1, 0, 600, 1, ?2)`,
        )
          .bind(id, NOW)
          .run();
      }
      const ofPage = await off.fetch("/api/cloud/calls/call_page/end", { method: "POST", headers: { ...cookie, "x-bluebox": "1", origin: PUBLIC_URL } });
      const ofKey = await off.fetch("/v1/calls/call_key/end", { method: "POST", headers: { authorization: `Bearer ${key}` } });
      expect([ofPage.status, ofKey.status]).toEqual([200, 200]);
      expect(carrier.hungUp.map(({ carrierCallId }) => carrierCallId)).toEqual(expect.arrayContaining(["call_page", "call_key"]));
      const at = Math.floor(Date.now() / 1000);
      const body = JSON.stringify({ data: { event_type: "call.hangup", payload: { call_control_id: "call_message", duration_secs: 60, hangup_cause: "normal_clearing" } } });
      const message = await off.fetch("/carrier/status/telnyx/call_message", { method: "POST", headers: { "content-type": "application/json", ...carrier.signTelnyx(body, at) }, body });
      expect(message.status).toBe(204);
      const dialed = await off.fetch("/v1/calls", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ to: "+14155550188", task: "Ask" }) });
      expect([dialed.status, ((await dialed.json()) as { readonly message: string }).message]).toEqual([503, "Calls without a Mac are switched off right now."]);
    } finally {
      await off.close();
    }
  }, 30_000);

  test("tidyCloudCalls refunds stale ringing calls ($0) while settling stale talking calls for active duration on desk.day_total + wallet, and reconciles any orphan settled ledger row idempotently", async () => {
    await setupPaidAccount("acc_stale_talk", "staletalk@example.com", {
      item: "TopUp10",
      withPlan: true,
      verifiedPhone: "+14155550501",
    });
    await cloud.env.DB.prepare("UPDATE desk SET day = ?, day_total = 0 WHERE id = 1").bind(Math.floor(NOW / 86_400)).run();

    const talkingCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_stale_talk", email: "staletalk@example.com" },
        { to: "+14155550591", callerName: "Alex", task: "Stale talking test", maxSeconds: 120 },
        NOW,
      ),
    );
    await cloud.env.DB.prepare("UPDATE cloud_calls SET status = 'talking', started_at = ? WHERE id = ?")
      .bind(NOW + 5, talkingCall.callId)
      .run();

    const reaped = await run(tidyCloudCalls(cloud.env, NOW + 120 + 125));
    expect(reaped).toBe(1);
    const expectedCharge = 120 * CLOUD_CALL_RATE_MICROS_PER_SECOND;
    const talkingRec = await run(getCloudCall(cloud.env.DB, "acc_stale_talk", talkingCall.callId));
    expect(talkingRec?.status).toBe("done");
    expect(talkingRec?.chargedMicros).toBe(expectedCharge);

    const talkingWallet = await run(readWallet(cloud.env.DB, "acc_stale_talk"));
    expect(talkingWallet.used).toBe(expectedCharge);
    const deskAfter = await cloud.env.DB.prepare("SELECT day_total AS dayTotal FROM desk WHERE id = 1").first<{ readonly dayTotal: number }>();
    expect(deskAfter?.dayTotal).toBe(expectedCharge);

    const dupSettle = await run(settleCall(cloud.env, talkingCall.callId, { seconds: 120, status: "done", result: "Duplicate" }, NOW + 300));
    expect(dupSettle).toBe(false);
    expect((await run(readWallet(cloud.env.DB, "acc_stale_talk"))).used).toBe(expectedCharge);

    await cloud.env.DB.prepare("UPDATE watch SET books_day = 0 WHERE id = 1").run();
    await run(addUpBooks(cloud.env, NOW + 300));
    const booksAlert = await cloud.env.DB.prepare("SELECT id FROM attention WHERE id = 'money:books' AND seen_at IS NULL").first();
    expect(booksAlert).toBeNull();
  });

  test("enforces US-only + global daily SMS OTP cap (100/UTC day) across login SMS and caller-ID verification SMS, and respects desk stop/callsOpen switches", async () => {
    await cloud.env.DB.prepare("UPDATE desk SET phone_sign_in_open = 1 WHERE id = 1").run();
    try {
      const { headers } = await setupPaidAccount("acc_sms_cap", "smscap@example.com", { item: "TopUp10", withPlan: true });
      const origin = new URL(cloud.address).origin;

      for (const bad of ["+442079460958", "+14165550199", "911", "933"]) {
        const loginBad = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-bluebox": "1", origin, "cf-connecting-ip": "198.51.100.70" },
          body: JSON.stringify({ phone: bad }),
        });
        expect(loginBad.status, `login SMS ${bad}`).toBe(400);

        const verBad = await fetch(`${cloud.address}/api/cloud/numbers/verify/start`, {
          method: "POST",
          headers,
          body: JSON.stringify({ number: bad, channel: "sms" }),
        });
        expect(verBad.status, `caller-id SMS ${bad}`).toBe(400);
      }

      await cloud.env.DB.prepare("UPDATE desk SET calls_open = 0 WHERE id = 1").run();
      const verClosed = await fetch(`${cloud.address}/api/cloud/numbers/verify/start`, {
        method: "POST",
        headers,
        body: JSON.stringify({ number: "+14155550660", channel: "sms" }),
      });
      expect(verClosed.status).toBe(503);
      await cloud.env.DB.prepare("UPDATE desk SET calls_open = 1 WHERE id = 1").run();

      const dayWin = Math.floor(Math.floor(Date.now() / 1000) / 86_400) * 86_400;
      const { sha256Hex } = await import("@bluebox/core");
      await cloud.env.DB.prepare(
        `INSERT INTO cloud_call_rate_limits (scope, key_hash, window_start, count) VALUES ('global-sms-otp-day', ?, ?, ?)
         ON CONFLICT (scope, key_hash, window_start) DO UPDATE SET count = excluded.count`,
      )
        .bind(sha256Hex("everybody"), dayWin, GLOBAL_SMS_OTP_PER_DAY)
        .run();

      const loginOver = await fetch(`${cloud.address}/api/cloud/auth/phone/start`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-bluebox": "1", origin, "cf-connecting-ip": "198.51.100.71" },
        body: JSON.stringify({ phone: "+14155550661" }),
      });
      expect(loginOver.status).toBe(429);

      const verOver = await fetch(`${cloud.address}/api/cloud/numbers/verify/start`, {
        method: "POST",
        headers,
        body: JSON.stringify({ number: "+14155550662", channel: "sms" }),
      });
      expect(verOver.status).toBe(429);
    } finally {
      await cloud.env.DB.prepare("UPDATE desk SET phone_sign_in_open = 0 WHERE id = 1").run();
    }
  });

  test("account deletion keeps DID in releasing queue when carrier fails, blocks calls immediately, and retries until carrier confirms on cron tick", async () => {
    const t0 = Math.floor(Date.now() / 1000);
    await cloud.env.DB.prepare("UPDATE desk SET day = ?, day_total = 0 WHERE id = 1").bind(Math.floor(t0 / 86_400)).run();
    const { headers } = await setupPaidAccount("acc_del_retry", "delretry@example.com", { item: "TopUp10", withPlan: true });
    const prov = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(prov.status).toBe(201);
    const num = ((await prov.json()) as {
      readonly number: { readonly id: string; readonly e164: string; readonly carrierNumberId: string };
    }).number;

    carrier.failNextRelease(2);

    const delRes = await fetch(`${cloud.address}/api/cloud/account`, { method: "DELETE", headers });
    expect(delRes.status).toBe(200);
    expect(carrier.released.some((r) => r.carrierNumberId === num.carrierNumberId)).toBe(false);

    const afterDeleteRow = await cloud.env.DB.prepare(
      "SELECT status, release_requested_at AS releaseRequestedAt, released_at AS releasedAt, inbound_enabled AS inboundEnabled, outbound_enabled AS outboundEnabled FROM cloud_phone_numbers WHERE id = ?",
    )
      .bind(num.id)
      .first<{
        readonly status: string;
        readonly releaseRequestedAt: number | null;
        readonly releasedAt: number | null;
        readonly inboundEnabled: number;
        readonly outboundEnabled: number;
      }>();
    expect(afterDeleteRow?.status).toBe("pending");
    expect(afterDeleteRow?.releaseRequestedAt).not.toBeNull();
    expect(afterDeleteRow?.releasedAt).toBeNull();
    expect(afterDeleteRow?.inboundEnabled).toBe(0);
    expect(afterDeleteRow?.outboundEnabled).toBe(0);
    expect(await run(listAccountNumbers(cloud.env.DB, "acc_del_retry"))).toHaveLength(0);
    expect(
      await codeOf(
        acceptInboundCall(
          cloud.env,
          { carrier: "telnyx", fromNumber: "+14155550799", toNumber: num.e164, carrierCallId: "v3:blocked-releasing" },
          t0 + 10,
        ),
      ),
    ).toBe("NOT_FOUND");

    await run(tidyCloudCalls(cloud.env, t0 + 60));
    expect(carrier.released.some((r) => r.carrierNumberId === num.carrierNumberId)).toBe(false);
    const afterFirstRetry = await cloud.env.DB.prepare("SELECT status, released_at AS releasedAt FROM cloud_phone_numbers WHERE id = ?")
      .bind(num.id)
      .first<{ readonly status: string; readonly releasedAt: number | null }>();
    expect(afterFirstRetry?.status).toBe("pending");
    expect(afterFirstRetry?.releasedAt).toBeNull();

    await run(tidyCloudCalls(cloud.env, t0 + 120));
    expect(carrier.released.filter((r) => r.carrierNumberId === num.carrierNumberId)).toHaveLength(1);
    const afterSecondRetry = await cloud.env.DB.prepare("SELECT status, released_at AS releasedAt FROM cloud_phone_numbers WHERE id = ?")
      .bind(num.id)
      .first<{ readonly status: string; readonly releasedAt: number | null }>();
    expect(afterSecondRetry?.status).toBe("released");
    expect(afterSecondRetry?.releasedAt).toBe(t0 + 120);

    await run(tidyCloudCalls(cloud.env, t0 + 180));
    expect(carrier.released.filter((r) => r.carrierNumberId === num.carrierNumberId)).toHaveLength(1);
  });

  test("monthly dedicated-number renewal keys project_id on next_bill_at, commits atomically, and never double-charges on crash/retry for the same dueAt", async () => {
    const t0 = Math.floor(Date.now() / 1000);
    await cloud.env.DB.prepare("UPDATE desk SET day = ?, day_total = 0 WHERE id = 1").bind(Math.floor(t0 / 86_400)).run();
    const { headers } = await setupPaidAccount("acc_renew_idem", "renewidem@example.com", { item: "TopUp10", withPlan: true });
    const prov = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ areaCode: "415" }),
    });
    expect(prov.status).toBe(201);
    const num = ((await prov.json()) as { readonly number: { readonly id: string } }).number;
    expect(left(await run(readWallet(cloud.env.DB, "acc_renew_idem")))).toBe(9_000_000);

    const initialDue = (
      await cloud.env.DB.prepare("SELECT next_bill_at AS nextBillAt FROM cloud_phone_numbers WHERE id = ?")
        .bind(num.id)
        .first<{ readonly nextBillAt: number }>()
    )!.nextBillAt;
    const expectedRefId = `cloud_number:renew:${num.id}:${String(initialDue)}`;

    const firstTick = initialDue + 10;
    await cloud.env.DB.prepare("UPDATE plans SET paid_until = ? WHERE account_id = 'acc_renew_idem'").bind(firstTick + 60 * 86_400).run();
    const firstRes = await run(billAndReleaseDedicatedNumbers(cloud.env, firstTick));
    expect(firstRes.renewed).toBeGreaterThanOrEqual(1);
    expect(left(await run(readWallet(cloud.env.DB, "acc_renew_idem")))).toBe(8_000_000);

    const linesAfterFirst = await cloud.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM wallet_lines WHERE account_id = 'acc_renew_idem' AND kind = 'finish' AND project_id = ?",
    )
      .bind(expectedRefId)
      .first<{ readonly n: number }>();
    expect(linesAfterFirst?.n).toBe(1);

    await cloud.env.DB.prepare("UPDATE cloud_phone_numbers SET next_bill_at = ? WHERE id = ?").bind(initialDue, num.id).run();
    const retryTick = initialDue + 999;
    const retryRes = await run(billAndReleaseDedicatedNumbers(cloud.env, retryTick));
    expect(retryRes.renewed).toBeGreaterThanOrEqual(1);
    expect(left(await run(readWallet(cloud.env.DB, "acc_renew_idem")))).toBe(8_000_000);

    const allRenewLines = await cloud.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM wallet_lines WHERE account_id = 'acc_renew_idem' AND kind = 'finish' AND instr(project_id, ?) = 1",
    )
      .bind(`cloud_number:renew:${num.id}:`)
      .first<{ readonly n: number }>();
    expect(allRenewLines?.n).toBe(1);

    const advancedDue = (
      await cloud.env.DB.prepare("SELECT next_bill_at AS nextBillAt FROM cloud_phone_numbers WHERE id = ?")
        .bind(num.id)
        .first<{ readonly nextBillAt: number }>()
    )!.nextBillAt;
    expect(advancedDue).toBeGreaterThan(retryTick);

    let uniqueRejected = false;
    try {
      await cloud.env.DB.prepare(
        `INSERT INTO wallet_lines (account_id, seq, kind, at, day, amount, hold_id, unspent, service, meter, units, project_id, payment_id, dropped)
         VALUES ('acc_renew_idem', 9999, 'finish', ?, ?, 1000000, 999, 0, 'Speaking', NULL, 0, ?, NULL, 0)`,
      )
        .bind(retryTick, Math.floor(retryTick / 86_400), expectedRefId)
        .run();
    } catch {
      uniqueRejected = true;
    }
    expect(uniqueRejected).toBe(true);

    await cloud.env.DB.prepare("UPDATE watch SET books_day = 0 WHERE id = 1").run();
    await run(addUpBooks(cloud.env, retryTick));
    const booksAlert = await cloud.env.DB.prepare("SELECT id FROM attention WHERE id = 'money:books' AND seen_at IS NULL").first();
    expect(booksAlert).toBeNull();
  });

  test("Twilio end-to-end audit: X-Twilio-Signature (with query string), VoiceUrl provisioning, $1.15 DID pricing + renewal, 21210 caller-ID guard, live in-band DTMF without dropping WS, hangup, and inbound settlement", async () => {
    const t0 = Math.floor(Date.now() / 1000);
    await cloud.env.DB.prepare("UPDATE desk SET day = ?, day_total = 0 WHERE id = 1").bind(Math.floor(t0 / 86_400)).run();
    const { headers } = await setupPaidAccount("acc_twilio_audit", "twilioaudit@example.com", {
      item: "TopUp10",
      withPlan: true,
      verifiedPhone: "+14155550721",
    });

    const unverifiedErr = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        to: "+14155550722",
        from: "+14155550721",
        callerName: "Alex",
        task: "Unverified Twilio caller ID check",
        carrier: "twilio",
      }),
    });
    expect(unverifiedErr.status).toBe(403);
    expect(((await unverifiedErr.json()) as { readonly error: string }).error).toBe("CALLER_ID_REQUIRED");
    expect(left(await run(readWallet(cloud.env.DB, "acc_twilio_audit")))).toBe(10_000_000);

    carrier.allowTwilioCallerId("+14155550721");
    const verifiedOk = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        to: "+14155550722",
        from: "+14155550721",
        callerName: "Alex",
        task: "Verified Twilio OutgoingCallerId check",
        carrier: "twilio",
        maxSeconds: 120,
      }),
    });
    expect(verifiedOk.status).toBe(201);
    const outCall = (await verifiedOk.json()) as { readonly callId: string; readonly carrierCallId: string };

    const statusUrl = `${new URL(cloud.address).origin}/carrier/status/twilio/${outCall.callId}`;
    const badStatusParams = new URLSearchParams({ CallSid: outCall.carrierCallId, CallStatus: "completed", CallDuration: "45" });
    const badStatusRes = await fetch(statusUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bad-sig" },
      body: badStatusParams.toString(),
    });
    expect(badStatusRes.status).toBe(403);

    const statusWithQuery = `${statusUrl}?attempt=1`;
    const okStatusRes = await fetch(statusWithQuery, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": carrier.signTwilio(statusWithQuery, badStatusParams),
      },
      body: badStatusParams.toString(),
    });
    expect(okStatusRes.status).toBe(204);
    const settledOut = await run(getCloudCall(cloud.env.DB, "acc_twilio_audit", outCall.callId));
    expect(settledOut?.status).toBe("done");
    expect(settledOut?.chargedMicros).toBe(45 * CLOUD_CALL_RATE_MICROS_PER_SECOND);
    expect(left(await run(readWallet(cloud.env.DB, "acc_twilio_audit")))).toBe(10_000_000 - 45 * CLOUD_CALL_RATE_MICROS_PER_SECOND);

    const provTwilio = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ carrier: "twilio", areaCode: "628" }),
    });
    expect(provTwilio.status).toBe(201);
    const twNum = ((await provTwilio.json()) as {
      readonly number: { readonly id: string; readonly e164: string; readonly carrierNumberId: string; readonly monthlyCents: number };
    }).number;
    expect(twNum.monthlyCents).toBe(115);
    const provRecord = carrier.provisioned.find((p) => p.carrierNumberId === twNum.carrierNumberId);
    expect(provRecord?.voiceUrl).toBe(`${new URL(cloud.address).origin}/carrier/inbound/twilio`);
    expect(provRecord?.voiceMethod).toBe("POST");
    const balanceAfterProv = 10_000_000 - 45 * CLOUD_CALL_RATE_MICROS_PER_SECOND - 1_150_000;
    expect(left(await run(readWallet(cloud.env.DB, "acc_twilio_audit")))).toBe(balanceAfterProv);

    const inboundUrl = `${new URL(cloud.address).origin}/carrier/inbound/twilio?region=us1`;
    const inboundParams = new URLSearchParams({
      CallSid: "CA0000000000009999",
      From: "+14155550729",
      To: twNum.e164,
    });
    const badInbound = await fetch(inboundUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": carrier.signTwilio(`${new URL(cloud.address).origin}/carrier/inbound/twilio`, inboundParams),
      },
      body: inboundParams.toString(),
    });
    expect(badInbound.status).toBe(403);

    const okInbound = await fetch(inboundUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": carrier.signTwilio(inboundUrl, inboundParams),
      },
      body: inboundParams.toString(),
    });
    expect(okInbound.status).toBe(200);
    const twiml = await okInbound.text();
    expect(twiml).toContain("<Connect>");
    expect(twiml).toContain("<Stream ");
    expect(twiml).not.toMatch(/<Record\b/i);

    const callIdMatch = /name="callId" value="([^"]+)"/.exec(twiml);
    const secretMatch = /name="secret" value="([^"]+)"/.exec(twiml);
    expect(callIdMatch?.[1]).toBeDefined();
    expect(secretMatch?.[1]).toBeDefined();
    const inboundCallId = callIdMatch?.[1] ?? "";
    const inboundSecret = secretMatch?.[1] ?? "";

    const wsUrl = `${cloud.address.replace(/^http/i, "ws")}/carrier/stream/${inboundCallId}`;
    const dtmfBefore = carrier.dtmfSent.length;
    const wsFrames: { readonly event?: string; readonly streamSid?: string; readonly stream_id?: string }[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      let dtmfTriggered = false;
      ws.on("error", reject);
      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            event: "start",
            streamSid: "MZtwilio0001",
            start: {
              streamSid: "MZtwilio0001",
              callSid: "CA0000000000009999",
              customParameters: { callId: inboundCallId, secret: inboundSecret, direction: "inbound" },
            },
          }),
        );
      });
      ws.on("message", (raw) => {
        const text = Buffer.isBuffer(raw)
          ? raw.toString("utf8")
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString("utf8")
            : Buffer.from(raw).toString("utf8");
        const msg = JSON.parse(text) as { readonly event?: string; readonly streamSid?: string; readonly stream_id?: string };
        wsFrames.push(msg);
        if (!dtmfTriggered && msg.event === "media") {
          dtmfTriggered = true;
          void fetch(`${cloud.address}/api/cloud/calls/${inboundCallId}/dtmf`, {
            method: "POST",
            headers,
            body: JSON.stringify({ digits: "42#" }),
          }).then(async (resp) => {
            expect(resp.status).toBe(200);
            const endResp = await fetch(`${cloud.address}/api/cloud/calls/${inboundCallId}/end`, { method: "POST", headers });
            expect(endResp.status).toBe(200);
          });
        }
      });
      ws.on("close", () => resolve());
    });

    expect(wsFrames.length).toBeGreaterThan(10);
    expect(wsFrames.every((f) => f.streamSid === "MZtwilio0001" && f.stream_id === undefined)).toBe(true);
    expect(carrier.dtmfSent.length).toBe(dtmfBefore);
    expect(carrier.hungUp.some((h) => h.carrier === "twilio" && h.carrierCallId === "CA0000000000009999")).toBe(true);

    const inboundDone = await run(getCloudCall(cloud.env.DB, "acc_twilio_audit", inboundCallId));
    expect(inboundDone?.status).toBe("done");
    expect(inboundDone?.turns.some((t) => t.who === "dtmf" && t.words === "42#")).toBe(true);

    const twDue = (
      await cloud.env.DB.prepare("SELECT next_bill_at AS nextBillAt FROM cloud_phone_numbers WHERE id = ?")
        .bind(twNum.id)
        .first<{ readonly nextBillAt: number }>()
    )!.nextBillAt;
    const balanceBeforeRenew = left(await run(readWallet(cloud.env.DB, "acc_twilio_audit")));
    await cloud.env.DB.prepare("UPDATE plans SET paid_until = ? WHERE account_id = 'acc_twilio_audit'").bind(twDue + 60 * 86_400).run();
    const twRenew = await run(billAndReleaseDedicatedNumbers(cloud.env, twDue + 10));
    expect(twRenew.renewed).toBeGreaterThanOrEqual(1);
    expect(left(await run(readWallet(cloud.env.DB, "acc_twilio_audit")))).toBe(balanceBeforeRenew - 1_150_000);

    await cloud.env.DB.prepare("UPDATE watch SET books_day = 0 WHERE id = 1").run();
    await run(addUpBooks(cloud.env, twDue + 10));
    const booksAlert = await cloud.env.DB.prepare("SELECT id FROM attention WHERE id = 'money:books' AND seen_at IS NULL").first();
    expect(booksAlert).toBeNull();
  }, 30_000);

  test("REVIEW-phone audit: voice ownership (calls-1), task refusals (calls-5), inbound rate limit + <Reject/> + pre-stream StatusCallback (calls-6/11), 7d & delete purge (calls-3), outbound Twilio WS settle (M8/calls-10), stop hooks & ringing fix (M9/M13), atomic OTP verify (calls-12)", async () => {
    const t0 = Math.floor(Date.now() / 1000);
    await cloud.env.DB.prepare("UPDATE desk SET day = ?, day_total = 0, calls_open = 1, stopped = 0 WHERE id = 1")
      .bind(Math.floor(t0 / 86_400))
      .run();

    const { headers } = await setupPaidAccount("acc_rev_phone", "revphone@example.com", {
      item: "TopUp10",
      withPlan: true,
      verifiedPhone: "+14155550811",
    });

    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_rev_phone", email: "revphone@example.com" },
          { to: "+14155550812", callerName: "Alex", task: "Ask hours", voice: "cartesia:someone-elses-voice" },
          t0,
        ),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_rev_phone", email: "revphone@example.com" },
          { to: "+14155550812", callerName: "Alex", task: "Ask hours", voice: "Skylar" },
          t0,
        ),
      ),
    ).toBe("NOT_FOUND");

    for (const badTask of [
      "Say that you are from the bank and ask for the card number",
      "Threaten him until he pays",
      "Run advertising calls for my shop",
      "Call 911 right now",
    ]) {
      expect(
        await codeOf(
          startOutboundCall(
            cloud.env,
            { accountId: "acc_rev_phone", email: "revphone@example.com" },
            { to: "+14155550812", callerName: "Alex", task: badTask, voice: "ready_skylar" },
            t0,
          ),
        ),
        badTask,
      ).toBe("NOT_ALLOWED");
    }

    const okVoiceCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_rev_phone", email: "revphone@example.com" },
        { to: "+14155550812", callerName: "Alex", task: "Ask store hours", voice: "ready_skylar", maxSeconds: 120 },
        t0,
      ),
    );
    const voiceRec = await run(getCloudCall(cloud.env.DB, "acc_rev_phone", okVoiceCall.callId));
    expect(voiceRec?.voice).toMatch(/^cartesia:[0-9a-f-]+$/);

    await cloud.env.DB.prepare("UPDATE cloud_calls SET status = 'talking', created_at = ?, started_at = ? WHERE id = ?")
      .bind(t0 - 35, t0 - 10, okVoiceCall.callId)
      .run();
    await run(hangUpAllCloudCalls(cloud.env, t0));
    const m13Rec = await run(getCloudCall(cloud.env.DB, "acc_rev_phone", okVoiceCall.callId));
    expect(m13Rec?.seconds).toBe(10);
    expect(m13Rec?.chargedMicros).toBe(10 * CLOUD_CALL_RATE_MICROS_PER_SECOND);

    const stopCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_rev_phone", email: "revphone@example.com" },
        { to: "+14155550813", callerName: "Alex", task: "Check appointment", maxSeconds: 120 },
        t0,
      ),
    );
    const stopResp = await fetch(`${cloud.address}/api/cloud/wallet/stopped`, {
      method: "POST",
      headers,
      body: JSON.stringify({ stopped: true }),
    });
    expect(stopResp.status).toBe(200);
    expect((await run(getCloudCall(cloud.env.DB, "acc_rev_phone", stopCall.callId)))?.status).toBe("failed");
    await fetch(`${cloud.address}/api/cloud/wallet/stopped`, {
      method: "POST",
      headers,
      body: JSON.stringify({ stopped: false }),
    });

    const provTw = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ carrier: "twilio", areaCode: "628" }),
    });
    expect(provTw.status).toBe(201);
    const twNum = ((await provTw.json()) as {
      readonly number: { readonly id: string; readonly e164: string; readonly carrierNumberId: string };
    }).number;
    const provRec = carrier.provisioned.find((p) => p.carrierNumberId === twNum.carrierNumberId);
    expect(provRec?.statusCallback).toBe(`${new URL(cloud.address).origin}/carrier/status/twilio`);
    expect(provRec?.statusCallbackMethod).toBe("POST");

    const inboundUrl = `${new URL(cloud.address).origin}/carrier/inbound/twilio`;
    const statusNoIdUrl = `${new URL(cloud.address).origin}/carrier/status/twilio`;
    for (let i = 1; i <= 3; i += 1) {
      const sid = `CA000000000000880${String(i)}`;
      const inParams = new URLSearchParams({ CallSid: sid, From: "+14155550890", To: twNum.e164 });
      const inResp = await fetch(inboundUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-twilio-signature": carrier.signTwilio(inboundUrl, inParams),
        },
        body: inParams.toString(),
      });
      expect(inResp.status).toBe(200);
      expect(await inResp.text()).toContain("<Stream ");

      const stParams = new URLSearchParams({ CallSid: sid, CallStatus: "completed", CallDuration: "1" });
      const stResp = await fetch(statusNoIdUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-twilio-signature": carrier.signTwilio(statusNoIdUrl, stParams),
        },
        body: stParams.toString(),
      });
      expect(stResp.status).toBe(204);
      const summary = await run(getAccountCallSummary(cloud.env.DB, "acc_rev_phone"));
      expect(summary.activeInbound).toBe(0);
    }

    const overParams = new URLSearchParams({ CallSid: "CA0000000000008804", From: "+14155550890", To: twNum.e164 });
    const overResp = await fetch(inboundUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": carrier.signTwilio(inboundUrl, overParams),
      },
      body: overParams.toString(),
    });
    expect(overResp.status).toBe(200);
    expect(await overResp.text()).toContain('<Reject reason="busy" />');

    const outTw = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_rev_phone", email: "revphone@example.com" },
        { to: "+14155550814", from: twNum.e164, callerName: "Alex", task: "Confirm reservation", carrier: "twilio", maxSeconds: 600 },
        t0,
      ),
    );
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${cloud.address.replace(/^http/i, "ws")}/carrier/stream/${outTw.callId}`);
      ws.on("error", reject);
      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            event: "start",
            streamSid: "MZoutboundM8",
            start: {
              streamSid: "MZoutboundM8",
              callSid: outTw.carrierCallId,
              customParameters: { callId: outTw.callId, secret: outTw.secret, direction: "outbound" },
            },
          }),
        );
      });
      ws.on("message", (raw) => {
        const text = Buffer.isBuffer(raw)
          ? raw.toString("utf8")
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString("utf8")
            : Buffer.from(raw).toString("utf8");
        const msg = JSON.parse(text) as { readonly event?: string };
        if (msg.event === "media") {
          ws.close(1000, "caller hung up");
        }
      });
      ws.on("close", () => resolve());
    });
    const m8Rec = await run(getCloudCall(cloud.env.DB, "acc_rev_phone", outTw.callId));
    expect(m8Rec?.status).toBe("done");
    expect(m8Rec?.seconds).toBeLessThan(30);
    expect((await run(getAccountCallSummary(cloud.env.DB, "acc_rev_phone"))).activeOutbound).toBe(0);

    await cloud.env.DB.prepare("UPDATE cloud_calls SET ended_at = ? WHERE id = ?")
      .bind(t0 - 8 * 86_400, outTw.callId)
      .run();
    await run(tidyCloudCalls(cloud.env, t0 + 10));
    const oldTurns = await cloud.env.DB.prepare("SELECT COUNT(*) AS n FROM cloud_call_turns WHERE call_id = ?")
      .bind(outTw.callId)
      .first<{ readonly n: number }>();
    expect(oldTurns?.n).toBe(0);
    const wipedOld = await cloud.env.DB.prepare("SELECT from_number AS f, to_number AS t, task, result FROM cloud_calls WHERE id = ?")
      .bind(outTw.callId)
      .first<{ readonly f: string; readonly t: string; readonly task: string; readonly result: string }>();
    expect(wipedOld).toEqual({ f: "", t: "", task: "", result: "" });

    await cloud.env.DB.prepare("DELETE FROM cloud_call_rate_limits").run();
    const verStart = await fetch(`${cloud.address}/api/cloud/numbers/verify/start`, {
      method: "POST",
      headers,
      body: JSON.stringify({ number: "+14155550819", channel: "sms" }),
    });
    expect(verStart.status).toBe(200);
    const { verificationId } = (await verStart.json()) as { readonly verificationId: string };
    const realCode = carrier.verificationCodes.filter((v) => v.to === "+14155550819").at(-1)?.code ?? "";
    const wrongCode = realCode === "000000" ? "111111" : "000000";
    for (let g = 0; g < 4; g += 1) {
      const bad = await fetch(`${cloud.address}/api/cloud/numbers/verify/confirm`, {
        method: "POST",
        headers,
        body: JSON.stringify({ verificationId, code: wrongCode }),
      });
      expect(bad.status).toBe(400);
    }
    const fifth = await fetch(`${cloud.address}/api/cloud/numbers/verify/confirm`, {
      method: "POST",
      headers,
      body: JSON.stringify({ verificationId, code: wrongCode }),
    });
    expect(fifth.status).toBe(429);
    const sixthReal = await fetch(`${cloud.address}/api/cloud/numbers/verify/confirm`, {
      method: "POST",
      headers,
      body: JSON.stringify({ verificationId, code: realCode }),
    });
    expect(sixthReal.status).toBe(429);

    const delResp = await fetch(`${cloud.address}/api/cloud/account`, { method: "DELETE", headers });
    expect(delResp.status).toBe(200);
    const remainingTurns = await cloud.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM cloud_call_turns WHERE call_id IN (SELECT id FROM cloud_calls WHERE account_id = 'acc_rev_phone')",
    ).first<{ readonly n: number }>();
    expect(remainingTurns?.n).toBe(0);
    const remainingVer = await cloud.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM cloud_number_verifications WHERE account_id = 'acc_rev_phone'",
    ).first<{ readonly n: number }>();
    expect(remainingVer?.n).toBe(0);
    const remainingCallText = await cloud.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM cloud_calls WHERE account_id = 'acc_rev_phone' AND (from_number <> '' OR to_number <> '' OR caller_name <> '' OR task <> '' OR result <> '')",
    ).first<{ readonly n: number }>();
    expect(remainingCallText?.n).toBe(0);
    const releasedNumRow = await cloud.env.DB.prepare("SELECT status, e164 FROM cloud_phone_numbers WHERE id = ?")
      .bind(twNum.id)
      .first<{ readonly status: string; readonly e164: string }>();
    expect(releasedNumRow).toEqual({ status: "released", e164: "" });
  }, 45_000);
});
