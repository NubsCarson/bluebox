// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { sha256Hex } from "@bluebox/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { tidyAccess } from "../src/access/calls.vibe";
import { closeAccess } from "../src/access/account.vibe";
import { OWNER_EMAIL, run, startCloud, type RunningCloud } from "./cloud.ts";
import { newDevice } from "./device.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { Visitor } from "./people.ts";

let cloud: RunningCloud;
let mail: FakeMail;

beforeAll(async () => {
  mail = await startMail();
  cloud = await startCloud({ CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com" });
}, 60_000);

afterAll(async () => {
  await cloud.close();
  await mail.close();
});

function wrong(code: string): string {
  return code === "000000" ? "000001" : "000000";
}

async function setDesk(signupsOpen: 0 | 1): Promise<void> {
  await cloud.env.DB.prepare("UPDATE desk SET signups_open = ?").bind(signupsOpen).run();
}

describe("A sign-in code", () => {
  test("lets the owner in while sign-ups are closed, works once, and tells a stranger nothing", async () => {
    await setDesk(0);
    const owner = new Visitor(cloud, "203.0.113.10");
    const view = await owner.enter(mail, OWNER_EMAIL);
    expect(view).toMatchObject({ email: OWNER_EMAIL, owner: true, passkeys: [] });
    expect(view.projects).toHaveLength(1);
    expect(owner.cookie).not.toBe("");

    const stranger = new Visitor(cloud, "203.0.113.11");
    const asked = await stranger.ask("POST /api/cloud/codes", { email: "stranger@example.com" });
    expect(asked.status).toBe(200);
    expect(Object.keys(asked.body)).toEqual(["codeId"]);
    const guess = await stranger.ask("POST /api/cloud/sessions", { codeId: asked.body.codeId, code: "123456" });

    const known = await stranger.ask("POST /api/cloud/codes", { email: OWNER_EMAIL.toUpperCase() });
    const code = await mail.codeFor(OWNER_EMAIL);
    const wrongGuess = await stranger.ask("POST /api/cloud/sessions", { codeId: known.body.codeId, code: wrong(code) });
    expect([guess.status, guess.body]).toEqual([wrongGuess.status, wrongGuess.body]);
    expect(guess.error).toBe("NOT_ALLOWED");
    expect(mail.letters.some((letter) => letter.to === "stranger@example.com")).toBe(false);
    expect(await cloud.env.DB.prepare("SELECT 1 FROM sign_in_codes WHERE email = 'stranger@example.com'").first()).toBeNull();
  });

  test("dies after five wrong tries, after ten minutes, and after it was used", async () => {
    await setDesk(1);
    const ann = new Visitor(cloud, "203.0.113.12");
    const { codeId } = (await ann.ask("POST /api/cloud/codes", { email: "ann@example.com" })).body;
    const code = await mail.codeFor("ann@example.com");
    const atOnce = await Promise.all(
      Array.from({ length: 12 }, () => ann.ask("POST /api/cloud/sessions", { codeId, code: wrong(code) })),
    );
    expect(new Set(atOnce.map((answer) => answer.error))).toEqual(new Set(["NOT_ALLOWED"]));
    const row = await cloud.env.DB.prepare("SELECT tries FROM sign_in_codes WHERE id = ?").bind(codeId).first<{ tries: number }>();
    expect(row?.tries).toBe(5);
    expect((await ann.ask("POST /api/cloud/sessions", { codeId, code })).error).toBe("NOT_ALLOWED");

    const second = (await ann.ask("POST /api/cloud/codes", { email: "ann@example.com" })).body.codeId;
    await expect.poll(() => mail.letters.filter((letter) => letter.to === "ann@example.com").length).toBe(2);
    const fresh = await mail.codeFor("ann@example.com");
    await cloud.env.DB.prepare("UPDATE sign_in_codes SET expires_at = expires_at - 600 WHERE id = ?").bind(second).run();
    expect((await ann.ask("POST /api/cloud/sessions", { codeId: second, code: fresh })).error).toBe("NOT_ALLOWED");
    await cloud.env.DB.prepare("UPDATE sign_in_codes SET expires_at = expires_at + 600 WHERE id = ?").bind(second).run();
    const bothAtOnce = await Promise.all([1, 2].map(() => ann.ask("POST /api/cloud/sessions", { codeId: second, code: fresh })));
    expect(bothAtOnce.map((answer) => answer.status).sort()).toEqual([200, 403]);
    expect((await ann.ask("POST /api/cloud/sessions", { codeId: second, code: fresh })).error).toBe("NOT_ALLOWED");
  });

  test("closes the door again for new people, but not for people who have an account", async () => {
    await setDesk(1);
    const ben = new Visitor(cloud, "203.0.113.13");
    const late = new Visitor(cloud, "203.0.113.14");
    await ben.enter(mail, "ben@example.com");
    const { codeId } = (await late.ask("POST /api/cloud/codes", { email: "late@example.com" })).body;
    const code = await mail.codeFor("late@example.com");
    await setDesk(0);
    expect((await late.ask("POST /api/cloud/sessions", { codeId, code })).error).toBe("NOT_ALLOWED");
    expect(await cloud.env.DB.prepare("SELECT 1 FROM accounts WHERE email = 'late@example.com'").first()).toBeNull();
    const sent = mail.letters.length;
    const again = (await ben.ask("POST /api/cloud/codes", { email: "ben@example.com" })).body.codeId;
    await expect.poll(() => mail.letters.length).toBe(sent + 1);
    const back = await ben.ask("POST /api/cloud/sessions", { codeId: again, code: await mail.codeFor("ben@example.com") });
    expect(back.status).toBe(200);
  });

  test("has a limit on asking, the same for people with and without an account", async () => {
    await setDesk(0);
    for (const email of [OWNER_EMAIL.replace("owner", "nobody"), "ben@example.com"]) {
      await cloud.env.DB.prepare("DELETE FROM tries").run();
      const answers = [];
      for (let i = 0; i < 7; i += 1) {
        answers.push((await new Visitor(cloud, `203.0.113.${String(20 + i)}`).ask("POST /api/cloud/codes", { email })).status);
      }
      expect(answers, email).toEqual([200, 200, 200, 200, 200, 429, 429]);
    }
    await cloud.env.DB.prepare("DELETE FROM tries").run();
    const one = new Visitor(cloud, "203.0.113.40");
    const many = [];
    for (let i = 0; i < 21; i += 1) {
      many.push((await one.ask("POST /api/cloud/codes", { email: `person${String(i)}@example.com` })).status);
    }
    expect(many.filter((status) => status === 200)).toHaveLength(20);
    expect(many.at(-1)).toBe(429);
    await cloud.env.DB.prepare("DELETE FROM tries").run();
  });

  test("refuses other websites and bad addresses, and tells the owner when email fails", async () => {
    const visitor = new Visitor(cloud, "203.0.113.50");
    const other = await visitor.ask("POST /api/cloud/codes", { email: OWNER_EMAIL }, {}, { origin: "https://evil.example" });
    expect(other.error).toBe("NOT_ALLOWED");
    for (const email of ["", "no-at-sign", "two@@example.com", "a@b", "x@example.com\nbcc: y@example.com", "<x>@example.com"]) {
      expect((await visitor.ask("POST /api/cloud/codes", { email })).error, email).toBe("BAD_REQUEST");
    }
    mail.refuse(true);
    expect((await visitor.ask("POST /api/cloud/codes", { email: OWNER_EMAIL })).status).toBe(200);
    await expect
      .poll(async () => (await cloud.env.DB.prepare("SELECT what FROM attention").first<{ what: string }>())?.what)
      .toContain("could not be sent");
    mail.refuse(false);
  });
});

describe("A person's keys", () => {
  test("are shown once, kept as hashes, and belong to one account", async () => {
    await setDesk(1);
    const cat = new Visitor(cloud, "203.0.113.60");
    const dan = new Visitor(cloud, "203.0.113.61");
    const mine = (await cat.enter(mail, "cat@example.com")).projects[0]?.id ?? "";
    await dan.enter(mail, "dan@example.com");

    const made = await cat.ask("POST /api/cloud/projects/:id/keys", { name: "My agent" }, { id: mine });
    expect(made.body.key).toMatch(/^bbx_key_[A-Za-z0-9_-]{43}$/);
    const shown = made.body.account.projects[0]?.keys[0];
    expect(shown).toMatchObject({ name: "My agent", lastFour: made.body.key.slice(-4), usedAt: null });
    expect(JSON.stringify((await cat.ask("GET /api/cloud/account")).body)).not.toContain(made.body.key);
    const stored = await cloud.env.DB.prepare("SELECT * FROM api_keys").all();
    expect(JSON.stringify(stored.results)).not.toContain(made.body.key);
    expect(JSON.stringify(stored.results)).toContain(sha256Hex(made.body.key));

    const keyId = shown?.id ?? "";
    expect((await dan.ask("POST /api/cloud/projects/:id/keys", { name: "Theft" }, { id: mine })).error).toBe("NOT_FOUND");
    expect((await dan.ask("DELETE /api/cloud/keys/:id", undefined, { id: keyId })).error).toBe("NOT_FOUND");
    expect(JSON.stringify((await dan.ask("GET /api/cloud/account")).body)).not.toContain(mine);

    expect((await cat.ask("DELETE /api/cloud/keys/:id", undefined, { id: keyId })).body.projects[0]?.keys).toEqual([]);
    expect((await cat.ask("DELETE /api/cloud/keys/:id", undefined, { id: keyId })).error).toBe("NOT_FOUND");
  });

  test("and projects have a fixed number, also when many are made at once", async () => {
    const eve = new Visitor(cloud, "203.0.113.62");
    const project = (await eve.enter(mail, "eve@example.com")).projects[0]?.id ?? "";
    const keys = await Promise.all(
      Array.from({ length: 25 }, (_, i) => eve.ask("POST /api/cloud/projects/:id/keys", { name: `Key ${String(i)}` }, { id: project })),
    );
    expect(keys.filter((answer) => answer.status === 200)).toHaveLength(20);
    const projects = await Promise.all(
      Array.from({ length: 12 }, (_, i) => eve.ask("POST /api/cloud/projects", { name: `Project ${String(i)}` })),
    );
    expect(projects.filter((answer) => answer.status === 200)).toHaveLength(9);
    expect((await eve.ask("POST /api/cloud/projects", { name: "\u202e " })).error).toBe("BAD_REQUEST");
  });

  test("a session ends when the person signs out, and a closed account keeps nothing that opens it", async () => {
    const fay = new Visitor(cloud, "203.0.113.63");
    const second = new Visitor(cloud, "203.0.113.64");
    const account = await fay.enter(mail, "fay@example.com");
    await cloud.env.DB.prepare("DELETE FROM tries").run();
    const sent = mail.letters.length;
    const { codeId } = (await second.ask("POST /api/cloud/codes", { email: "fay@example.com" })).body;
    await expect.poll(() => mail.letters.length).toBe(sent + 1);
    second.keep((await second.ask("POST /api/cloud/sessions", { codeId, code: await mail.codeFor("fay@example.com") })).cookie);

    const out = await second.ask("DELETE /api/cloud/sessions");
    expect(out.cookie).toContain("Max-Age=0");
    expect((await second.ask("GET /api/cloud/account")).error).toBe("SIGN_IN");
    expect((await fay.ask("GET /api/cloud/account")).status).toBe(200);

    const project = account.projects[0]?.id ?? "";
    await fay.ask("POST /api/cloud/projects/:id/keys", { name: "Fay's agent" }, { id: project });
    await run(closeAccess(cloud.env, account.id, 1));
    expect((await fay.ask("GET /api/cloud/account")).error).toBe("SIGN_IN");
    const left = await cloud.env.DB.prepare(
      `SELECT accounts.email, projects.name AS project, api_keys.name AS key, api_keys.removed_at AS removed
       FROM accounts JOIN projects ON projects.account_id = accounts.id JOIN api_keys ON api_keys.project_id = projects.id
       WHERE accounts.id = ?`,
    )
      .bind(account.id)
      .first();
    expect(left).toEqual({ email: null, project: "", key: "", removed: 1 });
    expect((await new Visitor(cloud, "203.0.113.65").enter(mail, "fay@example.com")).id).not.toBe(account.id);
  });
});

describe("A passkey", () => {
  test("is added, opens the account, and never works again once it is removed", async () => {
    await setDesk(1);
    await cloud.env.DB.prepare("DELETE FROM tries").run();
    const gil = new Visitor(cloud, "203.0.113.70");
    const account = await gil.enter(mail, "gil@example.com");
    const device = newDevice();
    const challenge = async (visitor: Visitor) => (await visitor.ask("POST /api/cloud/passkeys/challenge")).body.challenge;
    const add = async (visitor: Visitor, body: Readonly<Record<string, string>>) =>
      visitor.ask("POST /api/cloud/passkeys", body as never);
    const use = async (body: Readonly<Record<string, string>>) =>
      new Visitor(cloud, "203.0.113.71").ask("POST /api/cloud/passkeys/sign-in", body as never);

    expect((await gil.ask("POST /api/cloud/passkeys/challenge")).body.rpId).toBe("localhost");
    for (const change of [
      { origin: "https://evil.example" },
      { type: "webauthn.get" },
      { rpId: "evil.example" },
      { flags: 0x41 },
      { flags: 0x05 },
    ]) {
      expect((await add(gil, device.add(await challenge(gil), change))).error, JSON.stringify(change)).toBe("NOT_ALLOWED");
    }
    expect((await add(gil, device.add(await challenge(new Visitor(cloud))))).error).toBe("NOT_ALLOWED");
    const right = device.add(await challenge(gil));
    expect((await add(gil, { ...right, publicKey: Buffer.from("not a key").toString("base64url") })).error).toBe("NOT_ALLOWED");
    expect((await add(gil, right)).error).toBe("NOT_ALLOWED");
    const added = await add(gil, device.add(await challenge(gil)));
    expect(added.body.passkeys).toMatchObject([{ id: device.id, name: "My laptop" }]);

    const nobody = new Visitor(cloud);
    const first = device.sign(await challenge(nobody), 1);
    const entered = await use(first);
    expect(entered.body.id).toBe(account.id);
    expect(entered.cookie).toMatch(/^__Host-bluebox=\S+; Path=\/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax$/);
    expect((await use(first)).error).toBe("NOT_ALLOWED");
    expect((await use(device.sign(await challenge(nobody), 1))).error).toBe("NOT_ALLOWED");
    expect((await use(device.sign("made-up-challenge", 2))).error).toBe("NOT_ALLOWED");
    expect((await use(device.sign(await challenge(nobody), 3, { flags: 0x01 }))).error).toBe("NOT_ALLOWED");
    expect((await use(device.sign(await challenge(nobody), 3, { origin: "https://evil.example" }))).error).toBe("NOT_ALLOWED");
    const thief = newDevice();
    expect((await use({ ...thief.sign(await challenge(nobody), 9), id: device.id })).error).toBe("NOT_ALLOWED");
    expect((await use(device.sign(await challenge(nobody), 4))).status).toBe(200);

    const hal = new Visitor(cloud, "203.0.113.72");
    await hal.enter(mail, "hal@example.com");
    expect((await hal.ask("DELETE /api/cloud/passkeys/:id", undefined, { id: device.id })).error).toBe("NOT_FOUND");
    expect((await gil.ask("DELETE /api/cloud/passkeys/:id", undefined, { id: device.id })).body.passkeys).toEqual([]);
    expect((await use(device.sign(await challenge(nobody), 5))).error).toBe("NOT_ALLOWED");
    expect((await add(gil, device.add(await challenge(gil)))).error).toBe("BAD_REQUEST");
  });
});

test("A deleted account is gone at once, with its name, email, keys and passkeys, and the same person can start again", async () => {
  await setDesk(1);
  const ivy = new Visitor(cloud, "203.0.113.80");
  const before = await ivy.enter(mail, "ivy@example.com");
  const { key } = (await ivy.ask("POST /api/cloud/projects/:id/keys", { name: "Ivy's robot" }, { id: before.projects[0]?.id ?? "" })).body;
  const { challenge } = (await ivy.ask("POST /api/cloud/passkeys/challenge")).body;
  const added = { ...newDevice().add(challenge), name: "Ivy's laptop" };
  const { passkeys } = (await ivy.ask("POST /api/cloud/passkeys", added as never)).body;
  expect(passkeys).toMatchObject([{ name: "Ivy's laptop" }]);
  const [{ publicKey } = { publicKey: "" }] = (
    await cloud.env.DB.prepare("SELECT public_key AS publicKey FROM passkeys WHERE account_id = ?").bind(before.id).all<{ publicKey: string }>()
  ).results;
  expect(publicKey).not.toBe("");

  const deleted = await ivy.ask("DELETE /api/cloud/account");
  expect(deleted).toMatchObject({ status: 200, body: null });
  expect((await ivy.ask("GET /api/cloud/account")).error).toBe("SIGN_IN");
  for (const table of ["accounts", "sessions", "passkeys", "api_keys", "projects"]) {
    const kept = JSON.stringify((await cloud.env.DB.prepare(`SELECT * FROM ${table}`).all()).results);
    for (const secret of ["ivy@example.com", "Ivy's", publicKey, key]) {
      expect(kept, table).not.toContain(secret);
    }
  }
  const after = await new Visitor(cloud, "203.0.113.80").enter(mail, "ivy@example.com");
  expect(after.id).not.toBe(before.id);
  expect(after).toMatchObject({ passkeys: [], projects: [{ keys: [], links: [] }] });
});

test("Old codes, sessions, challenges and counts are cleared away, and nothing else", async () => {
  const db = cloud.env.DB;
  const count = async (table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n ?? 0;
  const accounts = await count("accounts");
  await run(tidyAccess(cloud.env, Math.floor(Date.now() / 1000)));
  expect(await count("sessions")).toBeGreaterThan(0);
  await run(tidyAccess(cloud.env, 9_999_999_999));
  for (const table of ["sign_in_codes", "sessions", "passkey_challenges", "tries"]) {
    expect(await count(table), table).toBe(0);
  }
  expect(await count("accounts")).toBe(accounts);
});
