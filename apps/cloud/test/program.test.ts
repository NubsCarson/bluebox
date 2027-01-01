// spec/core/plans.md, "Story: Call as myself with fifteen minutes free"
import fs from "node:fs";
import path from "node:path";
import { CLOUD_VOICES, Plans, type CallsView, type ConsoleSessionView } from "@bluebox/core";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { left } from "../gen/cloud__money.ts";
import { readWallet, recordPayment } from "../src/money/wallet.vibe";
import { SESSION_COOKIE } from "../src/session.vibe";
import { writeWav } from "../src/speech/wav.vibe";
import { OWNER_EMAIL, run } from "./cloud.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { Line, startPhone, until, type FakePhone } from "./fake-phone.ts";
import { startSpeech, type FakeSpeech } from "./fake-speech.ts";
import { Home, startOpenCloud, type OpenCloud } from "./home.ts";
import { Visitor } from "./people.ts";

const PAID = 10_000_000;
const READ = 100;
const WRITTEN = 20;
const MOST_WRITTEN = 50;
const REQUEST = JSON.stringify({ messages: [{ role: "user", content: "Whom do I call when the dentist has moved and nobody has told me where to?" }], max_tokens: MOST_WRITTEN });
const REQUEST_BYTES = Buffer.byteLength(REQUEST);
const THOUGHT = Plans.thinkingChargeMicros(REQUEST_BYTES, MOST_WRITTEN, READ, WRITTEN);
const THOUGHT_HELD = Plans.thinkingHoldMicros(REQUEST_BYTES, MOST_WRITTEN);
const FREE_CALL = Plans.dayMicrosSetAside(Plans.freeCallSeconds, 0);
const LONGEST_CALL = Plans.dayMicrosSetAside(Plans.freeCallSeconds, Plans.longestCallSeconds - Plans.freeCallSeconds);

let cloud: OpenCloud;
let mail: FakeMail;
let phone: FakePhone;
let speech: FakeSpeech;
let owner: Visitor;
let people = 0;

beforeAll(async () => {
  [mail, phone, speech] = await Promise.all([startMail(), startPhone(), startSpeech()]);
  speech.count(READ, WRITTEN);
  cloud = await startOpenCloud({ ...phone.vars, CLOUD_SPEECH_API: speech.url, CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com" });
  owner = (await enter(OWNER_EMAIL)).who;
}, 60_000);

beforeEach(async () => {
  speech.feel("well");
  cloud.robots.breakDown(false);
  await cloud.env.DB.batch([
    cloud.env.DB.prepare("UPDATE desk SET stopped = 0, signups_open = 1, calls_open = 1, thinking_open = 1, day_total = 0, day_limit = 50000000"),
    cloud.env.DB.prepare("DELETE FROM tries"),
  ]);
});

afterAll(async () => {
  await cloud.close();
  await Promise.all([mail.close(), phone.close(), speech.close()]);
});

async function enter(email: string) {
  await cloud.env.DB.prepare("UPDATE desk SET signups_open = 1").run();
  people += 1;
  const who = new Visitor(cloud, `198.51.100.${String(people)}`, cloud.address);
  const { id } = await who.enter(mail, email);
  return { who, id };
}

async function pay(accountId: string): Promise<void> {
  await run(recordPayment(cloud.env.DB, accountId, { id: `pi_${accountId}`, item: "TopUp10", charged: 1000, returned: 0, disputed: false, readAt: 1 }, Math.floor(Date.now() / 1000)));
}

async function post(where: string, body: string, headers: Readonly<Record<string, string>> = {}) {
  const response = await fetch(`${cloud.address}${where}`, { method: "POST", headers, body });
  return { status: response.status, body: (await response.json()) as { readonly key?: string; readonly error?: unknown } };
}

const withKey = (key: string) => ({ authorization: `Bearer ${key}` });
const codeFor = async (who: Visitor) => (await who.ask("POST /api/cloud/keys/code", { name: "Bluebox for Mac" })).body.code;
const claim = async (code: string) => (await post("/api/cloud/keys/claim", JSON.stringify({ code }))).body;
const think = (key: string) => post("/v1/chat/completions", REQUEST, withKey(key));
const start = (who: Visitor) => who.ask("POST /api/cloud/calls", { to: "+14155550101", task: "Ask whether they are open.", voice: CLOUD_VOICES[0] });
const view = async (who: Visitor): Promise<CallsView> => (await who.ask("GET /api/cloud/calls")).body;
const dayTotal = async () => (await owner.ask("GET /api/cloud/desk")).body.dayTotal;
const moneyLeft = async (accountId: string) => left(await run(readWallet(cloud.env.DB, accountId)));
const setDayLimit = async (micros: number) => expect((await owner.ask("POST /api/cloud/desk/day-limit", { micros })).status).toBe(200);
const keysOf = async (who: Visitor) => (await who.ask("GET /api/cloud/account")).body.projects.flatMap(({ keys }) => keys);

async function programOf(who: Visitor): Promise<string> {
  const { key } = await claim(await codeFor(who));
  return key ?? Promise.reject(new Error("The program got no key"));
}

function lastLine(): Line {
  const placed = phone.placed.at(-1);
  if (placed === undefined) throw new Error("No call was placed");
  return new Line(placed);
}

const codeIn = ({ body: { error } }: Awaited<ReturnType<typeof think>>) =>
  typeof error === "object" && error !== null && "code" in error ? error.code : error;

// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / Nobody new gets in without a robot check, and without a key for the check sign-ups stay closed"
test("The program on a Mac signs in with its code and plans a call with the hosted model, and a code by email still needs the robot check", async () => {
  const { who, id } = await enter("mac@example.com");
  await pay(id);
  const code = await codeFor(who);
  const home = new Home({ BLUEBOX_CLOUD: cloud.address });
  try {
    await home.wake();
    const asked = cloud.robots.asked.length;
    const letters = mail.letters.length;
    const email = JSON.stringify({ email: "mac@example.com" });
    expect((await post("/api/cloud/codes", email)).body.error).toBe("NOT_ALLOWED");
    expect((await post("/api/cloud/codes", email, { origin: cloud.address, "x-bluebox": "1" })).body.error).toBe("ROBOT_CHECK");
    expect(mail.letters).toHaveLength(letters);

    cloud.robots.breakDown(true);
    expect((await home.press("signIn", { code: "AAAAA-AAAAA" })).body.message).toBe(
      "This code does not work. A code works once, for ten minutes. Make a new one on your account page.",
    );
    expect(await home.press("signIn", { code })).toMatchObject({ status: 200, body: { model: { address: new URL(cloud.address).host, signedIn: true } } });
    expect(cloud.robots.asked).toHaveLength(asked);
    expect(fs.readFileSync(path.join(home.dir, "model.json"), "utf8")).toContain((await keysOf(who))[0]?.lastFour);

    const plan = { name: "The dentist", number: "+14155550102", task: "Ask when they open." };
    speech.thoughts.push({ response: null, tool_calls: [{ name: "propose_call", arguments: plan }] }, { response: "Shall I call the dentist?" });
    const sessionOf = async (action?: string, payload?: Readonly<Record<string, string>>) =>
      ((await home.press(action, payload)).body.sessions as readonly ConsoleSessionView[]).at(-1);
    const sessionId = (await sessionOf("openSession"))?.sessionId ?? "";
    await sessionOf("saySession", { sessionId, text: "Ask the dentist when they open." });
    const planned = await until(async () => {
      const session = await sessionOf();
      return session?.working === "" ? session : undefined;
    }, "The program making its plan");
    expect(planned).toMatchObject({ notice: "", name: plan.name, session: { status: "SessionProposed", proposed: { destination: plan.number, task: plan.task } } });
    expect(planned.messages.at(-1)).toMatchObject({ from: "agent", text: "Shall I call the dentist?" });
    expect(await moneyLeft(id)).toBe(PAID - 2 * THOUGHT);
  } finally {
    await home.leave();
  }
}, 90_000);

// spec/core/plans.md, "Story: Call as myself with fifteen minutes free / Free seconds cost nothing, and every other second of a call is paid"
test("A program's key starts no hosted call, and thinks on while its person is in one, and both are charged once from one wallet", async () => {
  const { who, id } = await enter("both@example.com");
  await pay(id);
  const key = await programOf(who);
  const placed = phone.placed.length;
  const wanted = JSON.stringify({ to: "+14155550101", task: "Ask.", voice: CLOUD_VOICES[0] });
  const fromOurPages = { origin: cloud.address, "x-bluebox": "1" };
  const tries: readonly Readonly<Record<string, string>>[] = [
    withKey(key),
    { ...withKey(key), ...fromOurPages },
    { cookie: `${SESSION_COOKIE}=${key}`, ...fromOurPages },
  ];
  for (const headers of tries) {
    expect((await post("/api/cloud/calls", wanted, headers)).status).toBe(401);
  }
  expect(phone.placed).toHaveLength(placed);

  expect((await start(who)).error).toBe("");
  const line = lastLine();
  await line.answer();
  await until(async () => ((await view(who)).calls[0]?.status === "talking" ? true : undefined), "The call being answered");
  expect(await dayTotal()).toBe(LONGEST_CALL);
  expect((await think(key)).status).toBe(200);
  expect(await dayTotal()).toBe(LONGEST_CALL + THOUGHT);

  const seconds = Plans.freeCallSeconds + 60;
  const thinkWhenFree = () =>
    until(async () => {
      const answer = await think(key);
      return codeIn(answer) === "BUSY" ? undefined : answer.status;
    }, "A free place for one more job");
  const atOnce = await Promise.all([line.end("completed", seconds), thinkWhenFree(), thinkWhenFree()]);
  expect(atOnce).toEqual([204, 200, 200]);
  expect(await line.end("completed", seconds)).toBe(204);
  const charged = Plans.callChargeMicros(seconds, Plans.freeCallSeconds);
  expect((await view(who)).calls[0]).toMatchObject({ status: "done", seconds, freeSeconds: Plans.freeCallSeconds, charged });
  expect(await moneyLeft(id)).toBe(PAID - charged - 3 * THOUGHT);
  expect((await run(readWallet(cloud.env.DB, id))).holds).toEqual([]);
  expect(await dayTotal()).toBe(FREE_CALL + charged + 3 * THOUGHT);
}, 30_000);

// spec/cloud/desk.md, "Story: Stop everything with one switch / Work starts only in an open service and inside the day's limit for all customers together"
test("Thinking and calls fill one day together, and an unanswered call gives back its own part and no more", async () => {
  const [ann, bob] = [await enter("day.ann@example.com"), await enter("day.bob@example.com")];
  await pay(ann.id);
  const key = await programOf(ann.who);
  await setDayLimit(FREE_CALL + THOUGHT_HELD);
  expect((await start(bob.who)).error).toBe("");
  expect((await think(key)).status).toBe(200);
  expect(await dayTotal()).toBe(FREE_CALL + THOUGHT);
  expect(codeIn(await think(key))).toBe("HOUSE_LIMIT");
  expect(await moneyLeft(ann.id)).toBe(PAID - THOUGHT);

  speech.feel("says nothing");
  await setDayLimit(FREE_CALL + THOUGHT + THOUGHT_HELD);
  expect(codeIn(await think(key))).toBe("PROVIDER_FAILED");
  speech.feel("well");
  expect(await moneyLeft(ann.id)).toBe(PAID - THOUGHT);
  expect(await dayTotal()).toBe(FREE_CALL + THOUGHT + THOUGHT_HELD);
  expect(await lastLine().end("no-answer", 0)).toBe(204);
  expect(await dayTotal()).toBe(THOUGHT + THOUGHT_HELD);

  expect((await think(key)).status).toBe(200);
  const used = 2 * THOUGHT + THOUGHT_HELD;
  await setDayLimit(used + FREE_CALL - 1);
  expect((await start(bob.who)).error).toBe("HOUSE_LIMIT");
  await setDayLimit(used + FREE_CALL);
  const atOnce = await Promise.all([start(bob.who).then(({ error }) => error), think(key).then(codeIn)]);
  expect(atOnce.filter((error) => error === "HOUSE_LIMIT")).toHaveLength(1);
  expect(await dayTotal()).toBeLessThanOrEqual(used + FREE_CALL);
  expect((await owner.ask("POST /api/cloud/desk/switch", { name: "stopped", on: true })).status).toBe(200);
  expect([codeIn(await think(key)), (await start(ann.who)).error]).toEqual(["STOPPED", "STOPPED"]);
}, 30_000);

// spec/cloud/money.md, "Story: Pay first, then use / Daily limits, the customer's stop and the owner's freeze refuse new work at once"
test("The customer's own day limit counts a call and thinking together, and what the call did not use is free again", async () => {
  const { who, id } = await enter("limit@example.com");
  await pay(id);
  const key = await programOf(who);
  await view(who);
  await cloud.env.DB.prepare("UPDATE call_time SET free_left = 0 WHERE account_id = ?").bind(id).run();
  const longest = Plans.callChargeMicros(Plans.longestCallSeconds, 0);
  expect((await who.ask("POST /api/cloud/wallet/day-limit", { micros: longest + THOUGHT_HELD })).status).toBe(200);
  expect((await start(who)).error).toBe("");
  expect((await think(key)).status).toBe(200);
  expect(codeIn(await think(key))).toBe("DAY_LIMIT");
  expect(await lastLine().end("completed", 60)).toBe(204);
  const call = Plans.callChargeMicros(60, 0);
  expect((await who.ask("GET /api/cloud/wallet")).body).toMatchObject({ usedToday: call + THOUGHT, held: 0, left: PAID - call - THOUGHT });
  // spec/cloud/money.md, "Story: Pay first, then use / Each charge says what it was for and counts it in its own unit"
  expect((await who.ask("GET /api/cloud/wallet")).body.lines.filter(({ kind }) => kind === "finish").map(({ meter, units, amount }) => [meter, units, amount])).toEqual([
    ["CallSeconds", 60, call],
    ["Tokens", READ + WRITTEN, THOUGHT],
  ]);
  expect((await think(key)).status).toBe(200);
  expect((await start(who)).error).toBe("DAY_LIMIT");
  expect(await dayTotal()).toBe(call + 2 * THOUGHT);
}, 30_000);

// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A key belongs to one account for ever and never works again once it is removed"
test("A code traded after signing out on every device gives nothing, and at that very moment it gives nothing or a key that is in the list", async () => {
  const email = "moment@example.com";
  const first = await enter(email);
  await pay(first.id);
  const key = await programOf(first.who);
  let { who } = first;
  let given = 1;
  for (let round = 0; round < 6; round += 1) {
    const code = await codeFor(who);
    const signOut = who.ask("DELETE /api/cloud/sessions/all");
    if (round % 2 === 0) await signOut;
    const [traded, out] = await Promise.all([claim(code), signOut]);
    if (round % 2 === 0) expect(traded.error).toBe("NOT_ALLOWED");
    expect(out.status).toBe(200);
    if (traded.key === undefined) expect(traded.error).toBe("NOT_ALLOWED");
    else given += 1;
    expect((await claim(code)).error).toBe("NOT_ALLOWED");
    expect((await who.ask("POST /api/cloud/keys/code", {})).error).toBe("SIGN_IN");
    expect((await start(who)).error).toBe("SIGN_IN");
    ({ who } = await enter(email));
    expect(await keysOf(who)).toHaveLength(given);
  }
  expect((await think(key)).status).toBe(200);
  await who.ask("DELETE /api/cloud/keys/:id", undefined, { id: (await keysOf(who))[0]?.id ?? "" });
  expect(codeIn(await think(key))).toBe("SIGN_IN");
}, 60_000);

// spec/cloud/money.md, "Story: Pay first, then use / A call that cost nothing is listed as a call, never as a job that did not finish"
test("The list of charges tells a free call, an unanswered call, a paid call, speaking, listening, thinking, a failed job and a refund apart", async () => {
  const { who, id } = await enter("list@example.com");
  await pay(id);
  const key = await programOf(who);
  await cloud.env.DB.prepare("UPDATE desk SET speaking_open = 1, listening_open = 1").run();
  const call = async (status: string, seconds: number) => {
    expect((await start(who)).error).toBe("");
    expect(await lastLine().end(status, seconds)).toBe(204);
  };
  await call("completed", Plans.freeCallSeconds - 30);
  await call("no-answer", 0);
  await call("completed", 90);
  const spoken = await fetch(`${cloud.address}/v1/audio/speech`, { method: "POST", headers: withKey(key), body: JSON.stringify({ input: "Hello" }) });
  expect(spoken.status).toBe(200);
  const form = new FormData();
  const sound = writeWav({ rate: 8_000, channels: 1, samples: new Uint8Array(2 * 8_000 * 2) });
  form.append("file", new Blob([new Uint8Array(sound)]), "a.wav");
  expect((await fetch(`${cloud.address}/v1/audio/transcriptions`, { method: "POST", headers: withKey(key), body: form })).status).toBe(200);
  expect((await think(key)).status).toBe(200);
  speech.feel("refuses");
  expect(codeIn(await think(key))).toBe("PROVIDER_FAILED");
  await run(recordPayment(cloud.env.DB, id, { id: `pi_${id}`, item: "TopUp10", charged: 1000, returned: 250, disputed: false, readAt: 2 }, Math.floor(Date.now() / 1000)));

  const { lines } = (await who.ask("GET /api/cloud/wallet")).body;
  expect(lines.filter(({ kind }) => kind !== "hold").map(({ kind, meter, units, amount }) => [kind, meter, units, amount])).toEqual([
    ["payment", null, 0, -2_500_000],
    ["release", null, 0, 0],
    ["finish", "Tokens", READ + WRITTEN, THOUGHT],
    ["finish", "HeardSeconds", 2, Plans.chargeMicros("HeardSeconds", 2)],
    ["finish", "SpokenLetters", 5, Plans.chargeMicros("SpokenLetters", 5)],
    ["finish", "CallSeconds", 60, Plans.callChargeMicros(60, 0)],
    ["release", "CallSeconds", 0, 0],
    ["release", "CallSeconds", 0, 0],
    ["payment", null, 0, PAID],
  ]);
}, 30_000);

// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / One code for a program waits at a time, and the page shows no other"
test("One person has one waiting code over all projects, and neither another person, a program's key nor an old sign-in can make or see one", async () => {
  const { who } = await enter("one.code@example.com");
  const stranger = (await enter("one.stranger@example.com")).who;
  const both = (await who.ask("POST /api/cloud/projects", { name: "Second" })).body.projects.map(({ id }) => id);
  const ask = (projectId: string | undefined, by = who) => by.ask("POST /api/cloud/keys/code", { name: "Mac", ...(projectId === undefined ? {} : { projectId }) });
  const waiting = async (by: Visitor) => (await by.ask("GET /api/cloud/account")).body.projects.map(({ keyCodeEndsAt }) => keyCodeEndsAt);

  const theirs = (await ask(undefined, stranger)).body;
  const first = (await ask(both[0])).body;
  const second = (await ask(both[1])).body;
  expect(second.account.projects.map(({ keyCodeEndsAt }) => keyCodeEndsAt)).toEqual([null, second.expiresAt]);
  expect((await claim(first.code)).error).toBe("NOT_ALLOWED");

  for (const projectId of both) expect((await ask(projectId, stranger)).error).toBe("NOT_FOUND");
  expect(await waiting(stranger)).toEqual([theirs.expiresAt]);
  expect(await waiting(who)).toEqual([null, second.expiresAt]);
  const { key = "" } = await claim(second.code);
  expect(key).toMatch(/^bbx_key_/);
  expect(await waiting(who)).toEqual([null, null]);
  expect((await keysOf(stranger)).length).toBe(0);
  for (const headers of [withKey(key), { cookie: `${SESSION_COOKIE}=${key}` }]) {
    expect((await post("/api/cloud/keys/code", "{}", { ...headers, origin: cloud.address, "x-bluebox": "1" })).body.error).toBe("SIGN_IN");
  }

  const aged = (seconds: number) =>
    cloud.env.DB.prepare("UPDATE sessions SET created_at = ? WHERE account_id = (SELECT id FROM accounts WHERE email = 'one.code@example.com')")
      .bind(Math.floor(Date.now() / 1000) - seconds)
      .run();
  await aged(3_500);
  const last = (await ask(both[0])).body;
  await aged(3_600);
  expect((await ask(both[1])).error).toBe("SIGN_IN_AGAIN");
  expect(await waiting(who)).toEqual([last.expiresAt, null]);
  expect((await claim(last.code)).key).toMatch(/^bbx_key_/);
  expect((await claim(theirs.code)).key).toMatch(/^bbx_key_/);
}, 30_000);
