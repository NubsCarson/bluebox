import http from "node:http";
import { CLOUD_VOICES, CLOUD_VOICE_SCRIPT, Plans } from "@bluebox/core";
import { WebSocket } from "ws";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { Env } from "../src/env.vibe";
import { offer } from "../src/money/sale.vibe";
import { OWNER_EMAIL, run } from "./cloud.ts";
import { newDevice } from "./device.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { Line, recordingOf, startPhone, until, type FakePhone } from "./fake-phone.ts";
import { ROBOT_ANSWER } from "./fake-robots.ts";
import { FakeStripe } from "./fake-stripe.ts";
import { startOpenCloud, type OpenCloud } from "./home.ts";
import { Visitor } from "./people.ts";

let cloud: OpenCloud;
let mail: FakeMail;
let phone: FakePhone;
let owner: Visitor;
let people = 0;

beforeAll(async () => {
  [mail, phone] = await Promise.all([startMail(), startPhone()]);
  cloud = await startOpenCloud({ ...phone.vars, CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com" });
  owner = await enter(OWNER_EMAIL);
}, 60_000);

beforeEach(async () => {
  Object.assign(phone, { placing: Promise.resolve(), copying: Promise.resolve(), carrierWorks: true, clipSays: CLOUD_VOICE_SCRIPT });
  phone.lineSays.length = 0;
  await forget();
  await desk("stopped = 0, signups_open = 1, calls_open = 1, links_open = 1, day_total = 0, day_limit = 50000000");
});

afterAll(async () => {
  await cloud.close();
  await Promise.all([mail.close(), phone.close()]);
});

const forget = () => cloud.env.DB.prepare("DELETE FROM tries").run();
const desk = (change: string) => cloud.env.DB.prepare(`UPDATE desk SET ${change}`).run();
const askCode = (who: Visitor, email: string) => who.ask("POST /api/cloud/codes", { robotCheck: ROBOT_ANSWER, email });
const call = (who: Visitor) => who.ask("POST /api/cloud/calls", { to: "+14155550123", task: "Ask whether they are open.", voice: CLOUD_VOICES[0] });
const frozen = async (who: Visitor) => (await who.ask("GET /api/cloud/wallet")).body.frozen;
const lastPlaced = () => phone.placed.at(-1) ?? Promise.reject(new Error("No call was placed"));

async function enter(email: string): Promise<Visitor> {
  await cloud.env.DB.prepare("DELETE FROM tries").run();
  people += 1;
  const who = new Visitor(cloud, `198.51.100.${String(people)}`, cloud.address);
  await who.enter(mail, email);
  return who;
}

function later(): { readonly wait: Promise<void>; readonly go: () => void } {
  let go = () => undefined as void;
  const wait = new Promise<void>((resolve) => (go = resolve));
  return { wait, go: () => go() };
}

interface Slow {
  readonly finish: () => void;
  readonly answer: Promise<{ readonly id?: string; readonly error?: string; readonly heard?: string; readonly said?: string }>;
}

function upload(path: string, address: string, cookie = ""): Slow {
  const body = Buffer.from('--x\r\ncontent-disposition: form-data; name="file"; filename="me.webm"\r\n\r\nsound of a voice\r\n--x--\r\n');
  const { hostname, port } = new URL(cloud.address);
  const headers = {
    origin: cloud.address,
    "x-bluebox": "1",
    "cf-connecting-ip": address,
    "content-type": "multipart/form-data; boundary=x",
    "content-length": body.length,
    cookie,
  };
  let request: http.ClientRequest | undefined;
  const answer = new Promise<Awaited<Slow["answer"]>>((resolve, reject) => {
    request = http.request({ host: hostname, port, path, method: "POST", agent: false, headers }, (response) => {
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(part));
      response.on("end", () => resolve(JSON.parse(Buffer.concat(parts).toString("utf8")) as Awaited<Slow["answer"]>));
    });
    request.on("error", reject);
  });
  request?.write(body.subarray(0, 1));
  return { answer, finish: () => request?.end(body.subarray(1)) };
}

async function send(path: string, address: string, cookie = "") {
  const whole = upload(path, address, cookie);
  whole.finish();
  return whole.answer;
}

async function untilTheyWait(): Promise<void> {
  for (let turn = 0; turn < 25; turn += 1) await (await fetch(`${cloud.address}/api/cloud/offer`)).arrayBuffer();
}

// spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up / A trial copy talks for two minutes, and is then deleted"
describe("A voice trial under attack", () => {
  const begin = async (address: string) => `/api/cloud/demo/${(await send("/api/cloud/demo", address)).id ?? ""}/say`;

  test("gives twenty answers and no more to sixty questions at once", async () => {
    const say = await begin("192.0.2.1");
    const asked = phone.asked.length;
    const answers = await Promise.all(Array.from({ length: 60 }, () => send(say, "192.0.2.1")));
    expect(phone.asked.length - asked).toBe(Plans.demoAnswers);
    expect(answers.filter(({ error }) => error === "DEMO_OVER")).toHaveLength(60 - Plans.demoAnswers);
  });

  test("pays for no question that arrives only after the two minutes, or after everything was stopped", async () => {
    const say = await begin("192.0.2.2");
    const asked = phone.asked.length;
    const stopped = upload(say, "192.0.2.2");
    await untilTheyWait();
    await desk("stopped = 1");
    stopped.finish();
    expect((await stopped.answer).error).toBe("STOPPED");
    await desk("stopped = 0");

    const late = upload(say, "192.0.2.2");
    await untilTheyWait();
    await cloud.env.DB.prepare("UPDATE voice_demos SET made_at = made_at - ?").bind(Plans.demoSeconds).run();
    late.finish();
    expect((await late.answer).error).toBe("DEMO_OVER");
    expect(phone.asked).toHaveLength(asked);
  });

  test("starts nothing, and copies no voice of a customer, when everything was stopped while the recording was sent", async () => {
    const [ann, bea] = [await enter("ann@example.com"), await enter("bea@example.com")];
    const copied = phone.copied.length;
    const signedOut = upload("/api/cloud/voice", "192.0.2.3", bea.cookie);
    await untilTheyWait();
    expect((await bea.ask("DELETE /api/cloud/sessions/all")).status).toBe(200);
    signedOut.finish();
    expect((await signedOut.answer).error).toBe("SIGN_IN");

    const waiting = [upload("/api/cloud/demo", "192.0.2.3"), upload("/api/cloud/voice", "192.0.2.3", ann.cookie)];
    await untilTheyWait();
    await desk("stopped = 1");
    for (const { finish } of waiting) finish();
    expect((await Promise.all(waiting.map(({ answer }) => answer))).map(({ error }) => error)).toEqual(["STOPPED", "STOPPED"]);
    await desk("stopped = 0");
    const closing = upload("/api/cloud/demo", "192.0.2.3");
    await untilTheyWait();
    await desk("signups_open = 0");
    closing.finish();
    expect((await closing.answer).error).toBe("NOT_OPEN");
    expect(phone.copied).toHaveLength(copied);
  });

  test("hears only the first thousand letters of an answer, so a very long recording does not cost more and more", async () => {
    const say = await begin("192.0.2.4");
    phone.clipSays = "long ".repeat(8_000);
    expect((await send(say, "192.0.2.4")).heard?.length).toBeLessThanOrEqual(1_000);
    expect(phone.asked.at(-1)?.length).toBeLessThanOrEqual(1_000);
  });

  test("says at most a thousand letters, also to somebody who asks for a very long answer", async () => {
    const say = await begin("192.0.2.7");
    phone.copySays.push("number ".repeat(1_200));
    expect((await send(say, "192.0.2.7")).said?.length).toBe(1_000);
    expect(phone.spoken.at(-1)?.words.length).toBe(1_000);
  });

  // spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up / A visitor's copy needs the same recorded yes, and there are only so many a day"
  test("listens to no more recordings once many visitors sent a thousand without a yes, and the owner is told", async () => {
    await forget();
    await cloud.env.DB.prepare("DELETE FROM attention").run();
    phone.clipSays = "No yes in here.";
    const errors = async (from: number, most: number) => {
      const all = Array.from({ length: most }, (_, at) => send("/api/cloud/demo", `198.18.${String(from)}.${String(Math.floor(at / 20))}`));
      return (await Promise.all(all)).map(({ error }) => error);
    };
    for (let round = 0; round < 10; round += 1) expect(new Set(await errors(round, 100))).toEqual(new Set(["NO_CONSENT"]));
    phone.clipSays = CLOUD_VOICE_SCRIPT;
    const copied = phone.copied.length;
    expect(await errors(10, 1)).toEqual(["TOO_OFTEN"]);
    expect(phone.copied).toHaveLength(copied);
    expect((await owner.ask("GET /api/cloud/desk")).body.attention.map(({ what }) => what).join()).toContain("Visitors used up the voice trials");
  }, 60_000);

  // spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up / A visitor's copy needs the same recorded yes, and there are only so many a day"
  test("still starts where sixty wrong sign-in codes were tried", async () => {
    const guesser = new Visitor(cloud, "192.0.2.5", cloud.address);
    const guess = () => guesser.ask("POST /api/cloud/sessions", { codeId: "code_none", code: "AAAA-AAAA" });
    for (let i = 0; i < 60; i += 1) await guess();
    expect((await guess()).error).toBe("TOO_OFTEN");
    expect((await send("/api/cloud/demo", "192.0.2.5")).error).toBeUndefined();
  });
});

describe("Free time and calls under attack", () => {
  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A new person gets fifteen minutes of calls free, once"
  test("the free time is gone for somebody who deletes the account before the phone even rang", async () => {
    const bob = await enter("bob@gmail.com");
    const { wait, go } = later();
    phone.placing = wait;
    const before = phone.placed.length;
    const begun = call(bob);
    await until(() => (phone.placed.length > before ? true : undefined), "The call being placed");
    const placed = await lastPlaced();
    expect((await bob.ask("DELETE /api/cloud/account")).status).toBe(200);
    go();
    await begun;
    expect(phone.ended).toContain(placed.sid);
    expect(await new Line(placed).end("completed", 300)).toBe(204);
    const again = await enter("b.o.b+again@googlemail.com");
    expect((await again.ask("GET /api/cloud/calls")).body.freeSeconds).toBe(0);
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A hosted call is recorded only after it said so, and only its owner can listen"
  test("a mark from a line that did not prove itself keeps no recording, and a deleted account hears nothing although the phone company is away", async () => {
    const cat = await enter("cat@example.com");
    const { id } = (await cat.ask("GET /api/cloud/account")).body;
    expect((await call(cat)).error).toBe("");
    const placed = await lastPlaced();
    const [line, forged] = [new Line(placed), new WebSocket(placed.stream)];
    forged.on("error", () => undefined);
    line.marksComeBack = false;
    await new Promise<void>((resolve) => {
      forged.once("open", () => resolve());
    });
    const claim = () => forged.send(JSON.stringify({ event: "mark", streamSid: "MZ1", mark: { name: "notice" } }));
    claim();
    await line.answer();
    await until(() => (line.marks.includes("notice") ? true : undefined), "The first words");
    claim();
    forged.send(JSON.stringify({ event: "start", streamSid: "MZ1", start: { callSid: placed.sid, customParameters: { secret: "guess" } } }));
    claim();
    await untilTheyWait();

    phone.carrierWorks = false;
    expect((await cat.ask("DELETE /api/cloud/account")).status).toBe(200);
    phone.lineSays.push("Nobody may read this.");
    line.talk();
    await until(() => (line.closed ? true : undefined), "The line closing");
    phone.carrierWorks = true;
    expect((await cloud.server.getWorker().scheduled({ cron: "*/5 * * * *" })).outcome).toBe("ok");
    expect(phone.ended).toContain(placed.sid);
    expect(await line.end("completed", 9)).toBe(204);
    expect(await line.recording()).toBe(204);
    expect(phone.unrecorded).toContain(recordingOf(placed.sid));
    const kept = await cloud.env.DB.prepare(
      `SELECT MAX(notice_played) AS played, MAX(recording_id) AS recording, (SELECT COUNT(*) FROM call_turns WHERE call_id = calls.id) AS turns,
         MAX(result || task || number) AS told FROM calls WHERE account_id = ?`,
    )
      .bind(id)
      .first();
    expect(kept).toEqual({ played: 0, recording: null, turns: 0, told: "" });
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A hosted copy of a voice needs its owner's recorded yes, and speaks only for its owner"
  test("no copy of a voice outlives an account that is deleted while two of them are made", async () => {
    const dot = await enter("dot@example.com");
    const { wait, go } = later();
    phone.copying = wait;
    const [copied, dropped] = [phone.copied.length, phone.dropped.length];
    const made = [send("/api/cloud/voice", "192.0.2.6", dot.cookie), send("/api/cloud/voice", "192.0.2.6", dot.cookie)];
    await until(() => (phone.copied.length > copied ? true : undefined), "A copy being made");
    expect((await dot.ask("DELETE /api/cloud/account")).status).toBe(200);
    go();
    expect((await Promise.all(made)).every(({ error }) => error !== undefined)).toBe(true);
    expect(phone.dropped.length - dropped).toBe(phone.copied.length - copied);
  });
});

describe("Signing in under attack", () => {
  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A stranger cannot use up a person's sign-in codes"
  test("one person who signs in as ever new browsers does not use up everybody's letters", async () => {
    const letters = () => mail.letters.filter(({ to }) => to === "mint@example.com").length;
    let browsers = [await enter("mint@example.com")];
    const before = letters();
    for (let round = 0; round < 3; round += 1) {
      const next: Visitor[] = [];
      for (const browser of browsers.slice(0, 6)) {
        for (let i = 0; i < 5; i += 1) {
          const sent = letters();
          const { body, status } = await askCode(browser, "mint@example.com");
          if (status !== 200) break;
          await until(() => (letters() > sent ? true : undefined), "The letter");
          if (i > 1) continue;
          const other = new Visitor(cloud, `192.0.2.${String(100 + round)}`, cloud.address);
          await other.ask("POST /api/cloud/sessions", { codeId: body.codeId, code: await mail.codeFor("mint@example.com") });
          next.push(other);
        }
      }
      browsers = next;
    }
    expect(letters() - before).toBeLessThanOrEqual(15);
    await enter("someone.else@example.com");
  }, 60_000);

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A key belongs to one account for ever and never works again once it is removed"
  test("an old session does no lasting work in any way, and a passkey ends the session its browser had", async () => {
    const eve = await enter("eve@example.com");
    const project = (await eve.ask("GET /api/cloud/account")).body.projects[0]?.id ?? "";
    await cloud.env.DB.prepare("UPDATE sessions SET created_at = created_at - 3600").run();
    const { challenge } = (await eve.ask("POST /api/cloud/passkeys/challenge")).body;
    const old = await enter("old.browser@example.com");
    const device = newDevice();
    const here = { origin: cloud.address, rpId: "127.0.0.1" };
    const challengeFor = async () => (await old.ask("POST /api/cloud/passkeys/challenge")).body.challenge;
    expect((await old.ask("POST /api/cloud/passkeys", device.add(await challengeFor(), here) as never)).status).toBe(200);
    const thief = new Visitor(cloud, "192.0.2.60", cloud.address);
    thief.keep(old.cookie);
    const back = await old.ask("POST /api/cloud/passkeys/sign-in", device.sign(await challengeFor(), 1, here) as never);
    expect([back.error, back.cookie]).toEqual(["", expect.stringContaining("Max-Age")]);
    expect((await thief.ask("GET /api/cloud/account")).error).toBe("SIGN_IN");

    const refused = [
      await eve.ask("POST /api/cloud/passkeys", newDevice().add(challenge) as never),
      await eve.ask("POST /api/cloud/projects/:id/keys", { name: "Thief" }, { id: project }),
      await eve.ask("POST /api/cloud/projects/:id/links", { name: "Thief" }, { id: project }),
      await eve.ask("DELETE /api/cloud/account"),
    ];
    expect(refused.map(({ error }) => error)).toEqual(Array.from({ length: 4 }, () => "SIGN_IN_AGAIN"));
    owner = await enter(OWNER_EMAIL);
  });

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A key belongs to one account for ever and never works again once it is removed"
  test("no code that connects a computer survives signing out everywhere, however many were asked for at that moment", async () => {
    const { projects } = (await owner.ask("GET /api/cloud/account")).body;
    const made = await owner.ask("POST /api/cloud/projects/:id/links", { name: "Mine" }, { id: projects[0]?.id ?? "" });
    const linkId = made.body.account.projects[0]?.links[0]?.id ?? "";
    for (let round = 0; round < 8; round += 1) {
      const thief = new Visitor(cloud, "192.0.2.61", cloud.address);
      thief.keep(owner.cookie);
      const ask = () => thief.ask("POST /api/cloud/links/:id/code", undefined, { id: linkId });
      const [before, signOut, after] = [Array.from({ length: round }, ask), owner.ask("DELETE /api/cloud/sessions/all"), Array.from({ length: 4 }, ask)];
      await Promise.all([...before, ...after]);
      expect((await signOut).status).toBe(200);
      expect((await ask()).error).toBe("SIGN_IN");
      const waiting = await cloud.env.DB.prepare("SELECT code_hash AS code FROM links WHERE id = ?").bind(linkId).first();
      expect(waiting, `round ${String(round)}`).toEqual({ code: null });
      owner = await enter(OWNER_EMAIL);
    }
  }, 60_000);

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A code works once, for ten minutes and at most five tries, and new accounts open only while sign-ups are open"
  test("with sign-ups closed a stranger's address and a customer's leave the same rows and get the same answers", async () => {
    await enter("customer@example.com");
    await desk("signups_open = 0");
    await forget();
    const seen = [];
    for (const [at, email] of ["customer@example.com", "nobody@example.com"].entries()) {
      const who = new Visitor(cloud, `192.0.2.${String(50 + at)}`, cloud.address);
      const { body } = await askCode(who, email);
      const row = () => cloud.env.DB.prepare("SELECT tries, used_at AS usedAt FROM sign_in_codes WHERE id = ?").bind(body.codeId).first();
      await until(async () => (await row()) ?? undefined, "The code being kept");
      const answers = [];
      for (let i = 0; i < 7; i += 1) {
        const { status, error } = await who.ask("POST /api/cloud/sessions", { codeId: body.codeId, code: "AAAA-AAAA" });
        answers.push([status, error, await row()]);
      }
      seen.push(answers);
    }
    expect(seen[1]).toEqual(seen[0]);
  });
});

// spec/cloud/money.md, "Story: Pay first, then use / A hold or a debt comes back with the person"
describe("A hold under attack", () => {
  const hold = (email: string, on: boolean) => owner.ask("POST /api/cloud/desk/freeze", { email, frozen: on });

  test("reaches an account that was opened before, without a new sign-in, and every later one, until the owner lifts it", async () => {
    owner = await enter(OWNER_EMAIL);
    const [held, spare] = [await enter("fox@gmail.com"), await enter("f.ox+spare@gmail.com")];
    await hold("fox@gmail.com", true);
    expect(await frozen(spare)).toBe(false);
    expect((await held.ask("DELETE /api/cloud/account")).status).toBe(200);
    expect(await frozen(spare)).toBe(true);
    const third = await enter("fox+3@gmail.com");
    expect(await frozen(third)).toBe(true);
    expect(await frozen(await enter("foxy@gmail.com"))).toBe(false);

    for (const email of ["f.ox+spare@gmail.com", "fox+3@gmail.com"]) await hold(email, false);
    expect(await frozen(await enter("fox+4@gmail.com"))).toBe(false);
    expect(await frozen(await enter("fox+3@gmail.com"))).toBe(false);
  });

  test("is not left behind by opening a second account beside the one on hold, and lifting it there lasts", async () => {
    await enter("gus@gmail.com");
    await hold("gus@gmail.com", true);
    const second = await enter("g.us@gmail.com");
    expect(await frozen(second)).toBe(true);
    await hold("g.us@gmail.com", false);
    expect(await frozen(await enter("g.us@gmail.com"))).toBe(false);
  });
});

// spec/core/plans.md, "Story: See what hosting costs / Something is for sale only when its price is set up and what it buys is switched on"
test("An open switch sells no money for use when any single part behind it is gone, whichever one it is", async () => {
  await desk("speaking_open = 1, listening_open = 1");
  const shop = new FakeStripe();
  const whole = { ...cloud.env, ...shop.vars() };
  const sold = async (env: Env) => {
    const { items, prices } = await run(offer(env));
    return [items.filter(({ offered }) => offered).map(({ item }) => item), prices.filter(({ open }) => open).map(({ meter }) => meter)];
  };
  const topUps = ["Link", "Pro", "TopUp10", "TopUp25"];
  expect(await sold(whole)).toEqual([topUps, ["SpokenLetters", "HeardSeconds", "CallSeconds"]]);
  expect(await sold({ ...whole, CLOUD_SPEECH_API: "" })).toEqual([["Link"], []]);
  await desk("speaking_open = 0, listening_open = 0");
  expect(await sold(whole)).toEqual([topUps, ["CallSeconds"]]);
  for (const part of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "CLOUD_BRAIN_API", "CLOUD_BRAIN_MODEL", "CLOUD_SPEECH_API"]) {
    expect(await sold({ ...whole, [part]: "" }), part).toEqual([["Link"], []]);
  }
});
