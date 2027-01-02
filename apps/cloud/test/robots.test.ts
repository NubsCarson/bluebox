// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { CLOUD_WORDS_VERSION } from "@bluebox/core";
import { afterEach, describe, expect, test } from "vitest";
import { phoneHashOf } from "../src/access/phone-auth.vibe";
import { robotCheckOnPage, robotCheckReady } from "../src/access/robots.vibe";
import type { Env } from "../src/env.vibe";
import { OWNER_EMAIL, addAccount, run, startCloud, type RunningCloud } from "./cloud.ts";
import { startFakeCarrier, type FakeCarrierServer } from "./fake-carrier.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { startRobots, type FakeRobots } from "./fake-robots.ts";
import { Visitor } from "./people.ts";

const TEST_SITE_KEY = "1x00000000000000000000AA";
const TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";
const REAL_LIKE_SITE_KEY = "0x4AAAAAAA_demo_site_key";
const REAL_LIKE_SECRET_KEY = "0x4AAAAAAA_demo_secret_key";

let cloud: RunningCloud | undefined;
let mail: FakeMail | undefined;
let robots: FakeRobots | undefined;
let carrier: FakeCarrierServer | undefined;

afterEach(async () => {
  await cloud?.close();
  await mail?.close();
  await robots?.close();
  await carrier?.close();
  cloud = undefined;
  mail = undefined;
  robots = undefined;
  carrier = undefined;
});

function phoneHeaders(origin: string, ip: string): Readonly<Record<string, string>> {
  return {
    "content-type": "application/json",
    "x-bluebox": "1",
    origin,
    "cf-connecting-ip": ip,
  };
}

describe("Cloudflare Turnstile robot check", () => {
  test("stays cleanly disabled (fail-open) when Turnstile secret is unset, even if site key is present", async () => {
    mail = await startMail();
    cloud = await startCloud({
      CLOUD_MAIL_API: mail.url,
      CLOUD_MAIL_FROM: "codes@example.com",
      TURNSTILE_SITE_KEY: REAL_LIKE_SITE_KEY,
    });
    const visitor = new Visitor(cloud, "198.51.100.1");

    const offer = await visitor.ask("GET /api/cloud/offer");
    expect(offer.status).toBe(200);
    expect(offer.body.robotCheck).toBeNull();

    const code = await visitor.ask("POST /api/cloud/codes", { email: OWNER_EMAIL });
    expect(code.status).toBe(200);
    const line = await visitor.ask("POST /api/cloud/line", { email: "waiting@example.com" });
    expect(line.status).toBe(200);
  });

  test("rejects published Cloudflare Turnstile test keys off localhost", () => {
    const prodEnv = {
      CLOUD_PUBLIC_URL: "https://blueboxphone.com",
      TURNSTILE_SITE_KEY: TEST_SITE_KEY,
      TURNSTILE_SECRET_KEY: TEST_SECRET_KEY,
    } as unknown as Env;
    expect(robotCheckReady(prodEnv)).toBe(false);
    expect(robotCheckOnPage(prodEnv)).toBeNull();

    const localEnv = {
      CLOUD_PUBLIC_URL: "http://localhost:8787",
      TURNSTILE_SITE_KEY: TEST_SITE_KEY,
      TURNSTILE_SECRET_KEY: TEST_SECRET_KEY,
    } as unknown as Env;
    expect(robotCheckReady(localEnv)).toBe(true);
    expect(robotCheckOnPage(localEnv)).toBe(TEST_SITE_KEY);
  });

  test("enforces Turnstile on sign-in and waitlist, failing open ONLY for existing accounts when Turnstile is unreachable", async () => {
    mail = await startMail();
    robots = await startRobots("pass");
    cloud = await startCloud({
      CLOUD_MAIL_API: mail.url,
      CLOUD_MAIL_FROM: "codes@example.com",
      CLOUD_ROBOT_API: robots.url,
      TURNSTILE_SITE_KEY: REAL_LIKE_SITE_KEY,
      TURNSTILE_SECRET_KEY: REAL_LIKE_SECRET_KEY,
    });
    await cloud.env.DB.prepare("UPDATE desk SET signups_open = 1").run();
    await addAccount(cloud.env, "acc_existing", "existing@example.com");

    const visitor = new Visitor(cloud, "198.51.100.5");
    const offer = await visitor.ask("GET /api/cloud/offer");
    expect(offer.status).toBe(200);
    expect(offer.body.robotCheck).toBe(REAL_LIKE_SITE_KEY);

    const missingOnCode = await visitor.ask("POST /api/cloud/codes", { email: "newperson@example.com" });
    expect(missingOnCode.status).toBe(403);
    expect(missingOnCode.error).toBe("ROBOT_CHECK");

    const missingOnExisting = await visitor.ask("POST /api/cloud/codes", { email: "existing@example.com" });
    expect(missingOnExisting.status).toBe(403);
    expect(missingOnExisting.error).toBe("ROBOT_CHECK");

    const missingOnLine = await visitor.ask("POST /api/cloud/line", { email: "line@example.com" });
    expect(missingOnLine.status).toBe(403);
    expect(missingOnLine.error).toBe("ROBOT_CHECK");

    const validCode = await visitor.ask("POST /api/cloud/codes", {
      email: "newperson@example.com",
      robotCheck: "good-token-1",
    });
    expect(validCode.status).toBe(200);
    expect(robots.calls.at(-1)).toMatchObject({
      secret: REAL_LIKE_SECRET_KEY,
      response: "good-token-1",
      remoteip: "198.51.100.5",
    });
    const session = await visitor.ask("POST /api/cloud/sessions", {
      codeId: validCode.body.codeId,
      code: await mail.codeFor("newperson@example.com", 0),
      agreed: CLOUD_WORDS_VERSION,
    });
    expect(session.status).toBe(200);

    const validLine = await visitor.ask("POST /api/cloud/line", {
      email: "line@example.com",
      robotCheck: "good-token-2",
    });
    expect(validLine.status).toBe(200);

    robots.mode = "reject";
    const rejectedNew = await visitor.ask("POST /api/cloud/codes", {
      email: "brandnew@example.com",
      robotCheck: "bad-token",
    });
    expect(rejectedNew.status).toBe(403);
    expect(rejectedNew.error).toBe("ROBOT_CHECK");

    const rejectedExisting = await visitor.ask("POST /api/cloud/codes", {
      email: "existing@example.com",
      robotCheck: "bad-token",
    });
    expect(rejectedExisting.status).toBe(403);
    expect(rejectedExisting.error).toBe("ROBOT_CHECK");

    const rejectedLine = await visitor.ask("POST /api/cloud/line", {
      email: "line2@example.com",
      robotCheck: "bad-token",
    });
    expect(rejectedLine.status).toBe(403);
    expect(rejectedLine.error).toBe("ROBOT_CHECK");

    robots.mode = "error-500";
    const outageNew = await visitor.ask("POST /api/cloud/codes", {
      email: "brandnew2@example.com",
      robotCheck: "token-during-outage",
    });
    expect(outageNew.status).toBe(403);
    expect(outageNew.error).toBe("ROBOT_CHECK");

    const outageLine = await visitor.ask("POST /api/cloud/line", {
      email: "line3@example.com",
      robotCheck: "token-during-outage",
    });
    expect(outageLine.status).toBe(403);
    expect(outageLine.error).toBe("ROBOT_CHECK");

    const outageExisting = await visitor.ask("POST /api/cloud/codes", {
      email: "existing@example.com",
      robotCheck: "token-during-outage",
    });
    expect(outageExisting.status).toBe(200);
    expect(await mail.codeFor("existing@example.com", 0)).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });

  test("supports CLOUD_TURNSTILE_SECRET alias with fail-closed verification even when site key is unset", async () => {
    mail = await startMail();
    robots = await startRobots("pass");
    cloud = await startCloud({
      CLOUD_MAIL_API: mail.url,
      CLOUD_MAIL_FROM: "codes@example.com",
      CLOUD_ROBOT_API: robots.url,
      CLOUD_TURNSTILE_SECRET: REAL_LIKE_SECRET_KEY,
    });
    await cloud.env.DB.prepare("UPDATE desk SET signups_open = 1").run();

    const visitor = new Visitor(cloud, "198.51.100.7");
    const offer = await visitor.ask("GET /api/cloud/offer");
    expect(offer.status).toBe(200);
    expect(offer.body.robotCheck).toBeNull();

    const missing = await visitor.ask("POST /api/cloud/codes", { email: "alias@example.com" });
    expect(missing.status).toBe(403);
    expect(missing.error).toBe("ROBOT_CHECK");

    const valid = await visitor.ask("POST /api/cloud/codes", { email: "alias@example.com", robotCheck: "alias-token" });
    expect(valid.status).toBe(200);
    expect(robots.calls.at(-1)).toMatchObject({
      secret: REAL_LIKE_SECRET_KEY,
      response: "alias-token",
      remoteip: "198.51.100.7",
    });

    robots.mode = "reject";
    const rejected = await visitor.ask("POST /api/cloud/line", { email: "alias2@example.com", robotCheck: "bad" });
    expect(rejected.status).toBe(403);
    expect(rejected.error).toBe("ROBOT_CHECK");
  });

  test("guards POST /api/cloud/auth/phone/start against SMS pumping when Turnstile secret is set", async () => {
    carrier = await startFakeCarrier();
    robots = await startRobots("pass");
    cloud = await startCloud({
      ...carrier.envVars(),
      CLOUD_ROBOT_API: robots.url,
      CLOUD_TURNSTILE_SECRET: REAL_LIKE_SECRET_KEY,
    });
    await cloud.env.DB.prepare("UPDATE desk SET signups_open = 1, calls_open = 1, phone_sign_in_open = 1, stopped = 0").run();

    const existingPhone = "+14155550142";
    const existingHash = await run(phoneHashOf(cloud.env.DB, existingPhone));
    await cloud.env.DB.prepare(
      "INSERT INTO accounts (id, email, created_at, agreed_version, agreed_at, phone_hash, phone_masked, phone_verified_at) VALUES (?, NULL, ?, 1, ?, ?, ?, ?)",
    )
      .bind("acc_phone_existing", 1000, 1000, existingHash, "+1\u2022\u2022\u20225550142", 1000)
      .run();

    const origin = new URL(cloud.env.CLOUD_PUBLIC_URL).origin;
    const noToken = await cloud.fetch("/api/cloud/auth/phone/start", {
      method: "POST",
      headers: phoneHeaders(origin, "198.51.100.20"),
      body: JSON.stringify({ phone: "+14155550188" }),
    });
    expect(noToken.status).toBe(403);
    expect(((await noToken.json()) as { readonly error: string }).error).toBe("ROBOT_CHECK");
    expect(carrier.verificationCodes).toHaveLength(0);

    const goodToken = await cloud.fetch("/api/cloud/auth/phone/start", {
      method: "POST",
      headers: phoneHeaders(origin, "198.51.100.20"),
      body: JSON.stringify({ phone: "+14155550188", robotCheck: "sms-ok-token" }),
    });
    expect(goodToken.status).toBe(200);
    expect(carrier.verificationCodes).toHaveLength(1);

    robots.mode = "error-500";
    const outageNew = await cloud.fetch("/api/cloud/auth/phone/start", {
      method: "POST",
      headers: phoneHeaders(origin, "198.51.100.21"),
      body: JSON.stringify({ phone: "+14155550189", robotCheck: "outage-token" }),
    });
    expect(outageNew.status).toBe(403);
    expect(carrier.verificationCodes).toHaveLength(1);

    const outageExisting = await cloud.fetch("/api/cloud/auth/phone/start", {
      method: "POST",
      headers: phoneHeaders(origin, "198.51.100.21"),
      body: JSON.stringify({ phone: existingPhone, robotCheck: "outage-token" }),
    });
    expect(outageExisting.status).toBe(200);
    expect(carrier.verificationCodes).toHaveLength(2);
  });
});
