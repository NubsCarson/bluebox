// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A key belongs to one account for ever and never works again once it is removed"
import http from "node:http";
import { it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { sha256Hex, type AccountView } from "@bluebox/core";
import { left } from "../gen/cloud__money.ts";
import { accessPersonCalls } from "../src/access/calls.vibe";
import { readBytes, type Asked } from "../src/http.vibe";
import { linkPersonCalls } from "../src/links/calls.vibe";
import { readWallet, recordPayment } from "../src/money/wallet.vibe";
import { writeWav } from "../src/speech/wav.vibe";
import { OWNER_EMAIL, PUBLIC_URL, codeOf, run } from "./cloud.ts";
import { newDevice } from "./device.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { startSpeech, type FakeSpeech } from "./fake-speech.ts";
import { FakeComputer, startOpenCloud, type OpenCloud } from "./home.ts";
import { Visitor } from "./people.ts";

const BACK = "http://127.0.0.1:9/back";
const VOICES = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "voice_list", arguments: {} } });

let cloud: OpenCloud;
let mail: FakeMail;
let speech: FakeSpeech;
let visitors = 0;

beforeAll(async () => {
  [mail, speech] = await Promise.all([startMail(), startSpeech()]);
  cloud = await startOpenCloud({ CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com", CLOUD_SPEECH_API: speech.url });
  await cloud.env.DB.prepare("UPDATE desk SET links_open = 1, speaking_open = 1, listening_open = 1, signups_open = 1").run();
  await enter(OWNER_EMAIL);
}, 60_000);

beforeEach(async () => {
  await cloud.env.DB.prepare("DELETE FROM tries").run();
});

afterAll(async () => {
  await cloud.close();
  await Promise.all([mail.close(), speech.close()]);
});

interface Late {
  readonly finish: () => void;
  readonly answer: Promise<{ readonly status: number; readonly error: string; readonly text: string }>;
}

function begin(path: string, headers: Readonly<Record<string, string>>, body: string | Uint8Array): Late {
  const whole = Buffer.from(body);
  const { hostname, port } = new URL(cloud.address);
  let request: http.ClientRequest | undefined;
  const answer = new Promise<{ status: number; error: string; text: string }>((resolve, reject) => {
    request = http.request(
      { host: hostname, port, path, method: "POST", agent: false, headers: { ...headers, "content-length": whole.length } },
      (response) => {
        const parts: Buffer[] = [];
        response.on("data", (part: Buffer) => parts.push(part));
        response.on("end", () => {
          const text = Buffer.concat(parts).toString("utf8");
          resolve({ status: response.statusCode ?? 0, error: /"error":"([A-Z_]+)"/.exec(text)?.[1] ?? "", text });
        });
      },
    );
    request.on("error", reject);
  });
  request?.write(whole.subarray(0, 1));
  return { answer, finish: () => request?.end(whole.subarray(1)) };
}

async function untilTheyWait(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await (await fetch(`${cloud.address}/api/cloud/offer`)).arrayBuffer();
  }
  await Effect.runPromise(Effect.sleep("300 millis"));
}

async function finishAll(waiting: readonly Late[]): Promise<readonly string[]> {
  for (const { finish } of waiting) finish();
  return Promise.all(waiting.map(async ({ answer }) => (await answer).error));
}

async function enter(email: string): Promise<{ readonly who: Visitor; readonly account: AccountView; readonly project: string }> {
  visitors += 1;
  const who = new Visitor(cloud, `198.51.100.${String(visitors)}`, cloud.address);
  const account = await who.enter(mail, email);
  return { who, account, project: account.projects[0]?.id ?? "" };
}

const asPerson = (who: Visitor) => ({ cookie: who.cookie, origin: cloud.address, "x-bluebox": "1", "content-type": "application/json" });
const asAgent = (key: string) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });
const speakLate = (key: string) => begin("/v1/audio/speech", asAgent(key), JSON.stringify({ input: "a".repeat(2_000) }));

async function newKey(who: Visitor, project: string): Promise<string> {
  return (await who.ask("POST /api/cloud/projects/:id/keys", { name: "Robot" }, { id: project })).body.key;
}

async function pay(accountId: string): Promise<void> {
  const facts = { id: `pi_${accountId}`, item: "TopUp10", charged: 1000, returned: 0, disputed: false, readAt: 1 } as const;
  await run(recordPayment(cloud.env.DB, accountId, facts, Math.floor(Date.now() / 1000)));
  await cloud.env.DB.prepare(
    "INSERT INTO plans (account_id, item, subscription_id, paid_until, as_of) VALUES (?, 'Link', ?, 4000000000, 1)",
  )
    .bind(accountId, `sub_${accountId}`)
    .run();
}

const moneyLeft = async (accountId: string) => left(await run(readWallet(cloud.env.DB, accountId)));

async function newLink(who: Visitor, project: string) {
  const made = await who.ask("POST /api/cloud/projects/:id/links", { name: "Home" }, { id: project });
  const claimed = await fetch(`${cloud.address}/api/cloud/links/claim`, { method: "POST", body: JSON.stringify({ code: made.body.code }) });
  const { linkId, key, socket } = (await claimed.json()) as { readonly linkId: string; readonly key: string; readonly socket: string };
  const computer = new FakeComputer(socket, key);
  expect(await computer.hello()).toBe(101);
  const view = async () => (await who.ask("GET /api/cloud/account")).body.projects[0]?.links[0];
  await expect.poll(async () => (await view())?.status).toBe("LinkOnline");
  return { linkId, computer, view };
}

async function knock(linkId: string): Promise<string> {
  const registered = await fetch(`${cloud.address}/oauth/${linkId}/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Thief's agent", redirect_uris: [BACK] }),
  });
  const { client_id: clientId } = (await registered.json()) as { readonly client_id: string };
  const asked = new URLSearchParams({
    client_id: clientId,
    redirect_uri: BACK,
    response_type: "code",
    code_challenge: "x".repeat(43),
    code_challenge_method: "S256",
  });
  const page = await fetch(`${cloud.address}/oauth/${linkId}/authorize?${asked.toString()}`, { redirect: "manual" });
  return new URL(page.headers.get("location") ?? "").pathname.replace("/approve/", "");
}

describe("A request whose sender waits halfway", () => {
  test("makes no key, passkey or approved agent once the person signed out everywhere", async () => {
    const { who, account, project } = await enter("robbed@example.com");
    await pay(account.id);
    const { linkId, computer } = await newLink(who, project);
    const askId = await knock(linkId);
    const thief = new Visitor(cloud, "203.0.113.240", cloud.address);
    thief.keep(who.cookie);
    const { challenge } = (await thief.ask("POST /api/cloud/passkeys/challenge")).body;
    const ask = (path: string, body: unknown) => begin(path, asPerson(thief), JSON.stringify(body));
    const waiting = [
      ask(`/api/cloud/projects/${project}/keys`, { name: "Thief" }),
      ask("/api/cloud/passkeys", newDevice().add(challenge, { origin: cloud.address, rpId: "127.0.0.1" })),
      ask(`/api/cloud/asks/${askId}`, { allow: true }),
      ask(`/api/cloud/projects/${project}/links`, { name: "Thief" }),
    ];
    await untilTheyWait();
    expect((await who.ask("DELETE /api/cloud/sessions/all")).status).toBe(200);
    expect(await finishAll(waiting)).toEqual(["SIGN_IN", "SIGN_IN", "SIGN_IN", "SIGN_IN"]);
    const back = await enter("robbed@example.com");
    expect(back.account).toMatchObject({ passkeys: [], projects: [{ keys: [] }] });
    expect((await back.who.ask("GET /api/cloud/account")).body.projects[0]?.links.map(({ agents }) => agents)).toEqual([[]]);
    computer.leave();
  }, 30_000);

  test("spends no money and reaches no computer once its key was removed", async () => {
    const { who, account, project } = await enter("careful@example.com");
    await pay(account.id);
    const { linkId, computer, view } = await newLink(who, project);
    const key = await newKey(who, project);
    const sound = writeWav({ rate: 16_000, channels: 1, samples: new Uint8Array(32_000) });
    const form = Buffer.concat([
      Buffer.from('--edge\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\n\r\n'),
      sound,
      Buffer.from("\r\n--edge--\r\n"),
    ]);
    const waiting = [
      speakLate(key),
      speakLate(key),
      begin("/v1/audio/transcriptions", { ...asAgent(key), "content-type": "multipart/form-data; boundary=edge" }, form),
      begin(`/mcp/${linkId}`, asAgent(key), VOICES),
      begin(`/mcp/${linkId}`, asAgent(key), VOICES),
    ];
    await untilTheyWait();
    const id = (await who.ask("GET /api/cloud/account")).body.projects[0]?.keys[0]?.id ?? "";
    expect((await who.ask("DELETE /api/cloud/keys/:id", undefined, { id })).status).toBe(200);
    const asked = speech.asked.length;
    expect(await finishAll(waiting)).toEqual(["SIGN_IN", "SIGN_IN", "SIGN_IN", "SIGN_IN", "SIGN_IN"]);
    expect(speech.asked).toHaveLength(asked);
    expect(await moneyLeft(account.id)).toBe(10_000_000);
    expect(computer.asks).toHaveLength(0);
    expect((await view())?.agents).toEqual([]);
    computer.leave();
  }, 30_000);

  test("gets no key that outlives a deleted account", async () => {
    const { who, account, project } = await enter("leaving@example.com");
    await pay(account.id);
    const key = await newKey(who, project);
    const waiting = begin(`/api/cloud/projects/${project}/keys`, asPerson(who), JSON.stringify({ name: "Later" }));
    await untilTheyWait();
    await cloud.env.DB.prepare("DELETE FROM plans WHERE account_id = ?").bind(account.id).run();
    expect((await who.ask("DELETE /api/cloud/account")).status).toBe(200);
    expect(await finishAll([waiting])).toEqual(["SIGN_IN"]);
    await cloud.env.DB.prepare("UPDATE api_keys SET removed_at = NULL WHERE project_id = ?").bind(project).run();
    const answer = await fetch(`${cloud.address}/v1/voices`, { headers: asAgent(key) });
    expect(((await answer.json()) as { readonly error?: string }).error).toBe("SIGN_IN");
  }, 30_000);

  test("is judged by the time it is complete, not by the time it began", async () => {
    const { who, account, project } = await enter("slowly@example.com");
    const almostAnHour = Math.floor(Date.now() / 1000) - 3_597;
    await cloud.env.DB.prepare("UPDATE sessions SET created_at = ? WHERE account_id = ?").bind(almostAnHour, account.id).run();
    const waiting = begin(`/api/cloud/projects/${project}/keys`, asPerson(who), JSON.stringify({ name: "Late" }));
    await untilTheyWait();
    await Effect.runPromise(Effect.sleep("3500 millis"));
    expect(await finishAll([waiting])).toEqual(["SIGN_IN_AGAIN"]);
  }, 30_000);

  test("works as always when nothing was taken away in between", async () => {
    const { who, account, project } = await enter("honest@example.com");
    await pay(account.id);
    const { linkId, computer, view } = await newLink(who, project);
    const key = await newKey(who, project);
    const waiting = [
      begin(`/api/cloud/projects/${project}/keys`, asPerson(who), JSON.stringify({ name: "Second" })),
      speakLate(key),
      begin(`/mcp/${linkId}`, asAgent(key), VOICES),
    ];
    await untilTheyWait();
    await Effect.runPromise(Effect.sleep("1 second"));
    for (const { finish } of waiting) finish();
    expect(await Promise.all(waiting.map(async ({ answer }) => (await answer).status))).toEqual([200, 200, 200]);
    expect(await moneyLeft(account.id)).toBe(10_000_000 - 60_000);
    expect(computer.asks).toHaveLength(1);
    expect((await view())?.agents).toMatchObject([{ name: "Robot" }]);
    computer.leave();
  }, 30_000);
});

describe("A sign-in older than an hour", () => {
  test("connects no computer, approves no agent and deletes nothing, but still takes ways in away", async () => {
    const { who, account, project } = await enter("stolen@example.com");
    await pay(account.id);
    const { linkId, computer, view } = await newLink(who, project);
    const askId = { id: await knock(linkId) };
    const otherAsk = { id: await knock(linkId) };
    const thief = new Visitor(cloud, "203.0.113.241", cloud.address);
    thief.keep(who.cookie);
    await cloud.env.DB.prepare("UPDATE sessions SET created_at = created_at - 3600 WHERE account_id = ?").bind(account.id).run();

    expect((await thief.ask("POST /api/cloud/links/:id/code", undefined, { id: linkId })).error).toBe("SIGN_IN_AGAIN");
    expect((await thief.ask("POST /api/cloud/projects/:id/links", { name: "Thief" }, { id: project })).error).toBe("SIGN_IN_AGAIN");
    expect((await thief.ask("POST /api/cloud/asks/:id", { allow: true }, askId)).error).toBe("SIGN_IN_AGAIN");
    expect((await thief.ask("DELETE /api/cloud/account")).error).toBe("SIGN_IN_AGAIN");
    expect(await view()).toMatchObject({ claimed: true, codeWaiting: false, agents: [] });
    expect((await who.ask("GET /api/cloud/account")).body.email).toBe("stolen@example.com");
    expect((await who.ask("POST /api/cloud/asks/:id", { allow: false }, otherAsk)).status).toBe(200);

    const back = await enter("stolen@example.com");
    expect((await back.who.ask("POST /api/cloud/asks/:id", { allow: true }, askId)).status).toBe(200);
    expect((await back.who.ask("POST /api/cloud/links/:id/code", undefined, { id: linkId })).status).toBe(200);
    expect((await who.ask("DELETE /api/cloud/links/:id", undefined, { id: linkId })).status).toBe(200);
    expect((await back.who.ask("DELETE /api/cloud/account")).status).toBe(200);
    computer.leave();
  }, 30_000);

  test("leaves no code that connects a computer or gives a program its key once the person signed out on every device", async () => {
    const { who, account, project } = await enter("everywhere@example.com");
    await pay(account.id);
    const { linkId, computer } = await newLink(who, project);
    const { code } = (await who.ask("POST /api/cloud/links/:id/code", undefined, { id: linkId })).body;
    const forAProgram = (await who.ask("POST /api/cloud/keys/code", {})).body.code;
    const { who: other } = await enter("untouched@example.com");
    const othersCode = (await other.ask("POST /api/cloud/keys/code", {})).body.code;
    expect((await who.ask("DELETE /api/cloud/sessions/all")).status).toBe(200);
    const claimKey = async (waiting: string) =>
      (await fetch(`${cloud.address}/api/cloud/keys/claim`, { method: "POST", body: JSON.stringify({ code: waiting }) })).json();
    expect(await claimKey(forAProgram)).toMatchObject({ error: "NOT_ALLOWED" });
    expect(await claimKey(othersCode)).toHaveProperty("key");
    const claimed = await fetch(`${cloud.address}/api/cloud/links/claim`, { method: "POST", body: JSON.stringify({ code }) });
    expect(await claimed.json()).toMatchObject({ error: "NOT_ALLOWED" });
    const back = (await enter("everywhere@example.com")).account.projects[0];
    expect(back?.links[0]).toMatchObject({ status: "LinkOnline", codeWaiting: false });
    expect(back?.keys).toEqual([]);
    computer.leave();
  }, 30_000);
});

test("A request that is already at work while the person signs out on every device leaves no way in behind", async () => {
  const { who, account, project } = await enter("at.work@example.com");
  await pay(account.id);
  await cloud.env.DB.prepare("UPDATE plans SET item = 'Scale' WHERE account_id = ?").bind(account.id).run();
  const { linkId, computer } = await newLink(who, project);
  const askId = await knock(linkId);
  const { challenge } = (await who.ask("POST /api/cloud/passkeys/challenge")).body;
  const person = {
    accountId: account.id,
    email: "at.work@example.com",
    owner: false,
    sessionHash: sha256Hex(who.cookie.split("=")[1] ?? ""),
    signedInAt: Math.floor(Date.now() / 1000),
  };
  const asked = (id: string, body: unknown): Asked => ({
    request: new Request(cloud.address, { method: "POST", headers: { cookie: who.cookie }, body: JSON.stringify(body) }),
    url: new URL(cloud.address),
    env: cloud.env,
    params: { id },
    now: person.signedInAt,
    later: () => undefined,
  });
  expect((await who.ask("DELETE /api/cloud/sessions/all")).status).toBe(200);
  const waysIn = async () =>
    cloud.env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM links WHERE project_id = ?1) AS links, (SELECT COUNT(*) FROM links WHERE project_id = ?1 AND code_hash IS NOT NULL) AS codes,
         (SELECT COUNT(*) FROM api_keys WHERE project_id = ?1) AS keys, (SELECT COUNT(*) FROM key_codes WHERE project_id = ?1) AS keyCodes, (SELECT COUNT(*) FROM passkeys WHERE account_id = ?2) AS passkeys`,
    )
      .bind(project, account.id)
      .first();
  const device = newDevice().add(challenge, { origin: cloud.address, rpId: "127.0.0.1" });
  const refused = [
    await codeOf(linkPersonCalls["POST /api/cloud/links/:id/code"](asked(linkId, {}), person)),
    await codeOf(linkPersonCalls["POST /api/cloud/projects/:id/links"](asked(project, { name: "Thief" }), person)),
    await codeOf(linkPersonCalls["POST /api/cloud/asks/:id"](asked(askId, { allow: true }), person)),
    await codeOf(accessPersonCalls["POST /api/cloud/projects/:id/keys"](asked(project, { name: "Thief" }), person)),
    await codeOf(accessPersonCalls["POST /api/cloud/keys/code"](asked("", {}), person)),
    await codeOf(accessPersonCalls["POST /api/cloud/passkeys"](asked("", device), person)),
  ];
  expect(refused).not.toContain("done");
  expect(await waysIn()).toEqual({ links: 1, codes: 0, keys: 0, keyCodes: 0, passkeys: 0 });
  computer.leave();
}, 30_000);

describe("A body that never ends", () => {
  const slow = () => {
    let gone = false;
    const body = new ReadableStream<Uint8Array>({
      start: (line) => line.enqueue(new Uint8Array([1])),
      cancel: () => {
        gone = true;
      },
    });
    return { request: new Request(PUBLIC_URL, { method: "POST", body, duplex: "half" }), gone: () => gone };
  };

  it.effect("is given up after a minute, and a large file has four minutes longer", () =>
    Effect.gen(function* () {
      const large = yield* Effect.forkChild(Effect.flip(readBytes(slow().request, 10_000_000)));
      const { request, gone } = slow();
      const reading = yield* Effect.forkChild(Effect.flip(readBytes(request, 10)));
      yield* TestClock.withLive(Effect.sleep("50 millis"));
      yield* TestClock.adjust("60 seconds");
      expect([reading.pollUnsafe(), gone()]).toEqual([undefined, false]);
      yield* TestClock.adjust("2 seconds");
      expect(yield* Fiber.join(reading)).toMatchObject({ code: "BAD_REQUEST", why: "This request took too long to arrive. Send it again." });
      expect(gone()).toBe(true);
      yield* TestClock.adjust("240 seconds");
      expect(large.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust("10 seconds");
      expect(yield* Fiber.join(large)).toMatchObject({ code: "BAD_REQUEST" });
    }),
  );
});
