// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { CLOUD_WORDS_VERSION } from "@bluebox/core";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { unstable_splitSqlQuery } from "wrangler";
import { findsADay, houseFindsADay, wishesADay } from "../gen/cloud__find.ts";
import { tidyAccess } from "../src/access/calls.vibe";
import { addKey } from "../src/access/account.vibe";
import { sendPhoneCode, tryPhoneCode } from "../src/access/phone-auth.vibe";
import { GLOBAL_SMS_OTP_PER_DAY, SMS_OTP_KEPT_FOR_ACCOUNTS } from "../src/calls/number.vibe";
import { fetchCimdDocument } from "../src/mcp/crypto.ts";
import { findForAccount } from "../src/mcp/find.vibe";
import { SESSION_COOKIE } from "../src/session.vibe";
import { Assistant, CLAUDE, wayBackOf } from "./assistant.ts";
import { OWNER_EMAIL, PUBLIC_URL, addAccount, codeOf, run, signIn, startCloud, type RunningCloud } from "./cloud.ts";
import { startFakeCarrier, type FakeCarrierServer } from "./fake-carrier.ts";
import { cartesiaVars, startCartesia, type FakeCartesia } from "./fake-cartesia.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { LUIGI, pretendPlaces } from "./fake-places.ts";
import { startRobots, type FakeRobots } from "./fake-robots.ts";
import { startSpeech, voiceVars, type FakeSpeech } from "./fake-speech.ts";
import { giveMoney, givePlan } from "./voice.ts";

const PLACES = path.resolve(import.meta.dirname, "../places/0001_places.sql");
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1_000);

let mail: FakeMail;
let speech: FakeSpeech;
let carrier: FakeCarrierServer;
let cloud: RunningCloud;

const db = (command: string, ...values: readonly (string | number)[]) => cloud.env.DB.prepare(command).bind(...values);
const count = async (table: string, where = "1") => (await db(`SELECT COUNT(*) AS count FROM ${table} WHERE ${where}`).first<{ readonly count: number }>())?.count;
const words = async (answer: { readonly json: () => Promise<unknown> }) => (await answer.json()) as Readonly<Record<string, unknown>>;

function askedFrom(ip: string) {
  const url = new URL("/oauth/authorize/phone", PUBLIC_URL);
  return { request: new Request(url, { headers: { "cf-connecting-ip": ip } }), url, env: cloud.env, params: {}, now: now(), later: () => undefined };
}

interface Description {
  readonly info: { readonly description: string };
  readonly paths: Readonly<Record<string, unknown>>;
  readonly components: { readonly schemas: Readonly<Record<string, unknown>>; readonly securitySchemes: { readonly bearerAuth: { readonly description: string } } };
}

async function readDescription(from: RunningCloud): Promise<Description> {
  return (await (await from.fetch("/v1/openapi.json")).json()) as Description;
}

async function loadPlaces(into: RunningCloud): Promise<void> {
  for (const statement of [...unstable_splitSqlQuery(fs.readFileSync(PLACES, "utf8")), ...pretendPlaces()]) await into.env.PLACES?.prepare(statement).run();
}

beforeAll(async () => {
  [mail, speech, carrier] = await Promise.all([startMail(), startSpeech(), startFakeCarrier()]);
  cloud = await startCloud({
    CLOUD_MAIL_API: mail.url,
    CLOUD_MAIL_FROM: "codes@example.com",
    CLOUD_FIND_KIND: "overture",
    ...voiceVars(speech),
    ...carrier.envVars(),
  });
  await db("UPDATE desk SET signups_open = 1, speaking_open = 1").run();
}, 60_000);

afterAll(async () => {
  await Promise.all([cloud.close(), mail.close(), speech.close(), carrier.close()]);
});

beforeEach(() => db("DELETE FROM tries").run());

describe("An AI app asks to connect", () => {
  const isFull = (kind: string) => db(`UPDATE tries SET count = 100000 WHERE what LIKE '${kind}:%'`).run();

  test("has limits for each address, for each network and for everybody, and a longest length for what it writes down", async () => {
    const app = new Assistant(cloud);
    expect((await app.register()).status).toBe(201);
    const before = await count("mcp_oauth_clients");
    for (const redirect of [`https://claude.ai/${"a".repeat(600)}`, "http://evil.example/cb", "someapp://cb"]) {
      expect((await app.register({ redirect_uris: [redirect] })).status).toBe(400);
    }
    for (const redirects of [[], Array.from({ length: 11 }, () => CLAUDE), Array.from({ length: 5 }, () => `https://claude.ai/${"a".repeat(480)}`)]) {
      expect((await app.register({ redirect_uris: redirects })).status).toBe(400);
    }
    for (const kind of ["app-visitor", "app-network"]) {
      await isFull(kind);
      expect((await words(await app.register())).error).toBe("TOO_OFTEN");
      await db("DELETE FROM tries WHERE what LIKE ?", `${kind}:%`).run();
    }
    await isFull("app-visitor");
    const fromElsewhere = new Assistant(cloud, { address: "203.0.113.51" });
    expect((await fromElsewhere.register()).status).toBe(201);
    await isFull("app-house");
    expect((await new Assistant(cloud, { address: "203.0.113.52" }).register()).status).toBe(429);
    expect(await count("mcp_oauth_clients")).toBe((before ?? 0) + 1);
    expect((await fromElsewhere.open({ state: "a".repeat(5_000) })).status).toBe(400);
    expect((await fromElsewhere.open({ client_id: `https://app.example/${"a".repeat(600)}` })).status).toBe(400);
  });

  test("with a document of its own is read at most once a day within the same limits, and the old one stays when the new one does not come", async () => {
    let asks = 0;
    let document: unknown = {};
    let size = 0;
    let wrote = 0;
    const server = http.createServer((_, response) => {
      asks += 1;
      response.writeHead(document === undefined ? 500 : 200, { "content-type": "application/json" });
      if (size > 0) {
        const write = (left: number): void => {
          if (left <= 0 || response.destroyed) {
            response.end();
            return;
          }
          wrote += 8_192;
          response.write("a".repeat(8_192), () => write(left - 8_192));
        };
        write(size);
        return;
      }
      response.end(JSON.stringify(document));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    const at = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
    const says = (name: string, file = "app.json", redirects = [CLAUDE]) => ({ client_id: `${at}/${file}`, client_name: name, redirect_uris: redirects });
    try {
      const app = new Assistant(cloud);
      app.clientId = `${at}/app.json`;
      document = says("First\u202e name");
      expect((await app.open()).html).toContain("connect <strong>First name</strong>");
      expect((await app.open()).status).toBe(200);
      expect(asks).toBe(1);

      await db("UPDATE mcp_oauth_clients SET created_at = ? WHERE id = ?", now() - DAY - 1, app.clientId).run();
      document = undefined;
      expect((await app.open()).html).toContain("First name");
      document = says("Second name", "app.json", ["https://new.example/cb"]);
      expect((await app.open()).status).toBe(400);
      expect((await app.open({ redirect_uri: "https://new.example/cb" })).html).toContain("Second name");
      expect(asks).toBe(3);

      await isFull("app-house");
      app.clientId = `${at}/other.json`;
      document = says("Other", "other.json");
      expect((await app.open()).status).toBe(429);
      for (const way of ["/oauth/token", "/oauth/revoke"] as const) expect((await app.ask(way, { token: "nothing" })).status).toBe(401);
      expect(asks).toBe(3);

      size = 50_000_000;
      expect(await fetchCimdDocument(`${at}/big.json`)).toBeNull();
      expect(wrote).toBeLessThan(size / 2);
      expect(asks).toBe(4);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  test("is forgotten in the daily tidying when nobody let it in for 30 days, and so is every access that ran out", async () => {
    const at = now();
    const app = (id: string, days: number) =>
      db("INSERT INTO mcp_oauth_clients (id, name, redirect_uris, auth_method, surface, kind, created_at) VALUES (?, 'App', '[]', 'none', 'full', 'dcr', ?)", id, at - days * DAY).run();
    const grant = (id: string, client: string, expiresAt: number) =>
      db("INSERT INTO mcp_oauth_grants (id, client_id, account_id, scopes, resource, created_at, expires_at) VALUES (?, ?, 'acc_tidy', '[]', '', 1, ?)", id, client, expiresAt).run();
    await addAccount(cloud.env, "acc_tidy", "tidy@example.com");
    await app("app_unused", 31);
    await app("app_new", 29);
    await app("app_used", 400);
    await app("app_over", 400);
    await grant("grt_used", "app_used", at + DAY);
    await grant("grt_over", "app_over", at - 1);
    for (const [hash, expiresAt] of [["old", at - 1], ["fresh", at + DAY]] as const) {
      await db("INSERT INTO mcp_oauth_tokens (hash, kind, grant_id, client_id, resource, scopes, created_at, expires_at) VALUES (?, 'refresh', 'grt_used', 'app_used', '', '[]', 1, ?)", hash, expiresAt).run();
      await db("INSERT INTO mcp_oauth_codes (hash, grant_id, client_id, redirect_uri, code_challenge, resource, scopes, created_at, expires_at) VALUES (?, 'grt_used', 'app_used', '', '', '', '[]', 1, ?)", hash, expiresAt).run();
    }
    await db("INSERT INTO mcp_oauth_audit (at, kind, client_id) VALUES (?, 'register', 'app_old_note'), (?, 'register', 'app_new_note')", at - 91 * DAY, at - 89 * DAY).run();
    await run(tidyAccess(cloud.env, at));
    const ids = async (table: string, key: string, where: string) =>
      (await db(`SELECT ${key} AS id FROM ${table} WHERE ${where} ORDER BY 1`).all<{ readonly id: string }>()).results.map(({ id }) => id);
    expect(await ids("mcp_oauth_clients", "id", "id LIKE 'app\\_%' ESCAPE '\\'")).toEqual(["app_new", "app_used"]);
    expect(await ids("mcp_oauth_grants", "id", "account_id = 'acc_tidy'")).toEqual(["grt_used"]);
    expect(await ids("mcp_oauth_tokens", "hash", "client_id = 'app_used'")).toEqual(["fresh"]);
    expect(await ids("mcp_oauth_codes", "hash", "client_id = 'app_used'")).toEqual(["fresh"]);
    expect(await ids("mcp_oauth_audit", "client_id", "client_id LIKE 'app\\_%note' ESCAPE '\\'")).toEqual(["app_new_note"]);
  });

  test("leads nobody away before they pressed something, and a program on this computer may come back on any port", async () => {
    const stranger = new Assistant(cloud, { returnsTo: "https://evil.example/login" });
    await stranger.register();
    for (const [name, value] of [["response_type", "token"], ["code_challenge_method", "plain"], ["code_challenge", ""], ["resource", "https://other.example/mcp"]] as const) {
      const page = await stranger.open({ [name]: value });
      expect(page.status).toBe(400);
      expect([page.headers.get("location"), page.headers.get("refresh")]).toEqual([null, null]);
      expect(page.html).not.toContain("evil.example");
    }
    const program = new Assistant(cloud, { returnsTo: "http://127.0.0.1:53117/callback" });
    await program.register({ redirect_uris: ["http://127.0.0.1/callback", "https://claude.ai/cb"] });
    expect((await program.open()).html).toContain("The access goes to <strong>a program on this computer</strong>.");
    expect(wayBackOf(await program.press("cancel")).href).toContain("http://127.0.0.1:53117/callback?error=access_denied");
    for (const other of ["http://127.0.0.1:53117/other", "http://localhost:53117/callback", "https://claude.ai:444/cb"]) {
      expect((await program.open({ redirect_uri: other })).status).toBe(400);
    }
  });
});

describe("The page on which a person lets an AI app in", () => {
  test("says where the access goes, whatever name the app gives itself, and leads back after Allow and after Cancel", async () => {
    const app = new Assistant(cloud, { returnsTo: "https://evil.example/cb?from=bluebox" });
    await app.register({ client_name: "Claude" });
    const goesTo = "The access goes to <strong>evil.example</strong>.";
    const first = await app.open();
    expect(first.html).toContain(goesTo);
    expect(first.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    expect((await app.press("email", { email: "ann@example.com" })).html).toContain(goesTo);
    const code = await mail.codeFor("ann@example.com");
    const consent = await app.press("code", { code, agreed: String(CLOUD_WORDS_VERSION) });
    expect(consent.html).toContain("Allow Claude?");
    expect(consent.html).toContain(goesTo);
    const back = await app.press("consent");
    const { origin, pathname, searchParams } = wayBackOf(back);
    expect([origin, pathname, searchParams.get("from"), searchParams.get("state"), searchParams.get("iss")]).toEqual(["https://evil.example", "/cb", "bluebox", "a-state", PUBLIC_URL]);
    expect(searchParams.get("code")).toMatch(/^bbx_code_/);
    expect(back.html).toContain("You go on to <strong>evil.example</strong> now.");
    expect(back.html).toContain('<a href="https://evil.example/cb?from=bluebox&amp;code=');
    await app.open();
    expect(wayBackOf(await app.press("cancel")).searchParams.get("error")).toBe("access_denied");
  });

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / An account opens only after one yes to being 18 and to the terms"
  test("opens no account without the yes, asks again when the words changed, and asks nobody twice", async () => {
    const tick = "I am 18 or older and I agree to the terms and the privacy page.";
    const app = new Assistant(cloud);
    const agreed = (email: string) => db("SELECT agreed_version AS version, agreed_at AS at FROM accounts WHERE email = ?", email).first<{ readonly version: number; readonly at: number }>();
    const codeFor = async (email: string) => {
      await app.open();
      await app.press("email", { email });
      return mail.codeFor(email);
    };
    await app.register();
    const code = await codeFor("bea@example.com");
    expect((await app.press("code", { code: "WRNG-CDEF" })).html).not.toContain(tick);
    for (const more of [{}, { agreed: "1" }, { agreed: "yes" }] as readonly Readonly<Record<string, string>>[]) {
      const page = await app.press("code", { code, ...more });
      expect(page.html).toContain(tick);
      expect(page.html).toContain(`name="agreed" value="${String(CLOUD_WORDS_VERSION)}" required`);
      expect(page.html).toContain(`value="${code}"`);
      expect(await agreed("bea@example.com")).toBeNull();
    }
    expect((await app.press("code", { code, agreed: String(CLOUD_WORDS_VERSION) })).html).toContain("Allow Claude?");
    expect((await agreed("bea@example.com"))?.version).toBe(CLOUD_WORDS_VERSION);

    app.cookies.clear();
    expect((await app.press("code", { code: await codeFor("bea@example.com") })).html).toContain("Allow Claude?");

    await db("UPDATE accounts SET agreed_version = 1, agreed_at = 5 WHERE email = 'bea@example.com'").run();
    app.cookies.clear();
    const again = await codeFor("bea@example.com");
    expect((await app.press("code", { code: again })).html).toContain(tick);
    expect(await agreed("bea@example.com")).toEqual({ version: 1, at: 5 });
    await app.press("code", { code: again, agreed: String(CLOUD_WORDS_VERSION) });
    expect((await agreed("bea@example.com"))?.version).toBe(CLOUD_WORDS_VERSION);
  });

  test("wants a new sign-in when the last one is older than an hour", async () => {
    await addAccount(cloud.env, "acc_old", "old@example.com");
    const { cookie = "" } = await signIn(cloud.env, "acc_old", "an-old-sign-in");
    const app = new Assistant(cloud);
    await app.register();
    const [name = "", value = ""] = cookie.split("=");
    app.cookies.set(name, value);
    expect((await app.open()).html).toContain("Sign in to Bluebox");
    expect((await app.press("consent")).status).toBe(400);
    await db("UPDATE sessions SET created_at = ? WHERE account_id = 'acc_old'", now() - 60).run();
    expect((await app.open()).html).toContain("Allow Claude?");
  });

  test("shows no phone field and sends no text while signing in by phone is closed, also with the keys of a phone company", async () => {
    const app = new Assistant(cloud);
    await app.register();
    expect((await app.open()).html).not.toContain('name="phone"');
    const sent = carrier.verificationCodes.length;
    expect((await app.press("phone", { phone: "+14155550171" })).status).toBe(503);
    await db("UPDATE mcp_oauth_auth_requests SET step = 'code', channel = 'phone', challenge_id = 'pauth_1'").run();
    expect((await app.press("code", { code: "123456" })).html).toContain("Signing in by phone is switched off right now.");
    expect(carrier.verificationCodes.length).toBe(sent);
    expect((await app.tool("bluebox_info")).more.capabilities).toMatchObject({ phone_sms_auth: false });
  });

  test("keeps the phone way safe once it is open: the stop switch, closed sign-ups, the yes, a limit for each network and texts kept for people with an account", async () => {
    const send = (ip: string, phone: string) => codeOf(sendPhoneCode(askedFrom(ip), { phone }));
    expect(await send("198.51.100.1", "+14155550173")).toBe("NOT_OPEN");
    await db("UPDATE desk SET phone_sign_in_open = 1, stopped = 1").run();
    expect(await send("198.51.100.1", "+14155550173")).toBe("STOPPED");
    await db("UPDATE desk SET stopped = 0, signups_open = 0").run();
    const { challengeId } = await run(sendPhoneCode(askedFrom("198.51.100.1"), { phone: "+14155550173" }));
    const code = carrier.verificationCodes.at(-1)?.code ?? "";
    const asked = askedFrom("198.51.100.1");
    const enter = (agreed?: number) => codeOf(tryPhoneCode(asked, { challengeId, code, ...(agreed === undefined ? {} : { agreed }) }));
    expect(await enter(CLOUD_WORDS_VERSION)).toBe("NOT_OPEN");
    await db("UPDATE desk SET signups_open = 1").run();
    for (const agreed of [undefined, 1]) expect(await enter(agreed)).toBe("MUST_AGREE");
    expect(await count("accounts", "phone_hash IS NOT NULL")).toBe(0);
    expect(await enter(CLOUD_WORDS_VERSION)).toBe("done");

    await db("UPDATE tries SET count = 100000 WHERE what LIKE 'phone-network:%'").run();
    expect(await send("198.51.100.1", "+14155550174")).toBe("TOO_OFTEN");
    expect(await send("198.51.100.2", "+14155550174")).toBe("done");

    await db("UPDATE cloud_call_rate_limits SET count = ? WHERE scope = 'global-sms-otp-day'", GLOBAL_SMS_OTP_PER_DAY - SMS_OTP_KEPT_FOR_ACCOUNTS).run();
    expect(await send("198.51.100.3", "+14155550175")).toBe("TOO_OFTEN");
    expect(await send("198.51.100.3", "+14155550173")).toBe("done");
    await db("UPDATE cloud_call_rate_limits SET count = ? WHERE scope = 'global-sms-otp-day'", GLOBAL_SMS_OTP_PER_DAY).run();
    expect(await send("198.51.100.4", "+14155550173")).toBe("TOO_OFTEN");
    await db("UPDATE desk SET phone_sign_in_open = 0").run();
  });

  test("shows the robot check where one is set up, and signs in only with its answer", async () => {
    const robots: FakeRobots = await startRobots("pass");
    const keys = { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA", CLOUD_ROBOT_API: robots.url };
    const guarded = await startCloud({ CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com", ...keys });
    try {
      const app = new Assistant(guarded);
      await app.register();
      const page = await app.open();
      expect(page.html).toContain(`data-sitekey="${keys.TURNSTILE_SITE_KEY}"`);
      expect(page.headers.get("content-security-policy")).toContain("script-src https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com;");
      expect((await app.press("email", { email: OWNER_EMAIL })).html).toContain("Finish the robot check, then try again.");
      expect((await app.press("email", { email: OWNER_EMAIL, "cf-turnstile-response": "a-person" })).html).toContain("Enter your code");
      expect(robots.calls.map(({ response }) => response)).toEqual(["a-person"]);
    } finally {
      await guarded.close();
      await robots.close();
    }
  }, 60_000);
});

describe("What an AI app may do while calls are closed", () => {
  let app: Assistant;
  let accountId: string;

  beforeAll(async () => {
    app = new Assistant(cloud);
    const consent = await app.connect(mail, "cleo@example.com", { scope: "bluebox:read bluebox:speak bluebox:call" });
    expect(consent.html).toContain("Generate speech using your ready or cloned voice");
    expect(consent.html).not.toContain("hang up");
    accountId = (await db("SELECT id FROM accounts WHERE email = 'cleo@example.com'").first<{ readonly id: string }>())?.id ?? "";
  });

  test("names no right, no tool and no word that offers a call, and sends nobody to sign in for one", async () => {
    for (const document of ["/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/mcp"]) {
      expect((await words(await cloud.fetch(document))).scopes_supported).toEqual(["bluebox:read", "bluebox:speak"]);
    }
    const scopes = await db("SELECT scopes FROM mcp_oauth_grants WHERE account_id = ?", accountId).first<{ readonly scopes: string }>();
    expect(JSON.parse(scopes?.scopes ?? "")).toEqual(["bluebox:read", "bluebox:speak"]);
    const { tools } = (await app.rpc("tools/list")).result as { readonly tools: readonly { readonly name: string }[] };
    expect(tools.map(({ name }) => name)).toEqual(["bluebox_info", "bluebox_balance", "bluebox_voices", "bluebox_speak"]);
    const greeting = String((await app.rpc("initialize")).result.instructions);
    const info = await app.tool("bluebox_info");
    for (const text of [greeting, info.text]) {
      expect(text).toContain("Calls without a Mac are switched off right now.");
      expect(text).not.toMatch(/real phone calls|finds|\$\s?\d|free|soon|yet|Canada/i);
    }
    expect(JSON.stringify(tools)).not.toMatch(/phone call|Canada|\$\s?\d|first call|top.?up/i);
    for (const token of ["", app.token]) {
      for (const name of ["bluebox_call_start", "bluebox_call_end", "bluebox_call_dtmf"]) {
        const said = await app.tool(name, name === "bluebox_call_start" ? { to: "+14155550188", task: "Ask for a table." } : { call_id: "call_1", ...(name === "bluebox_call_dtmf" ? { digits: "1" } : {}) }, token);
        expect([said.status, said.isError, said.more.error, said.text]).toEqual([200, true, "NOT_OPEN", "Calls without a Mac are switched off right now. Nothing was called and nothing was charged."]);
      }
    }
    expect(Object.keys((await app.tool("bluebox_balance")).more)).toEqual(["left_micros", "left_usd", "plan", "paid_until"]);
  });

  test("says in plain words what is missing, and sells nothing", async () => {
    const said = await app.tool("bluebox_speak", { text: "Hello" });
    expect(said.more.error).toBe("NO_PLAN");
    expect(said.text).toBe("This needs a Bluebox account with an open plan. The website is https://blueboxphone.com.");
  });

  // spec/cloud/find.md, "Story: Find a business's number / Finding needs an open plan with calls or the free call, costs nothing extra and has a limit for each day"
  test("finds a number only for a signed-in person with a plan, within the same limits as everywhere else", async () => {
    const luigi = { words: "Luigi's", place: "Harborview, OH" };
    const health = async () => ((await words(await cloud.fetch("/v1/health"))).capabilities as Readonly<Record<string, boolean>>).find;
    expect((await app.tool("find_business_number", luigi, "")).more.error).toBe("NOT_OPEN");
    expect(await health()).toBe(false);
    await loadPlaces(cloud);
    expect(await health()).toBe(true);
    expect(JSON.stringify((await app.rpc("tools/list")).result)).toContain("find_business_number");
    expect((await app.tool("bluebox_info")).text).toContain("It finds the phone numbers of US businesses.");

    const stranger = await app.rpc("tools/call", { name: "find_business_number", arguments: luigi }, "");
    expect(stranger.status).toBe(401);
    expect(stranger.headers.get("www-authenticate")).toContain('scope="bluebox:read"');
    for (const [wish, help] of [["call 911 police", "911"], ["I want to end my life", "988"]] as const) {
      expect((await app.tool("find_business_number", { words: wish }, "")).text).toContain(help);
    }
    const find = (args: Readonly<Record<string, unknown>> = luigi) => app.tool("find_business_number", args);
    expect((await find()).more.error).toBe("NO_PLAN");
    await givePlan(cloud, accountId);
    expect(JSON.stringify((await find()).more)).toContain(LUIGI);
    const counts = async () => (await db("SELECT what, count FROM tries WHERE what LIKE 'find-%' OR what LIKE 'wish-%' ORDER BY what").all<{ readonly count: number }>()).results.map((row) => row.count);
    expect(await counts()).toEqual([1, 1, 1]);
    await find({ words: "Luigi's" });
    expect(await counts()).toEqual([1, 1, 2]);
    expect((await find({ words: " " })).more.error).toBe("BAD_REQUEST");
    for (const [kind, most, error] of [["find-day", findsADay, "TOO_OFTEN"], ["find-house", houseFindsADay, "HOUSE_LIMIT"], ["wish-day", wishesADay, "TOO_OFTEN"]] as const) {
      await db("UPDATE tries SET count = ? WHERE what LIKE ?", most, `${kind}:%`).run();
      expect((await find()).more.error).toBe(error);
      await db("UPDATE tries SET count = 1 WHERE what LIKE ?", `${kind}:%`).run();
    }
    for (const [change, back, error] of [["stopped = 1", "stopped = 0", "STOPPED"], ["speaking_open = 0", "speaking_open = 1", "NOT_OPEN"]] as const) {
      await db(`UPDATE desk SET ${change}`).run();
      expect((await find()).more.error).toBe(error);
      await db(`UPDATE desk SET ${back}`).run();
    }
    await db("INSERT INTO projects (id, account_id, name, created_at) VALUES ('prj_cleo', ?, 'Mine', 1)", accountId).run();
    const key = await run(addKey(cloud.env.DB, "prj_cleo", "Robot", now()));
    expect((await app.tool("find_business_number", luigi, key)).isError).toBe(false);
    expect(await codeOf(findForAccount(askedFrom("198.51.100.3"), "acc_nobody", { ...luigi, area: "" }))).toBe("NO_PLAN");
  });

  test("renews twice at the same moment without losing the access, and a token that is used again later ends it", async () => {
    const first = app.refreshToken;
    const [one, two] = await Promise.all([app.renew(first), app.renew(first)]);
    expect([one.status, two.status]).toEqual([200, 200]);
    for (const answer of [one, two]) expect((await app.tool("bluebox_balance", {}, String((await words(answer)).access_token))).status).toBe(200);
    const other = new Assistant(cloud);
    await other.register();
    expect((await words(await other.renew(first))).error).toBe("invalid_grant");
    await app.keep(await app.renew(first));
    expect((await app.tool("bluebox_balance")).status).toBe(200);

    await db("UPDATE mcp_oauth_tokens SET rotated_at = rotated_at - 31 WHERE rotated_at IS NOT NULL").run();
    const notes = async () => count("mcp_oauth_audit", "kind = 'refresh_reuse_revoked'");
    const before = (await notes()) ?? 0;
    for (const _ of [1, 2, 3]) expect((await words(await app.renew(first))).error).toBe("invalid_grant");
    expect((await app.tool("bluebox_balance")).status).toBe(401);
    expect(await notes()).toBe(before + 1);
  });
});

describe("Signing out on every device", () => {
  test("ends every AI app of this account, and of nobody else", async () => {
    const [mine, theirs] = [new Assistant(cloud), new Assistant(cloud, { address: "203.0.113.60" })];
    await mine.connect(mail, "emma@example.com");
    await theirs.connect(mail, "finn@example.com");
    const cookie = `${SESSION_COOKIE}=${mine.cookies.get(SESSION_COOKIE) ?? ""}`;
    const out = await cloud.fetch("/api/cloud/sessions/all", { method: "DELETE", headers: { cookie, "x-bluebox": "1", origin: PUBLIC_URL } });
    expect(out.status).toBe(200);
    expect((await mine.tool("bluebox_balance")).status).toBe(401);
    expect((await words(await mine.renew())).error).toBe("invalid_grant");
    expect((await theirs.tool("bluebox_balance")).status).toBe(200);
  });
});

describe("The description of the API", () => {
  test("names no call and no number while calls are closed", async () => {
    const { info, paths, components } = await readDescription(cloud);
    expect(Object.keys(paths)).toEqual(["/v1/health", "/v1/left", "/v1/voices", "/v1/audio/speech", "/tts/bytes", "/v1/audio/transcriptions", "/v1/chat/completions", "/v1/find"]);
    expect(Object.keys(components.schemas)).toEqual(["Error"]);
    expect(info.description).toMatch(/^Turn text into speech/);
    expect(components.securitySchemes.bearerAuth.description).toContain("`bbx_key_...`");
  });
});

describe("What an AI app may do once calls are open", () => {
  const SOLD_OR_WRONG = /i am an ai|never opens|canada|first call|free|\$\s?\d|top.?up|subscri|soon|not open|switched off/i;
  let voices: FakeCartesia;
  let open: RunningCloud;
  let app: Assistant;
  let accountId: string;

  beforeAll(async () => {
    voices = await startCartesia();
    open = await startCloud({
      CLOUD_MAIL_API: mail.url,
      CLOUD_MAIL_FROM: "codes@example.com",
      CLOUD_NEVER_KEY: "test-never-key-".repeat(3),
      CLOUD_FIND_KIND: "overture",
      ...cartesiaVars(voices),
      ...carrier.envVars(),
    });
    await open.env.DB.prepare("UPDATE desk SET signups_open = 1, speaking_open = 1, calls_open = 1, day_limit = 500000000").run();
    await loadPlaces(open);
    app = new Assistant(open);
    const consent = await app.connect(mail, "dora@example.com");
    expect(consent.html).toContain("Place, control, and hang up Bluebox Cloud phone calls on your behalf");
    accountId = (await open.env.DB.prepare("SELECT id FROM accounts WHERE email = 'dora@example.com'").first<{ readonly id: string }>())?.id ?? "";
  }, 60_000);

  afterAll(() => Promise.all([open.close(), voices.close()]));

  test("offers every tool with a title, true hints and true words, and sells nothing", async () => {
    const { tools } = (await app.rpc("tools/list")).result as {
      readonly tools: readonly { readonly name: string; readonly title: string; readonly description: string; readonly annotations: Readonly<Record<string, unknown>> }[];
    };
    const [reads, changes, reachesPeople] = [
      { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    ];
    const hints = {
      bluebox_info: reads,
      find_business_number: { ...reads, openWorldHint: true },
      bluebox_balance: reads,
      bluebox_voices: reads,
      bluebox_speak: changes,
      bluebox_call_start: reachesPeople,
      bluebox_call_status: reads,
      bluebox_call_dtmf: reachesPeople,
      bluebox_call_end: { ...reachesPeople, idempotentHint: true },
      bluebox_numbers_list: reads,
      bluebox_recent_calls: reads,
    };
    expect(Object.fromEntries(tools.map(({ name, annotations: { title: _title, ...annotations } }) => [name, annotations]))).toEqual(hints);
    for (const { title, annotations } of tools) expect([title.length > 0, annotations.title]).toEqual([true, title]);
    const greeting = String((await app.rpc("initialize")).result.instructions);
    const info = await app.tool("bluebox_info");
    for (const text of [JSON.stringify(tools), greeting, JSON.stringify(info)]) expect(text).not.toMatch(SOLD_OR_WRONG);
    for (const text of [greeting, info.text]) expect(text).toContain("It calls ordinary US phone numbers for the person, paid from the balance of their plan.");
    expect(info.more).toMatchObject({ capabilities: { voice: true, find: true, cloud_calls: true }, rules: expect.arrayContaining(["It says for whom it calls, and it says that it is an AI when asked."]) as unknown });
  });

  test("calls a US number for a person with a plan and a number of their own, and every tool answers in plain words", async () => {
    const start = (more: Readonly<Record<string, unknown>> = {}) => app.tool("bluebox_call_start", { to: "+14155550188", task: "Ask for a table for two.", caller_name: "Dora", ...more });
    const refused = async (more: Readonly<Record<string, unknown>> = {}) => {
      const { isError, more: answer, text } = await start(more);
      expect(isError).toBe(true);
      expect(text).not.toMatch(SOLD_OR_WRONG);
      return [answer.error, text];
    };
    expect(await refused({ task: "a".repeat(501) })).toEqual(["BAD_REQUEST", "The task can be at most 500 letters long."]);
    expect(await refused({ task: "a".repeat(500) })).toEqual(["NO_PLAN", "This needs a Bluebox account with an open plan. The website is https://blueboxphone.com."]);
    await givePlan(open, accountId);
    await giveMoney(open, accountId);
    expect(await refused({ to: "+14165550188" })).toEqual(["BAD_REQUEST", "Bluebox can only call ordinary US phone numbers."]);
    expect((await refused())[0]).toBe("CALLER_ID_REQUIRED");
    await open.env.DB.prepare(
      `INSERT INTO cloud_phone_numbers (id, account_id, e164, kind, carrier, carrier_number_id, monthly_cents, status, inbound_enabled, outbound_enabled, is_default, verified_at, created_at)
       VALUES ('num_dora', ?, '+14155550166', 'verified_caller_id', 'telnyx', NULL, 0, 'active', 0, 1, 0, 1, 1)`,
    )
      .bind(accountId)
      .run();
    expect((await app.tool("bluebox_numbers_list")).more).toEqual({ numbers: [{ id: "num_dora", e164: "+14155550166", kind: "verified_caller_id", can_call: true, can_answer: false, is_default: false }] });
    expect(JSON.stringify((await app.tool("find_business_number", { words: "Luigi's", place: "Harborview, OH" })).more)).toContain(LUIGI);
    const voice = ((await app.tool("bluebox_voices")).more.voices as readonly { readonly id: string }[])[0]?.id;
    expect((await app.tool("bluebox_speak", { text: "Hello", voice })).more).toMatchObject({ ok: true, mime_type: "audio/wav" });

    const started = await start({ voice });
    const call = { call_id: started.more.call_id };
    expect(started.more).toEqual({ ...call, status: "ringing", from: "+14155550166", to: "+14155550188" });
    expect((await refused())[0]).toBe("BUSY");
    expect((await app.tool("bluebox_call_dtmf", { ...call, digits: "2#" })).isError).toBe(false);
    expect((await app.tool("bluebox_call_status", call)).more).toMatchObject({ ...call, status: "ringing", to: "+14155550188" });
    expect((await app.tool("bluebox_balance")).text).toMatch(/^Balance: \$\d+\.\d\d\. Plan: Bluebox\. That is about \d+ call minutes\. Active calls: 1 outbound, 0 inbound\.$/);
    expect((await app.tool("bluebox_call_end", call)).text).toBe(`Hung up call ${String(call.call_id)}.`);
    expect((await app.tool("bluebox_recent_calls")).more.calls).toMatchObject([{ ...call, direction: "outbound" }]);
  });

  test("finds every call and number of the API described as it really answers", async () => {
    await open.env.DB.prepare("INSERT OR IGNORE INTO projects (id, account_id, name, created_at) VALUES ('prj_dora', ?, 'Mine', 1)").bind(accountId).run();
    const key = await run(addKey(open.env.DB, "prj_dora", "Robot", now()));
    const headers = { authorization: `Bearer ${key}` };
    const { info, paths, components } = await readDescription(open);
    expect(info.description).toMatch(/^Call US phone numbers, turn text into speech/);
    expect(JSON.stringify({ info, paths })).not.toMatch(/i am an ai|canada|soon|CLOUD_|dark/i);
    expect(Object.keys(paths).filter((path) => /calls|numbers/.test(path))).toEqual(["/v1/calls", "/v1/calls/{id}", "/v1/calls/{id}/dtmf", "/v1/calls/{id}/end", "/v1/numbers", "/v1/numbers/dedicated", "/v1/numbers/{id}"]);
    const described = (name: "CloudCall" | "PhoneNumber", answer: unknown) => {
      const { required, properties } = components.schemas[name] as { readonly required: readonly string[]; readonly properties: Readonly<Record<string, unknown>> };
      const names = Object.keys(answer as object);
      expect(names.filter((each) => !(each in properties)), name).toEqual([]);
      expect(required.filter((each) => !names.includes(each)), name).toEqual([]);
    };
    const get = async (address: string) => (await open.fetch(address, { headers })).json() as Promise<Readonly<Record<string, readonly unknown[]>>>;
    const { calls: [call] = [] } = await get("/v1/calls");
    described("CloudCall", call);
    described("CloudCall", await get(`/v1/calls/${(call as { readonly id: string }).id}`));
    described("PhoneNumber", (await get("/v1/numbers")).numbers?.[0]);
    const tooLong = await open.fetch("/v1/calls", { method: "POST", headers, body: JSON.stringify({ to: "+14155550188", task: "a".repeat(501) }) });
    expect([tooLong.status, (await words(tooLong)).message]).toEqual([400, "The task can be at most 500 letters long."]);
  });
});
