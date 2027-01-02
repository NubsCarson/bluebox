// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/money.md, "Story: Pay first, then use"
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CLOUD_WORDS_VERSION } from "@bluebox/core";
import { addKey } from "../src/access/account.vibe";
import { pkceS256 } from "../src/mcp/crypto.ts";
import { recordPayment } from "../src/money/wallet.vibe";
import { PUBLIC_URL, addAccount, run, startCloud, type RunningCloud } from "./cloud.ts";
import { startFakeCarrier, type FakeCarrierServer } from "./fake-carrier.ts";
import { cartesiaVars, startCartesia, type FakeCartesia } from "./fake-cartesia.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";

const CHATGPT_REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";
const CLAUDE_REDIRECT = "https://claude.ai/api/mcp/auth_callback";

let cloud: RunningCloud;
let carrier: FakeCarrierServer;
let mail: FakeMail;
let cartesia: FakeCartesia;

async function fundAccount(env: RunningCloud["env"], accountId: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("INSERT OR IGNORE INTO projects (id, account_id, name, created_at) VALUES (?, ?, 'Default', ?)")
    .bind(`prj_${accountId}`, accountId, now)
    .run();
  await env.DB.prepare(
    "INSERT INTO plans (account_id, item, subscription_id, paid_until, ending, as_of, card_said_no) VALUES (?, 'Bluebox', ?, ?, 0, ?, 0) ON CONFLICT (account_id) DO UPDATE SET paid_until = excluded.paid_until, as_of = excluded.as_of",
  )
    .bind(accountId, `sub_${accountId}`, now + 30 * 86_400, now)
    .run();
  await run(
    recordPayment(
      env.DB,
      accountId,
      { id: `pi_${accountId}_${String(now)}`, item: "TopUp100", charged: 10_000, returned: 0, disputed: false, readAt: 1 },
      now,
    ),
  );
}

function extractCookie(response: { readonly headers: { readonly getSetCookie: () => readonly string[] } }, name: string): string {
  const cookies = response.headers.getSetCookie();
  const found = cookies.find((header) => header.startsWith(`${name}=`));
  if (found === undefined) return "";
  return found.slice(name.length + 1).split(";")[0] ?? "";
}

function extractHidden(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]+)"`).exec(html);
  return match?.[1] ?? "";
}

function wayBackOf(response: Awaited<ReturnType<RunningCloud["fetch"]>>): URL {
  expect(response.status).toBe(200);
  expect(response.headers.get("location")).toBeNull();
  const [, address = ""] = /^0;url=(.+)$/.exec(response.headers.get("refresh") ?? "") ?? [];
  return new URL(address);
}

function formPost(path: string, body: Readonly<Record<string, string>>, cookies: readonly string[]) {
  return cloud.fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: cookies.filter((c) => c !== "").join("; "),
    },
    body: new URLSearchParams(body).toString(),
    redirect: "manual",
  });
}

async function mcpPost(
  path: "/mcp" | "/mcp/openai",
  body: unknown,
  token?: string,
) {
  const response = await cloud.fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text === "" ? {} : (JSON.parse(text) as Readonly<Record<string, unknown>>),
  };
}

beforeAll(async () => {
  carrier = await startFakeCarrier();
  mail = await startMail();
  cartesia = await startCartesia();
  cloud = await startCloud({
    CLOUD_MAIL_API: mail.url,
    CLOUD_MAIL_FROM: "codes@example.com",
    CLOUD_CALLS_ENABLED: "1",
    CLOUD_CARRIER_PRIMARY: "telnyx",
    CLOUD_NEVER_KEY: "test-never-key-".repeat(3),
    ...carrier.envVars(),
    ...cartesiaVars(cartesia),
  });
  await cloud.env.DB.prepare(
    "UPDATE desk SET stopped = 0, signups_open = 1, speaking_open = 1, listening_open = 1, links_open = 1, free_open = 1, calls_open = 1 WHERE id = 1",
  ).run();
}, 60_000);

afterAll(async () => {
  await cloud.close();
  await carrier.close();
  await mail.close();
  await cartesia.close();
});

describe("Public REST /v1 API and OpenAPI 3.1 Spec", () => {
  test("serves /v1/health, /v1/openapi.json, and /.well-known/openapi.json with complete Bearer schemas", async () => {
    const healthRes = await cloud.fetch("/v1/health");
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      readonly ok: boolean;
      readonly service: string;
      readonly capabilities: Readonly<Record<string, boolean>>;
      readonly endpoints: Readonly<Record<string, string>>;
    };
    expect(health.ok).toBe(true);
    expect(health.service).toBe("bluebox-cloud");
    expect(health.capabilities.voice).toBe(true);
    expect(health.capabilities.cloud_calls).toBe(true);
    expect(health.capabilities.remote_mcp).toBe(true);
    expect(health.endpoints.openapi).toBe(`${PUBLIC_URL}/v1/openapi.json`);
    expect(health.endpoints.mcp).toBe(`${PUBLIC_URL}/mcp`);
    expect(health.endpoints.mcp_openai).toBe(`${PUBLIC_URL}/mcp/openai`);

    for (const specPath of ["/v1/openapi.json", "/.well-known/openapi.json"]) {
      const specRes = await cloud.fetch(specPath);
      expect(specRes.status).toBe(200);
      expect(specRes.headers.get("access-control-allow-origin")).toBe("*");
      const spec = (await specRes.json()) as {
        readonly openapi: string;
        readonly components: { readonly securitySchemes: Readonly<Record<string, unknown>> };
        readonly paths: Readonly<Record<string, unknown>>;
      };
      expect(spec.openapi).toBe("3.1.0");
      expect(spec.components.securitySchemes).toHaveProperty("bearerAuth");
      for (const route of [
        "/v1/health",
        "/v1/left",
        "/v1/voices",
        "/v1/audio/speech",
        "/tts/bytes",
        "/v1/audio/transcriptions",
        "/v1/chat/completions",
        "/v1/calls",
        "/v1/calls/{id}",
        "/v1/calls/{id}/dtmf",
        "/v1/calls/{id}/end",
        "/v1/numbers",
        "/v1/numbers/dedicated",
        "/v1/numbers/{id}",
      ]) {
        expect(spec.paths).toHaveProperty(route);
      }
    }
  });

  test("authenticates Bearer bb_... keys across /v1/left, /v1/numbers, and /v1/calls lifecycle and rejects invalid keys with 401", async () => {
    const badLeft = await cloud.fetch("/v1/left", { headers: { authorization: "Bearer bb_invalid_probe_key" } });
    expect(badLeft.status).toBe(401);
    const badCalls = await cloud.fetch("/v1/calls", { headers: { authorization: "Bearer bb_invalid_probe_key" } });
    expect(badCalls.status).toBe(401);

    await addAccount(cloud.env, "acc_v1_api", "dev@example.com");
    await fundAccount(cloud.env, "acc_v1_api");
    const apiKey = await run(addKey(cloud.env.DB, "prj_acc_v1_api", "Treg Key", Math.floor(Date.now() / 1000)));
    const authHeaders = { authorization: `Bearer ${apiKey}`, "content-type": "application/json" };

    const leftRes = await cloud.fetch("/v1/left", { headers: { authorization: `Bearer ${apiKey}` } });
    expect(leftRes.status).toBe(200);
    const leftBody = (await leftRes.json()) as { readonly left_micros: number; readonly plan: string };
    expect(leftBody.left_micros).toBeGreaterThan(0);
    expect(leftBody.plan).toBe("Bluebox");

    const provRes = await cloud.fetch("/v1/numbers/dedicated", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ area_code: "415" }),
    });
    expect(provRes.status).toBe(201);
    const provBody = (await provRes.json()) as { readonly number: { readonly id: string; readonly e164: string } };
    expect(provBody.number.e164).toMatch(/^\+1\d{10}$/);

    const listNumsRes = await cloud.fetch("/v1/numbers", { headers: { authorization: `Bearer ${apiKey}` } });
    expect(listNumsRes.status).toBe(200);
    const listNums = (await listNumsRes.json()) as { readonly numbers: readonly { readonly id: string }[] };
    expect(listNums.numbers.some((n) => n.id === provBody.number.id)).toBe(true);

    const startRes = await cloud.fetch("/v1/calls", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        to: "+14155550199",
        task: "Ask if they have a table for four at 7pm.",
        caller_name: "Alex",
        from: provBody.number.e164,
      }),
    });
    expect(startRes.status).toBe(201);
    const started = (await startRes.json()) as { readonly id: string; readonly callId: string; readonly status: string; readonly to: string };
    expect(started.id).toBe(started.callId);
    expect(started.status).toBe("ringing");
    expect(started.to).toBe("+14155550199");

    const statusRes = await cloud.fetch(`/v1/calls/${started.id}`, { headers: { authorization: `Bearer ${apiKey}` } });
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as { readonly id: string; readonly status: string; readonly caller_name: string };
    expect(statusBody.id).toBe(started.id);
    expect(statusBody.status).toBe("ringing");
    expect(statusBody.caller_name).toBe("Alex");

    const dtmfRes = await cloud.fetch(`/v1/calls/${started.id}/dtmf`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ digits: "2#" }),
    });
    expect(dtmfRes.status).toBe(200);
    expect(carrier.dtmfSent.some((d) => d.digits === "2#")).toBe(true);

    const endRes = await cloud.fetch(`/v1/calls/${started.id}/end`, { method: "POST", headers: authHeaders });
    expect(endRes.status).toBe(200);

    const listCallsRes = await cloud.fetch("/v1/calls", { headers: { authorization: `Bearer ${apiKey}` } });
    expect(listCallsRes.status).toBe(200);
    const listCalls = (await listCallsRes.json()) as { readonly calls: readonly { readonly id: string }[] };
    expect(listCalls.calls.some((c) => c.id === started.id)).toBe(true);

    const delRes = await cloud.fetch(`/v1/numbers/${provBody.number.id}`, { method: "DELETE", headers: { authorization: `Bearer ${apiKey}` } });
    expect(delRes.status).toBe(200);
  });

  test("gates /v1/calls with 503 NOT_OPEN when CLOUD_CALLS_ENABLED is off", async () => {
    const gated = await startCloud({ CLOUD_CALLS_ENABLED: "0" });
    try {
      const res = await gated.fetch("/v1/calls");
      expect(res.status).toBe(503);
      const body = (await res.json()) as { readonly error: string };
      expect(body.error).toBe("NOT_OPEN");
    } finally {
      await gated.close();
    }
  });
});

describe("Bluebox Cloud Remote MCP + OAuth 2.1 (ChatGPT / Claude / Codex / Antigravity)", () => {
  test("exposes RFC 9728 / RFC 8414 discovery, enforces 405 on GET/DELETE, enforces Human Airgap, and challenges with 401 WWW-Authenticate", async () => {
    const asMeta = await (await cloud.fetch("/.well-known/oauth-authorization-server")).json() as Readonly<Record<string, unknown>>;
    expect(asMeta.issuer).toBe(PUBLIC_URL);
    expect(asMeta.code_challenge_methods_supported).toEqual(["S256"]);
    expect(asMeta.client_id_metadata_document_supported).toBe(true);

    const prFull = await (await cloud.fetch("/.well-known/oauth-protected-resource/mcp")).json() as Readonly<Record<string, unknown>>;
    expect(prFull.resource).toBe(`${PUBLIC_URL}/mcp`);
    const prOpenAi = await (await cloud.fetch("/.well-known/oauth-protected-resource/mcp/openai")).json() as Readonly<Record<string, unknown>>;
    expect(prOpenAi.resource).toBe(`${PUBLIC_URL}/mcp/openai`);

    for (const mcpPath of ["/mcp", "/mcp/openai"]) {
      const getRes = await cloud.fetch(mcpPath, { method: "GET" });
      expect(getRes.status).toBe(405);
      expect(getRes.headers.get("allow")).toBe("POST");
      const delRes = await cloud.fetch(mcpPath, { method: "DELETE" });
      expect(delRes.status).toBe(405);
    }

    const init = await mcpPost("/mcp/openai", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2026-07-28" } });
    expect(init.status).toBe(200);
    expect((init.body.result as { readonly protocolVersion: string }).protocolVersion).toBe("2026-07-28");

    const listed = await mcpPost("/mcp/openai", { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (listed.body.result as { readonly tools: readonly Readonly<Record<string, unknown>>[] }).tools;
    expect(tools.length).toBeGreaterThanOrEqual(10);
    for (const tool of tools) {
      const schema = tool.inputSchema as { readonly additionalProperties: boolean };
      expect(schema.additionalProperties).toBe(false);
      expect(tool).toHaveProperty("annotations");
      expect(tool).toHaveProperty("_meta.securitySchemes");
    }

    const infoCall = await mcpPost("/mcp/openai", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "bluebox_info", arguments: {} } });
    expect(infoCall.status).toBe(200);
    const info = JSON.stringify(infoCall.body.result);
    expect(info).toContain("https://blueboxphone.com");
    expect(info).toContain("It needs a Bluebox account with an open plan.");
    expect(info).toContain("It calls ordinary US phone numbers for the person, paid from the balance of their plan.");
    expect(info).not.toMatch(/\$\s?\d|9\.99|free|top.?up|Canada/i);

    const emergencyCall = await mcpPost("/mcp/openai", {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "find_business_number", arguments: { words: "call 911 police" } },
    });
    expect((emergencyCall.body.result as { readonly isError: boolean }).isError).toBe(true);

    const airgapReject = await mcpPost("/mcp/openai", {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "bluebox_info", arguments: { otp: "123456" } },
    });
    expect((airgapReject.body.result as { readonly isError: boolean }).isError).toBe(true);
    expect(JSON.stringify(airgapReject.body.result)).toContain("Human Airgap");

    const unauth = await mcpPost("/mcp/openai", {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "bluebox_balance", arguments: {} },
    });
    expect(unauth.status).toBe(401);
    const challenge = unauth.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain(`resource_metadata="${PUBLIC_URL}/.well-known/oauth-protected-resource/mcp/openai"`);
    expect(challenge).toContain('scope="bluebox:read"');
  });

  test("completes full ChatGPT OAuth 2.1 DCR + Email Code + CSRF Consent + PKCE S256 + RFC 8707 + Refresh Reuse Revocation flow", async () => {
    const badDcr = await cloud.fetch("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ redirect_uris: ["javascript:alert(1)"] }),
    });
    expect(badDcr.status).toBe(400);

    const dcrRes = await cloud.fetch("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "ChatGPT",
        redirect_uris: [CHATGPT_REDIRECT],
        token_endpoint_auth_method: "none",
      }),
    });
    expect(dcrRes.status).toBe(201);
    const dcr = (await dcrRes.json()) as { readonly client_id: string };
    expect(dcr.client_id).toMatch(/^bbx_cli_/);

    const verifier = "bluebox-pkce-verifier-0123456789abcdefghijklmnopqrstuvwxyz";
    const challenge = pkceS256(verifier);
    const state = "chatgpt-state-99";
    const authUrl = new URL("/oauth/authorize", PUBLIC_URL);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", dcr.client_id);
    authUrl.searchParams.set("redirect_uri", CHATGPT_REDIRECT);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("resource", `${PUBLIC_URL}/mcp/openai`);
    authUrl.searchParams.set("scope", "bluebox:read bluebox:speak bluebox:call");

    const authGet = await cloud.fetch(authUrl.pathname + authUrl.search);
    expect(authGet.status).toBe(200);
    expect(authGet.headers.get("x-frame-options")).toBe("DENY");
    expect(authGet.headers.get("content-security-policy")).toContain("default-src 'none'");
    const browserCookie = extractCookie(authGet, "__Host-bbx-oauth");
    expect(browserCookie).not.toBe("");
    const signInHtml = await authGet.text();
    expect(signInHtml).toContain("Sign in to Bluebox");
    expect(signInHtml).not.toContain("LINE OPEN");
    expect(signInHtml).toContain("The access goes to <strong>chatgpt.com</strong>.");
    const reqId = extractHidden(signInHtml, "req");
    const csrf = extractHidden(signInHtml, "csrf");

    const emailSubmit = await formPost(
      "/oauth/authorize/email",
      { req: reqId, csrf, email: "chatgpt-user@example.com" },
      [`__Host-bbx-oauth=${browserCookie}`],
    );
    expect(emailSubmit.status).toBe(200);
    const emailCode = await mail.codeFor("chatgpt-user@example.com");

    const noYesYet = await formPost(
      "/oauth/authorize/code",
      { req: reqId, csrf, code: emailCode },
      [`__Host-bbx-oauth=${browserCookie}`],
    );
    expect(extractCookie(noYesYet, "__Host-bluebox")).toBe("");
    expect(await noYesYet.text()).toContain("I am 18 or older and I agree to the terms and the privacy page.");
    const codeSubmit = await formPost(
      "/oauth/authorize/code",
      { req: reqId, csrf, code: emailCode, agreed: String(CLOUD_WORDS_VERSION) },
      [`__Host-bbx-oauth=${browserCookie}`],
    );
    expect(codeSubmit.status).toBe(200);
    const sessionCookie = extractCookie(codeSubmit, "__Host-bluebox");
    expect(sessionCookie).not.toBe("");
    const consentHtml = await codeSubmit.text();
    expect(consentHtml).toContain("Allow ChatGPT?");
    expect(consentHtml).toContain("The access goes to <strong>chatgpt.com</strong>.");

    const badCsrfConsent = await formPost(
      "/oauth/authorize/consent",
      { req: reqId, csrf: "wrong-csrf" },
      [`__Host-bbx-oauth=${browserCookie}`, `__Host-bluebox=${sessionCookie}`],
    );
    expect(badCsrfConsent.status).toBe(403);

    const approveRes = await formPost(
      "/oauth/authorize/consent",
      { req: reqId, csrf },
      [`__Host-bbx-oauth=${browserCookie}`, `__Host-bluebox=${sessionCookie}`],
    );
    const redirected = wayBackOf(approveRes);
    expect(`${redirected.origin}${redirected.pathname}`).toBe(CHATGPT_REDIRECT);
    expect(redirected.searchParams.get("state")).toBe(state);
    expect(redirected.searchParams.get("iss")).toBe(PUBLIC_URL);
    const authCode = redirected.searchParams.get("code") ?? "";
    expect(authCode).toMatch(/^bbx_code_/);

    const wrongVerifierRes = await cloud.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcr.client_id,
        code: authCode,
        redirect_uri: CHATGPT_REDIRECT,
        code_verifier: "wrong-verifier-0123456789abcdefghijklmnopqrstuvwxyz",
        resource: `${PUBLIC_URL}/mcp/openai`,
      }).toString(),
    });
    expect(wrongVerifierRes.status).toBe(400);

    const tokenRes = await cloud.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcr.client_id,
        code: authCode,
        redirect_uri: CHATGPT_REDIRECT,
        code_verifier: verifier,
        resource: `${PUBLIC_URL}/mcp/openai`,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as {
      readonly access_token: string;
      readonly refresh_token: string;
      readonly token_type: string;
      readonly resource: string;
    };
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.resource).toBe(`${PUBLIC_URL}/mcp/openai`);

    const storedPlaintext = await cloud.env.DB.prepare("SELECT hash FROM mcp_oauth_tokens WHERE hash = ?").bind(tokens.access_token).first();
    expect(storedPlaintext).toBeNull();

    const accountRow = await cloud.env.DB.prepare("SELECT id FROM accounts WHERE email = ?").bind("chatgpt-user@example.com").first<{ readonly id: string }>();
    expect(accountRow).not.toBeNull();
    if (accountRow !== null) {
      await fundAccount(cloud.env, accountRow.id);
    }

    const wrongSurface = await mcpPost(
      "/mcp",
      { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "bluebox_balance", arguments: {} } },
      tokens.access_token,
    );
    expect(wrongSurface.status).toBe(401);

    const balanceRes = await mcpPost(
      "/mcp/openai",
      { jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "bluebox_balance", arguments: {} } },
      tokens.access_token,
    );
    expect(balanceRes.status).toBe(200);
    expect((balanceRes.body.result as { readonly structuredContent: { readonly plan: string } }).structuredContent.plan).toBe("Bluebox");

    const voicesRes = await mcpPost(
      "/mcp/openai",
      { jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "bluebox_voices", arguments: {} } },
      tokens.access_token,
    );
    expect(voicesRes.status).toBe(200);
    expect((voicesRes.body.result as { readonly structuredContent: { readonly voices: readonly unknown[] } }).structuredContent.voices.length).toBeGreaterThan(0);

    const noCallerIdCall = await mcpPost(
      "/mcp/openai",
      {
        jsonrpc: "2.0",
        id: 121,
        method: "tools/call",
        params: {
          name: "bluebox_call_start",
          arguments: { to: "+14155550188", task: "Check if the prescription is ready.", caller_name: "Sam" },
        },
      },
      tokens.access_token,
    );
    expect(noCallerIdCall.status).toBe(200);
    expect((noCallerIdCall.body.result as { readonly isError: boolean; readonly structuredContent: { readonly error: string } })).toMatchObject({
      isError: true,
      structuredContent: { error: "CALLER_ID_REQUIRED" },
    });

    if (accountRow !== null) {
      const nowSec = Math.floor(Date.now() / 1000);
      await cloud.env.DB.prepare(
        `INSERT INTO cloud_phone_numbers
           (id, account_id, e164, kind, carrier, carrier_number_id, monthly_cents, status, inbound_enabled, outbound_enabled, is_default, verified_at, created_at)
         VALUES ('num_chatgpt_ver', ?, '+14155550166', 'verified_caller_id', 'telnyx', NULL, 0, 'active', 0, 1, 0, ?, ?)`,
      )
        .bind(accountRow.id, nowSec, nowSec)
        .run();
    }

    const callStart = await mcpPost(
      "/mcp/openai",
      {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "bluebox_call_start",
          arguments: { to: "+14155550188", task: "Check if the prescription is ready.", caller_name: "Sam" },
        },
      },
      tokens.access_token,
    );
    expect(callStart.status).toBe(200);
    const startedCallId = (callStart.body.result as { readonly structuredContent: { readonly call_id: string } }).structuredContent.call_id;
    expect(startedCallId).toMatch(/^call_/);

    const callStatus = await mcpPost(
      "/mcp/openai",
      { jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "bluebox_call_status", arguments: { call_id: startedCallId } } },
      tokens.access_token,
    );
    expect((callStatus.body.result as { readonly structuredContent: { readonly status: string } }).structuredContent.status).toBe("ringing");

    const callEnd = await mcpPost(
      "/mcp/openai",
      { jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "bluebox_call_end", arguments: { call_id: startedCallId } } },
      tokens.access_token,
    );
    expect((callEnd.body.result as { readonly structuredContent: { readonly ok: boolean } }).structuredContent.ok).toBe(true);

    const oauthBuyNum = await cloud.fetch("/v1/numbers/dedicated", {
      method: "POST",
      headers: { authorization: `Bearer ${tokens.access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ area_code: "415" }),
    });
    expect(oauthBuyNum.status).toBe(403);
    expect(((await oauthBuyNum.json()) as { readonly error: string }).error).toBe("NOT_ALLOWED");

    const oauthDelNum = await cloud.fetch("/v1/numbers/num_chatgpt_ver", {
      method: "DELETE",
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(oauthDelNum.status).toBe(403);
    expect(((await oauthDelNum.json()) as { readonly error: string }).error).toBe("NOT_ALLOWED");

    const consentsRes = await cloud.fetch("/oauth/consents", { headers: { cookie: `__Host-bluebox=${sessionCookie}` } });
    expect(consentsRes.status).toBe(200);
    expect(await consentsRes.text()).toContain("ChatGPT");

    const refreshRes = await cloud.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: dcr.client_id,
        refresh_token: tokens.refresh_token,
        resource: `${PUBLIC_URL}/mcp/openai`,
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as { readonly access_token: string; readonly refresh_token: string };
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    await cloud.env.DB.prepare("UPDATE mcp_oauth_tokens SET rotated_at = rotated_at - 31 WHERE rotated_at IS NOT NULL").run();
    const reuseRes = await cloud.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: dcr.client_id,
        refresh_token: tokens.refresh_token,
      }).toString(),
    });
    expect(reuseRes.status).toBe(400);
    expect(((await reuseRes.json()) as { readonly error: string }).error).toBe("invalid_grant");

    const revokedAfterReuse = await mcpPost(
      "/mcp/openai",
      { jsonrpc: "2.0", id: 16, method: "tools/call", params: { name: "bluebox_balance", arguments: {} } },
      rotated.access_token,
    );
    expect(revokedAfterReuse.status).toBe(401);
  });

  test("completes Phone SMS 6-digit OTP OAuth flow, auto-verifies Caller ID, supports Cancel & /oauth/consents revocation", async () => {
    const dcr = (await (
      await cloud.fetch("/oauth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_REDIRECT], token_endpoint_auth_method: "none" }),
      })
    ).json()) as { readonly client_id: string };

    const verifier = "claude-pkce-verifier-9876543210abcdefghijklmnopqrstuvwxyz";
    const challenge = pkceS256(verifier);
    const authUrl = new URL("/oauth/authorize", PUBLIC_URL);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", dcr.client_id);
    authUrl.searchParams.set("redirect_uri", CLAUDE_REDIRECT);
    authUrl.searchParams.set("state", "claude-st-1");
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("resource", `${PUBLIC_URL}/mcp`);

    const authGet = await cloud.fetch(authUrl.pathname + authUrl.search);
    const browserCookie = extractCookie(authGet, "__Host-bbx-oauth");
    const html = await authGet.text();
    const reqId = extractHidden(html, "req");
    const csrf = extractHidden(html, "csrf");

    expect(html).not.toContain('name="phone"');
    const smsBefore = carrier.verificationCodes.length;
    const phoneSubmit = await formPost(
      "/oauth/authorize/phone",
      { req: reqId, csrf, phone: "(415) 555-0172" },
      [`__Host-bbx-oauth=${browserCookie}`],
    );
    expect(phoneSubmit.status).toBe(503);
    expect(((await phoneSubmit.json()) as { readonly error: string }).error).toBe("NOT_OPEN");
    expect(carrier.verificationCodes.length).toBe(smsBefore);

    await cloud.env.DB.prepare("UPDATE desk SET phone_sign_in_open = 1 WHERE id = 1").run();
    const openPhone = await formPost(
      "/oauth/authorize/phone",
      { req: reqId, csrf, phone: "(415) 555-0172" },
      [`__Host-bbx-oauth=${browserCookie}`],
    );
    expect(openPhone.status).toBe(200);
    expect(carrier.verificationCodes.length).toBe(smsBefore + 1);
    const otp = carrier.verificationCodes.at(-1)?.code ?? "";
    expect(otp).toMatch(/^\d{6}$/);

    const noYesYet = await formPost(
      "/oauth/authorize/code",
      { req: reqId, csrf, code: otp },
      [`__Host-bbx-oauth=${browserCookie}`],
    );
    expect(extractCookie(noYesYet, "__Host-bluebox")).toBe("");
    expect(await noYesYet.text()).toContain("I am 18 or older and I agree to the terms and the privacy page.");
    const codeRes = await formPost(
      "/oauth/authorize/code",
      { req: reqId, csrf, code: otp, agreed: String(CLOUD_WORDS_VERSION) },
      [`__Host-bbx-oauth=${browserCookie}`],
    );
    await cloud.env.DB.prepare("UPDATE desk SET phone_sign_in_open = 0 WHERE id = 1").run();
    expect(codeRes.status).toBe(200);
    const sessionCookie = extractCookie(codeRes, "__Host-bluebox");
    expect(sessionCookie).not.toBe("");

    const approveRes = await formPost(
      "/oauth/authorize/consent",
      { req: reqId, csrf },
      [`__Host-bbx-oauth=${browserCookie}`, `__Host-bluebox=${sessionCookie}`],
    );
    const code = wayBackOf(approveRes).searchParams.get("code") ?? "";

    const tokenRes = await cloud.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcr.client_id,
        code,
        redirect_uri: CLAUDE_REDIRECT,
        code_verifier: verifier,
        resource: `${PUBLIC_URL}/mcp`,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const { access_token: accessToken } = (await tokenRes.json()) as { readonly access_token: string };

    const nums = await mcpPost(
      "/mcp",
      { jsonrpc: "2.0", id: 21, method: "tools/call", params: { name: "bluebox_numbers_list", arguments: {} } },
      accessToken,
    );
    expect(nums.status).toBe(200);
    const listedNumbers = (nums.body.result as { readonly structuredContent: { readonly numbers: readonly { readonly e164: string; readonly kind: string }[] } }).structuredContent.numbers;
    expect(listedNumbers.some((n) => n.e164 === "+14155550172" && n.kind === "verified_caller_id")).toBe(true);

    const consentsPageRes = await cloud.fetch("/oauth/consents", { headers: { cookie: `__Host-bluebox=${sessionCookie}` } });
    const consentsCsrfCookie = extractCookie(consentsPageRes, "__Host-bbx-consents");
    const consentsHtml = await consentsPageRes.text();
    const grantId = extractHidden(consentsHtml, "grant_id");
    const consentsCsrf = extractHidden(consentsHtml, "csrf");
    expect(grantId).toMatch(/^grt_/);

    const revokeUiRes = await formPost(
      "/oauth/consents/revoke",
      { grant_id: grantId, csrf: consentsCsrf },
      [`__Host-bluebox=${sessionCookie}`, `__Host-bbx-consents=${consentsCsrfCookie}`],
    );
    expect(revokeUiRes.status).toBe(200);
    expect(await revokeUiRes.text()).toContain("Assistant disconnected");

    const afterRevoke = await mcpPost(
      "/mcp",
      { jsonrpc: "2.0", id: 22, method: "tools/call", params: { name: "bluebox_numbers_list", arguments: {} } },
      accessToken,
    );
    expect(afterRevoke.status).toBe(401);

    const cancelGet = await cloud.fetch(authUrl.pathname + authUrl.search);
    const cancelCookie = extractCookie(cancelGet, "__Host-bbx-oauth");
    const cancelHtml = await cancelGet.text();
    const cancelRes = await formPost(
      "/oauth/authorize/cancel",
      { req: extractHidden(cancelHtml, "req"), csrf: extractHidden(cancelHtml, "csrf") },
      [`__Host-bbx-oauth=${cancelCookie}`],
    );
    const cancelTarget = wayBackOf(cancelRes);
    expect(`${cancelTarget.origin}${cancelTarget.pathname}`).toBe(CLAUDE_REDIRECT);
    expect(cancelTarget.searchParams.get("error")).toBe("access_denied");
    expect(cancelTarget.searchParams.get("iss")).toBe(PUBLIC_URL);
  });
});
