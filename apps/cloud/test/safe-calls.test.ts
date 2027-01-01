// spec/core/plans.md, "Story: Call as myself with fifteen minutes free"
import { CLOUD_OWN_VOICE, CLOUD_VOICES, CLOUD_VOICE_CONSENT, CLOUD_VOICE_SCRIPT, Plans, type CallsView } from "@bluebox/core";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { left } from "../gen/cloud__money.ts";
import { forgetOldMarks } from "../src/access/marks.vibe";
import { readNumber } from "../src/calls/number.vibe";
import { hold, readWallet, recordPayment, saveTogether, setWallet } from "../src/money/wallet.vibe";
import { OWNER_EMAIL, codeOf, run } from "./cloud.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { Line, recordingOf, startPhone, until, type FakePhone } from "./fake-phone.ts";
import { startOpenCloud, type OpenCloud } from "./home.ts";
import { Visitor } from "./people.ts";

const TASK = "Ask whether they are open.";
const FREE_DAY = Plans.dayMicrosSetAside(Plans.freeCallSeconds, 0);
const COST = Plans.unitCostMicros("CallSeconds");

let cloud: OpenCloud;
let mail: FakeMail;
let phone: FakePhone;
let owner: Visitor;
let people = 0;
let numbers = 0;

interface Row {
  readonly id: string;
  readonly status: string;
  readonly carrierId: string | null;
  readonly ending: number;
  readonly number: string;
}

beforeAll(async () => {
  [mail, phone] = await Promise.all([startMail(), startPhone()]);
  cloud = await startOpenCloud({ ...phone.vars, CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com" });
  owner = await enter(OWNER_EMAIL);
}, 60_000);

beforeEach(async () => {
  Object.assign(phone, { thinking: Promise.resolve(), placing: Promise.resolve(), copying: Promise.resolve(), brainWorks: true, brainStops: "end_turn", copyAnswerIsLost: false, voiceShopWorks: true });
  phone.lineSays.length = 0;
  await cloud.env.DB.batch([
    cloud.env.DB.prepare("UPDATE desk SET stopped = 0, signups_open = 1, calls_open = 1, day_total = 0, day_limit = 50000000"),
    cloud.env.DB.prepare("DELETE FROM tries"),
  ]);
});

afterAll(async () => {
  await cloud.close();
  await Promise.all([mail.close(), phone.close()]);
});

const seconds = () => Math.floor(Date.now() / 1000);

async function enter(email: string): Promise<Visitor> {
  await cloud.env.DB.prepare("UPDATE desk SET signups_open = 1").run();
  people += 1;
  const who = new Visitor(cloud, `198.51.100.${String(people)}`, cloud.address);
  await who.enter(mail, email);
  return who;
}

const newNumber = () => `+1415555${String((numbers += 1)).padStart(4, "0")}`;
const start = (who: Visitor, to = newNumber(), voice: string = CLOUD_VOICES[0]) => who.ask("POST /api/cloud/calls", { to, task: TASK, voice });
const view = async (who: Visitor): Promise<CallsView> => (await who.ask("GET /api/cloud/calls")).body;
const lastPlaced = () => phone.placed.at(-1) ?? Promise.reject(new Error("No call was placed"));
const idOf = async (who: Visitor) => (await who.ask("GET /api/cloud/account")).body.id;
const tidy = async () => expect((await cloud.server.getWorker().scheduled({ cron: "*/5 * * * *" })).outcome).toBe("ok");
const dayTotal = async () => (await cloud.env.DB.prepare("SELECT day_total AS total FROM desk").first<{ readonly total: number }>())?.total;
const older = (by: number) => cloud.env.DB.prepare("UPDATE calls SET created_at = created_at - ? WHERE status IN ('starting', 'ringing', 'talking')").bind(by).run();
const callsOf = async (accountId: string) =>
  (
    await cloud.env.DB.prepare("SELECT id, status, carrier_id AS carrierId, ending, number FROM calls WHERE account_id = ? ORDER BY id DESC")
      .bind(accountId)
      .all<Row>()
  ).results;

async function noticePlayed(sid: string): Promise<boolean> {
  const row = await cloud.env.DB.prepare("SELECT notice_played AS played FROM calls WHERE carrier_id = ?").bind(sid).first<{ readonly played: number }>();
  return row?.played === 1;
}

async function pay(who: Visitor, id: string): Promise<string> {
  const accountId = await idOf(who);
  await run(recordPayment(cloud.env.DB, accountId, { id, item: "TopUp10", charged: 1000, returned: 0, disputed: false, readAt: 1 }, seconds()));
  return accountId;
}

async function talking(who: Visitor, to = newNumber(), voice: string = CLOUD_VOICES[0]): Promise<Line & { readonly sid: string }> {
  const begun = await start(who, to, voice);
  expect(begun.error).toBe("");
  const placed = await lastPlaced();
  const line = new Line(placed);
  const already = line.sound.length;
  await line.answer();
  await until(() => (line.sound.length > already ? true : undefined), "The first words");
  await until(async () => ((await view(who)).calls[0]?.turns.length === 1 ? true : undefined), "The first words being kept");
  await until(async () => ((await noticePlayed(placed.sid)) === line.marksComeBack ? true : undefined), "The phone company saying that they were played");
  return Object.assign(line, { sid: placed.sid });
}

function later(): { readonly wait: Promise<void>; readonly go: () => void } {
  let go = () => undefined as void;
  const wait = new Promise<void>((resolve) => (go = resolve));
  return { wait, go: () => go() };
}

async function upload(who: Visitor, says: string) {
  phone.clipSays = says;
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(2_000).fill(3)]), "me.webm");
  const headers = { origin: cloud.address, "x-bluebox": "1", cookie: who.cookie };
  const response = await fetch(`${cloud.address}/api/cloud/voice`, { method: "POST", headers, body: form });
  return { status: response.status, error: ((await response.json()) as { readonly error?: string }).error ?? "" };
}

async function trial(path: string, address: string) {
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(2_000).fill(3)]), "me.webm");
  const headers = { origin: cloud.address, "x-bluebox": "1", "cf-connecting-ip": address };
  const response = await fetch(`${cloud.address}${path}`, { method: "POST", headers, body: form });
  return (await response.json()) as { readonly id?: string; readonly error?: string };
}

describe("Free time", () => {
  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A new person gets fifteen minutes of calls free, once"
  test("is not given again to somebody who deletes the account during a call, and the call ends and leaves no words", async () => {
    const ann = await enter("ann@example.com");
    const accountId = await idOf(ann);
    const line = await talking(ann);
    expect((await ann.ask("DELETE /api/cloud/account")).status).toBe(200);
    expect(phone.ended).toContain(line.sid);
    const again = await enter("ann@example.com");
    expect((await view(again)).freeSeconds).toBe(0);
    expect((await start(again)).error).toBe("NO_CALL_TIME");

    phone.lineSays.push("These words come too late.");
    line.talk();
    await until(() => (line.closed ? true : undefined), "The line closing after the account is gone");
    expect(await line.end("completed", 600)).toBe(204);
    expect(await line.recording()).toBe(204);
    expect(phone.unrecorded).toContain(recordingOf(line.sid));
    const kept = await cloud.env.DB.prepare(
      `SELECT (SELECT free_used FROM call_time WHERE account_id = ?1) AS used,
         (SELECT COUNT(*) FROM call_turns WHERE call_id IN (SELECT id FROM calls WHERE account_id = ?1)) AS turns,
         (SELECT COUNT(*) FROM calls WHERE account_id = ?1 AND (result <> '' OR task <> '' OR number <> '')) AS told`,
    )
      .bind(accountId)
      .first();
    expect(kept).toEqual({ used: 600, turns: 0, told: 0 });
    await run(forgetOldMarks(cloud.env.DB, (Math.floor(seconds() / 86_400) + 180) * 86_400));
    await cloud.env.DB.prepare("DELETE FROM call_time WHERE account_id = ?").bind(await idOf(again)).run();
    expect((await view(again)).freeSeconds).toBe(Plans.freeCallSeconds);
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A new person gets fifteen minutes of calls free, once"
  test("goes once to a mailbox, however its address is written, and comes back only when none of it was used", async () => {
    const first = await enter("b.ea+1@gmail.com");
    expect((await view(first)).freeSeconds).toBe(Plans.freeCallSeconds);
    for (const alias of ["bea@gmail.com", "bea+2@gmail.com", "be.a@googlemail.com"]) {
      const other = await enter(alias);
      expect((await view(other)).freeSeconds, alias).toBe(0);
      expect((await start(other)).error).toBe("NO_CALL_TIME");
    }
    expect((await view(await enter("b-ea@protonmail.com"))).freeSeconds).toBe(Plans.freeCallSeconds);
    for (const alias of ["bea@proton.me", "b_e.a+1@pm.me"]) expect((await view(await enter(alias))).freeSeconds, alias).toBe(0);
    expect((await view(await enter("bea@me.com"))).freeSeconds).toBe(Plans.freeCallSeconds);
    expect((await view(await enter("bea@icloud.com"))).freeSeconds).toBe(0);
    expect((await view(await enter("bea@example.com"))).freeSeconds).toBe(Plans.freeCallSeconds);
    await first.ask("DELETE /api/cloud/account");
    expect((await view(await enter("bea+3@gmail.com"))).freeSeconds).toBe(Plans.freeCallSeconds);
  });
});

// spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A hosted call is recorded only after it said so, and only its owner can listen"
test("An account that is deleted while Bluebox thinks of its next words gets no words and no report afterwards", async () => {
  const abe = await enter("abe@example.com");
  const accountId = await idOf(abe);
  const line = await talking(abe);
  const { wait, go } = later();
  phone.thinking = wait;
  const asked = phone.asked.length;
  phone.lineSays.push("Your table is booked for Abe.");
  phone.moves.push({ say: "Thank you, goodbye.", done: true, result: "A table for Abe is booked." });
  line.talk();
  await until(() => (phone.asked.length > asked ? true : undefined), "Bluebox thinking");
  expect((await abe.ask("DELETE /api/cloud/account")).status).toBe(200);
  go();
  await until(() => (line.closed ? true : undefined), "The line closing");
  expect(await line.end("completed", 30)).toBe(204);
  const kept = await cloud.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM call_turns WHERE call_id IN (SELECT id FROM calls WHERE account_id = ?1)) AS turns,
       (SELECT COUNT(*) FROM calls WHERE account_id = ?1 AND (result <> '' OR task <> '' OR number <> '')) AS told`,
  )
    .bind(accountId)
    .first();
  expect(kept).toEqual({ turns: 0, told: 0 });
});

describe("A call and the phone company", () => {
  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A call starts only when a minute of it is covered, one at a time, and ends when its time is used"
  test("a call keeps its carrier id when the caller's browser goes away, and hanging up early never frees the place or the seconds", async () => {
    const cara = await enter("cara@example.com");
    const accountId = await idOf(cara);
    const { wait, go } = later();
    phone.placing = wait;
    const before = phone.placed.length;
    const leaving = new AbortController();
    const asked = fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers: { origin: cloud.address, "x-bluebox": "1", cookie: cara.cookie },
      body: JSON.stringify({ to: newNumber(), task: TASK, voice: CLOUD_VOICES[0] }),
      signal: leaving.signal,
    }).catch(() => undefined);
    await until(() => (phone.placed.length > before ? true : undefined), "The call being placed");
    const placed = await lastPlaced();
    const [starting] = await callsOf(accountId);
    expect(starting).toMatchObject({ status: "starting", carrierId: null });
    leaving.abort();
    await asked;

    const line = new Line(placed);
    await line.answer();
    await until(() => (line.sound.length > 0 ? true : undefined), "The first words before the carrier answered");
    expect((await callsOf(accountId))[0]).toMatchObject({ status: "talking", carrierId: placed.sid });
    go();
    phone.placing = Promise.resolve();

    expect((await cara.ask("POST /api/cloud/calls/:id/end", undefined, { id: starting?.id ?? "" })).status).toBe(200);
    expect(phone.ended).toContain(placed.sid);
    expect((await start(cara)).error).toBe("CALL_RUNNING");
    expect(await line.end("completed", 240)).toBe(204);
    expect((await view(cara)).calls[0]).toMatchObject({ status: "done", seconds: 240, freeSeconds: 240, result: "You ended the call." });
  });

  test("a call that is hung up before the carrier answered is ended there as soon as its id is known", async () => {
    const dan = await enter("dan@example.com");
    const { wait, go } = later();
    phone.placing = wait;
    const before = phone.placed.length;
    const begun = start(dan);
    await until(() => (phone.placed.length > before ? true : undefined), "The call being placed");
    const { sid } = await lastPlaced();
    const id = (await view(dan)).calls[0]?.id ?? "";
    expect((await dan.ask("POST /api/cloud/calls/:id/end", undefined, { id })).status).toBe(200);
    expect((await start(dan)).error).toBe("CALL_RUNNING");
    expect(phone.ended).not.toContain(sid);
    go();
    phone.placing = Promise.resolve();
    expect((await begun).status).toBe(200);
    expect(phone.ended).toContain(sid);
    phone.lengths.set(sid, 0);
    await tidy();
    expect((await view(dan)).calls[0]).toMatchObject({ status: "done", charged: 0, result: "You ended the call." });
    expect((await view(dan)).freeSeconds).toBe(Plans.freeCallSeconds);
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / Free seconds cost nothing, and every other second of a call is paid"
  test("a call whose last message was lost is settled with the seconds the phone company counted", async () => {
    const eli = await enter("eli@example.com");
    const accountId = await pay(eli, "pi_eli");
    const line = await talking(eli);
    await older(Plans.longestCallSeconds + 700);
    await tidy();
    expect(phone.ended).toContain(line.sid);
    expect((await view(eli)).calls[0]?.status).toBe("talking");
    phone.lengths.set(line.sid, 1_000);
    const paid = left(await run(readWallet(cloud.env.DB, accountId))) + Plans.chargeMicros("CallSeconds", Plans.longestCallSeconds - Plans.freeCallSeconds);
    await tidy();
    expect((await view(eli)).calls[0]).toMatchObject({ status: "done", seconds: 1_000, freeSeconds: 900, charged: 150_000 });
    expect(left(await run(readWallet(cloud.env.DB, accountId)))).toBe(paid - 150_000);
    expect((await run(readWallet(cloud.env.DB, accountId))).holds).toEqual([]);
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / Free seconds cost nothing, and every other second of a call is paid"
  test("a call that ended without its length is not free, and waits until the phone company says it", async () => {
    const eva = await enter("eva@example.com");
    const line = await talking(eva);
    expect(await line.end("completed", null)).toBe(204);
    expect((await view(eva)).calls[0]?.status).toBe("talking");
    phone.lengths.set(line.sid, null);
    await cloud.env.DB.prepare("UPDATE calls SET ending = 1 WHERE status = 'talking'").run();
    await tidy();
    expect((await view(eva)).calls[0]?.status).toBe("talking");
    phone.lengths.set(line.sid, 70);
    await tidy();
    expect((await view(eva)).calls[0]).toMatchObject({ status: "done", seconds: 70, freeSeconds: 70 });
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A hosted call is recorded only after it said so, and only its owner can listen"
  test("keeps no recording when the other side hung up before the words about it were played to the end", async () => {
    const abby = await enter("abby@example.com");
    expect((await start(abby)).error).toBe("");
    const placed = await lastPlaced();
    const line = new Line(placed);
    line.marksComeBack = false;
    await line.answer();
    await until(() => (line.marks.includes("notice") ? true : undefined), "The mark after the first words");
    await until(async () => ((await view(abby)).calls[0]?.turns.length === 1 ? true : undefined), "The first words being kept");
    expect(await line.end("completed", 2)).toBe(204);
    expect(await line.recording()).toBe(204);
    expect((await view(abby)).calls[0]?.recorded).toBe(false);
    expect(phone.unrecorded).toContain(recordingOf(placed.sid));
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A hosted call is recorded only after it said so, and only its owner can listen"
  test("a message about a recording that comes twice does not delete the recording", async () => {
    const eve = await enter("eve@example.com");
    const line = await talking(eve);
    expect(await line.end("completed", 10)).toBe(204);
    expect(await line.recording()).toBe(204);
    expect(await line.recording()).toBe(204);
    expect(phone.unrecorded).not.toContain(recordingOf(line.sid));
    expect((await view(eve)).calls[0]?.recorded).toBe(true);
  });

  // spec/cloud/money.md, "Story: Pay first, then use / Money is set aside before the work and charged once, only when the work succeeds"
  test("money and the call are set aside together or not at all, and an old hold without a call goes back", async () => {
    const fay = await enter("fay@example.com");
    const accountId = await pay(fay, "pi_fay");
    await cloud.env.DB.prepare("UPDATE desk SET day_limit = ?").bind(Plans.chargeMicros("CallSeconds", 900) + FREE_DAY - 1).run();
    expect((await start(fay)).status).toBe(200);
    expect((await lastPlaced()).timeLimit).toBe(Plans.freeCallSeconds);
    expect((await run(readWallet(cloud.env.DB, accountId))).holds).toEqual([]);
    expect(await dayTotal()).toBe(FREE_DAY);
    expect(await new Line(await lastPlaced()).end("completed", 30)).toBe(204);

    const job = { accountId, projectId: "", service: "Calls", meter: "CallSeconds", mostUnits: 100 } as const;
    await cloud.env.DB.prepare("UPDATE desk SET day_limit = 50000000, day = 0, day_total = 0").run();
    await run(hold(cloud.env.DB, job, seconds() - 700));
    await tidy();
    expect((await run(readWallet(cloud.env.DB, accountId))).holds).toEqual([]);
  });
});

describe("The owner's day", () => {
  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / Every call counts in the owner's day, free or not, and an unanswered one gives all of it back"
  test("holds free calls too, keeps only what was used, and gets everything back from a call nobody answered", async () => {
    const [gus, hal] = [await enter("gus@example.com"), await enter("hal@example.com")];
    await cloud.env.DB.prepare("UPDATE desk SET day_limit = ?").bind(FREE_DAY).run();
    expect((await start(gus)).status).toBe(200);
    expect(await dayTotal()).toBe(FREE_DAY);
    expect((await start(hal)).error).toBe("HOUSE_LIMIT");
    expect((await view(hal)).calls).toEqual([]);
    expect((await view(hal)).freeSeconds).toBe(Plans.freeCallSeconds);
    expect(await new Line(await lastPlaced()).end("completed", 100)).toBe(204);
    expect(await dayTotal()).toBe(100 * COST);

    await cloud.env.DB.prepare("UPDATE desk SET day_limit = 50000000, day_total = 0").run();
    const accountId = await pay(hal, "pi_hal");
    await view(hal);
    await cloud.env.DB.prepare("UPDATE call_time SET free_left = 0 WHERE account_id = ?").bind(accountId).run();
    for (let tried = 0; tried < Plans.callsForNothingPerDay; tried += 1) {
      expect((await start(hal)).status).toBe(200);
      expect(await dayTotal()).toBe(Plans.chargeMicros("CallSeconds", Plans.longestCallSeconds));
      expect(await new Line(await lastPlaced()).end("no-answer", 0)).toBe(204);
      expect(await dayTotal()).toBe(0);
    }
    await cloud.env.DB.prepare("DELETE FROM tries WHERE what LIKE 'call-hour:%'").run();
    expect((await start(hal)).error).toBe("TOO_OFTEN");
  });

  // spec/cloud/desk.md, "Story: Stop everything with one switch / Everything starts closed, and stopping refuses all new work without touching the other switches"
  test("stopping everything ends every running call, a hold ends one account's, and the seconds are settled", async () => {
    const [ida, jon] = [await enter("ida@example.com"), await enter("jon@example.com")];
    const [first, second] = [await talking(ida), await talking(jon)];
    expect((await owner.ask("POST /api/cloud/desk/freeze", { email: "ida@example.com", frozen: true })).status).toBe(200);
    expect(phone.ended).toContain(first.sid);
    expect(phone.ended).not.toContain(second.sid);
    expect((await owner.ask("POST /api/cloud/desk/switch", { name: "stopped", on: true })).status).toBe(200);
    await until(() => (phone.ended.includes(second.sid) ? true : undefined), "The other call ending");
    expect(await second.end("completed", 40)).toBe(204);
    expect((await view(jon)).calls[0]).toMatchObject({ status: "done", freeSeconds: 40, result: "Bluebox was stopped, so the call was ended." });
    expect(await first.end("completed", 10)).toBe(204);
  });

  // spec/cloud/money.md, "Story: Pay first, then use / Daily limits, the customer's stop and the owner's freeze refuse new work at once"
  test("a hold or a stop that comes while a free call is being started still refuses it", async () => {
    const ivy = await enter("ivy@example.com");
    const accountId = await idOf(ivy);
    await view(ivy);
    const row = () =>
      saveTogether(cloud.env.DB, [
        cloud.env.DB.prepare(
          `INSERT INTO calls (id, account_id, project_id, number, task, voice, status, secret, created_at, free_held, house_day)
           VALUES ('call_late', ?, '', '+14155550000', 'late', 'x', 'starting', 's', 0, 60, ?)`,
        ).bind(accountId, Math.floor(seconds() / 86_400)),
      ]);
    for (const [on, off, why] of [["freeze", "unfreeze", "FROZEN"], ["stop", "resume", "STOPPED"]] as const) {
      await run(setWallet(cloud.env.DB, accountId, { type: on }, seconds()));
      expect(await codeOf(row())).toBe(why);
      await run(setWallet(cloud.env.DB, accountId, { type: off }, seconds()));
    }
    expect((await view(ivy)).calls).toEqual([]);
  });

  // spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up / A visitor's copy needs the same recorded yes, and there are only so many a day"
  test("counts a voice trial, and stopping everything or twenty answers ends it", async () => {
    phone.clipSays = CLOUD_VOICE_SCRIPT;
    const cost = Plans.demoDayMicros(Plans.demoSeconds);
    await cloud.env.DB.prepare("UPDATE desk SET day_limit = ?").bind(cost).run();
    const { id = "" } = await trial("/api/cloud/demo", "192.0.2.1");
    expect(await dayTotal()).toBe(cost);
    const copied = phone.copied.length;
    expect((await trial("/api/cloud/demo", "192.0.2.2")).error).toBe("HOUSE_LIMIT");
    expect(phone.copied).toHaveLength(copied);
    await cloud.env.DB.prepare("UPDATE desk SET stopped = 1").run();
    expect((await trial(`/api/cloud/demo/${id}/say`, "192.0.2.1")).error).toBe("STOPPED");
    await cloud.env.DB.prepare("UPDATE desk SET stopped = 0").run();
    await cloud.env.DB.prepare("UPDATE voice_demos SET answers = ? WHERE id = ?").bind(Plans.demoAnswers - 1, id).run();
    const answers = await Promise.all([1, 2, 3].map(() => trial(`/api/cloud/demo/${id}/say`, "192.0.2.1")));
    expect(answers.filter(({ error }) => error === undefined)).toHaveLength(1);
  });
});

// spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up / A visitor's copy needs the same recorded yes, and there are only so many a day"
describe("Voice trials", () => {
  test("from many homes of one network are counted together, and the owner is told when the day's are used up", async () => {
    phone.clipSays = CLOUD_VOICE_SCRIPT;
    const tried = [];
    for (let i = 0; i < 16; i += 1) tried.push((await trial("/api/cloud/demo", `2001:db8:9:${i.toString(16)}00::1`)).error ?? "");
    expect(tried).toEqual([...Array.from({ length: 5 * Plans.demosPerVisitorEachDay }, () => ""), "TOO_OFTEN"]);
    const told = () => cloud.env.DB.prepare("SELECT what FROM attention WHERE id LIKE 'demos-%'").first<{ readonly what: string }>();
    expect(await told()).toBeNull();
    await cloud.env.DB.prepare("UPDATE tries SET count = ? WHERE what LIKE 'demo-day:%'").bind(Plans.demosPerDay).run();
    expect((await trial("/api/cloud/demo", "192.0.2.77")).error).toBe("TOO_OFTEN");
    expect((await told())?.what).toContain("Visitors used up the voice trials of the day");
  });

  test("begin only while sign-ups are open too, and one that began goes on when they close", async () => {
    phone.clipSays = CLOUD_VOICE_SCRIPT;
    const { id = "" } = await trial("/api/cloud/demo", "192.0.2.90");
    await cloud.env.DB.prepare("UPDATE desk SET signups_open = 0").run();
    const [copied, spent] = [phone.copied.length, await dayTotal()];
    expect((await trial("/api/cloud/demo", "192.0.2.91")).error).toBe("NOT_OPEN");
    expect(phone.copied).toHaveLength(copied);
    expect(await dayTotal()).toBe(spent);
    expect((await trial(`/api/cloud/demo/${id}/say`, "192.0.2.90")).error).toBeUndefined();
  });

  test("that say no yes run into their own limit, and signing in with a code still works from there", async () => {
    phone.clipSays = "No.";
    for (let i = 0; i < 20; i += 1) expect((await trial("/api/cloud/demo", "192.0.2.78")).error).toBe("NO_CONSENT");
    expect((await trial("/api/cloud/demo", "192.0.2.78")).error).toBe("TOO_OFTEN");
    const neighbour = new Visitor(cloud, "192.0.2.78", cloud.address);
    expect((await neighbour.enter(mail, "neighbour@example.com")).email).toBe("neighbour@example.com");
  });
});

describe("Ringing", () => {
  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / Nobody is rung over and over"
  test("one number is rung five times a day by one account and twenty by all, and an account starts ten calls an hour", async () => {
    const target = newNumber();
    const ring = async (who: Visitor, to: string) => {
      const { error } = await start(who, to);
      if (error === "") expect(await new Line(await lastPlaced()).end("completed", 1)).toBe(204);
      return error;
    };
    const callers = await Promise.all(["kim", "lea", "max", "ned", "oda"].map((name) => enter(`${name}@example.com`)));
    for (const who of callers.slice(0, 4)) {
      for (let rung = 0; rung < Plans.callsToOneNumberPerDay; rung += 1) expect(await ring(who, target)).toBe("");
      if (who === callers[0]) expect(await ring(who, target)).toBe("TOO_OFTEN");
    }
    const placed = phone.placed.length;
    const [kim, , , , oda] = callers;
    if (kim === undefined || oda === undefined) throw new Error("Nobody calls");
    expect(await ring(oda, target)).toBe("TOO_OFTEN");
    expect(phone.placed).toHaveLength(placed);
    expect(await ring(oda, newNumber())).toBe("");
    for (let rung = Plans.callsToOneNumberPerDay; rung < Plans.callsPerHour; rung += 1) expect(await ring(kim, newNumber())).toBe("");
    expect(await ring(kim, newNumber())).toBe("TOO_OFTEN");
  });

  test("somebody who deletes the account and comes back goes on with the same counts", async () => {
    const [target, address] = [newNumber(), "p.am@gmail.com"];
    for (let rung = 0; rung < Plans.callsToOneNumberPerDay; rung += 1) {
      const pam = await enter(address);
      expect((await start(pam, target)).error).toBe("");
      expect(await new Line(await lastPlaced()).end("no-answer", 0)).toBe(204);
      expect((await pam.ask("DELETE /api/cloud/account")).status).toBe(200);
    }
    await cloud.env.DB.prepare("DELETE FROM tries WHERE what LIKE 'code-%'").run();
    const back = await enter("pam+1@gmail.com");
    expect((await start(back, target)).error).toBe("TOO_OFTEN");
    for (let rung = Plans.callsToOneNumberPerDay; rung < Plans.callsForNothingPerDay; rung += 1) {
      expect((await start(back)).error).toBe("");
      expect(await new Line(await lastPlaced()).end("no-answer", 0)).toBe(204);
    }
    await cloud.env.DB.prepare("DELETE FROM tries WHERE what LIKE 'call-hour:%'").run();
    expect((await start(back)).error).toBe("TOO_OFTEN");
  });

  test("an account starts thirty calls a day", async () => {
    const pat = await enter("pat@example.com");
    for (let rung = 0; rung < Plans.callsPerDay; rung += 1) {
      await cloud.env.DB.prepare("DELETE FROM tries WHERE what LIKE 'call-hour:%'").run();
      expect((await start(pat)).error).toBe("");
      expect(await new Line(await lastPlaced()).end("completed", 1)).toBe(204);
    }
    await cloud.env.DB.prepare("DELETE FROM tries WHERE what LIKE 'call-hour:%'").run();
    expect((await start(pat)).error).toBe("TOO_OFTEN");
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A hosted call goes only to an ordinary number in the United States or Canada"
  test("numbers that follow a person or belong to a special service are not ordinary", () => {
    for (const area of ["500", "521", "532", "533", "538", "550", "588", "589", "600", "700", "710", "900"]) expect(readNumber(`${area} 555 0134`).kind, area).toBe("PremiumNumber");
    for (const area of ["212", "416", "530", "567", "605", "701", "800", "888"]) expect(readNumber(`${area} 555 0134`).kind, area).toBe("OrdinaryNumber");
  });
});

describe("A call that goes wrong", () => {
  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A call that breaks on our side costs nothing and uses no free time"
  test("costs nothing when we fail after somebody answered, and the day still keeps what it cost us", async () => {
    const pia = await enter("pia@example.com");
    const accountId = await pay(pia, "pi_pia");
    const paid = left(await run(readWallet(cloud.env.DB, accountId)));
    const line = await talking(pia);
    phone.brainWorks = false;
    phone.lineSays.push("Hello, who is this?");
    line.talk();
    await until(() => (line.closed ? true : undefined), "Bluebox hanging up");
    phone.brainWorks = true;
    expect(phone.ended).toContain(line.sid);
    expect(await line.end("completed", 1_000)).toBe(204);
    const after = await view(pia);
    expect(after.calls[0]).toMatchObject({ status: "failed", seconds: 1_000, freeSeconds: 0, charged: 0, result: "The call ended early because something went wrong on our side." });
    expect(after.freeSeconds).toBe(Plans.freeCallSeconds);
    expect(left(await run(readWallet(cloud.env.DB, accountId)))).toBe(paid);
    expect(await dayTotal()).toBe(1_000 * COST);
  });

  test("is paid when the task itself makes the model stop, say nothing or never end, so nobody can choose a free call", async () => {
    const pru = await enter("pru@example.com");
    const cases = [
      { stops: "end_turn", moves: [{ say: " ", done: true, result: "It is done." }], result: "It is done." },
      { stops: "refusal", moves: [], result: "Bluebox could not go on with this task, so it said goodbye." },
      { stops: "max_tokens", moves: [], result: "Bluebox could not go on with this task, so it said goodbye." },
    ];
    for (const { stops, moves, result } of cases) {
      const line = await talking(pru);
      phone.moves.push(...moves);
      phone.brainStops = stops;
      phone.lineSays.push("Hello?");
      line.talk();
      await until(() => (line.closed ? true : undefined), `Bluebox hanging up after ${stops}`);
      phone.brainStops = "end_turn";
      expect(await line.end("completed", 100)).toBe(204);
      expect((await view(pru)).calls[0], stops).toMatchObject({ status: "done", freeSeconds: 100, result });
    }
  });

  test("hangs up after the goodbye although the phone company never says that it was played", async () => {
    const rex = await enter("rex@example.com");
    const line = await talking(rex);
    line.marksComeBack = false;
    phone.moves.push({ say: "Goodbye.", done: true, result: "Done." });
    phone.lineSays.push("Bye.");
    line.talk();
    await until(() => (line.marks.includes("bye") ? true : undefined), "The goodbye");
    line.hum(100);
    expect(phone.ended).not.toContain(line.sid);
    line.hum(700);
    await until(() => (line.closed ? true : undefined), "Bluebox hanging up");
    expect(phone.ended).toContain(line.sid);
    expect(await line.end("completed", 20)).toBe(204);
  });

  test("hangs up when the database fails in the middle of a call, instead of staying silent and counting on", async () => {
    const quin = await enter("quin@example.com");
    const line = await talking(quin);
    await cloud.env.DB.prepare("ALTER TABLE call_turns RENAME TO call_turns_gone").run();
    try {
      phone.lineSays.push("Hello?");
      line.talk();
      await until(() => (line.closed ? true : undefined), "Bluebox hanging up");
    } finally {
      await cloud.env.DB.prepare("ALTER TABLE call_turns_gone RENAME TO call_turns").run();
    }
    expect(phone.ended).toContain(line.sid);
    expect(await line.end("completed", 50)).toBe(204);
    expect((await view(quin)).calls[0]).toMatchObject({ status: "failed", freeSeconds: 0, charged: 0 });
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A call starts only when a minute of it is covered, one at a time, and ends when its time is used"
  test("ends after two minutes in which nobody made a sound", async () => {
    const rae = await enter("rae@example.com");
    const line = await talking(rae);
    line.hum(Plans.quietSecondsAllowed * 50 - 100);
    expect(line.closed).toBe(false);
    line.hum(200);
    await until(() => (line.closed ? true : undefined), "Bluebox hanging up", 1_200);
    expect(phone.ended).toContain(line.sid);
    expect(await line.end("completed", 125)).toBe(204);
    expect((await view(rae)).calls[0]?.result).toBe("Nobody said anything for two minutes, so Bluebox hung up.");
  });

  test("a second connection, one without the secret and one for no call cannot touch the call", async () => {
    const sam = await enter("sam@example.com");
    const line = await talking(sam);
    const placed = await lastPlaced();
    const upgrade = { upgrade: "websocket" };
    expect((await cloud.fetch("/carrier/stream/call_unknown", { headers: upgrade })).status).toBe(404);
    expect((await cloud.fetch(new URL(placed.stream).pathname, { headers: upgrade })).status).toBe(404);
    expect(await line.end("completed", 5)).toBe(204);

    expect((await start(sam)).error).toBe("");
    const next = await lastPlaced();
    const [real, silent, wrong] = [new Line(next), new Line(next), new Line(next)];
    await wrong.answer("not-the-secret");
    await until(() => (wrong.closed ? true : undefined), "The wrong line closing");
    await real.answer();
    await until(() => (real.sound.length > 0 ? true : undefined), "The first words on the real line");
    const heard = phone.heard.length;
    silent.talk();
    phone.lineSays.push("We are open.");
    phone.moves.push({ say: "Thank you.", done: true, result: "They are open." });
    real.talk();
    await until(() => (real.marks.includes("bye") ? true : undefined), "The goodbye on the real line");
    expect(phone.heard.length).toBe(heard + 1);
    expect(silent.sound).toEqual([]);
    await until(() => (silent.closed ? true : undefined), "The line that never said who it was closing", 1_200);
    expect(await real.end("completed", 5)).toBe(204);
  });
});

describe("A copied voice", () => {
  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free / A hosted copy of a voice needs its owner's recorded yes, and speaks only for its owner"
  test("needs a recording that begins with the yes and holds nobody else's words, and what was heard is kept as proof", async () => {
    const tom = await enter("tom@example.com");
    const others = "Good evening, this is a famous person speaking about something else entirely.";
    const [russian, chinese] = ["Добрый вечер, с вами говорит известный человек.", "大家晚上好我是一位名人"];
    for (const said of [`I never said ${CLOUD_VOICE_CONSENT}`, `${others} ${CLOUD_VOICE_CONSENT}`, `${CLOUD_VOICE_CONSENT} ${others}`, `${russian} ${CLOUD_VOICE_CONSENT}`, `${CLOUD_VOICE_CONSENT} ${russian}`, `${CLOUD_VOICE_CONSENT} ${chinese}`]) {
      expect(await upload(tom, said), said).toEqual({ status: 400, error: "NO_CONSENT" });
    }
    const heard = CLOUD_VOICE_SCRIPT.replace("Bluebox", "Blue Box").replace("table for two", "table, um, for 2");
    expect((await upload(tom, heard)).status).toBe(200);
    const proof = await cloud.env.DB.prepare("SELECT said, clip_mark AS mark FROM voice_copies WHERE account_id = ?").bind(await idOf(tom)).first<{ readonly said: string; readonly mark: string }>();
    expect(proof?.said).toBe(heard);
    expect(proof?.mark).toMatch(/^[0-9a-f]{64}$/);
  });

  test("is made once from two recordings sent at once, and one that was not wanted any more is deleted at the voice company", async () => {
    const uma = await enter("uma@example.com");
    const { wait, go } = later();
    phone.copying = wait;
    const before = phone.copied.length;
    const both = [upload(uma, CLOUD_VOICE_SCRIPT), upload(uma, CLOUD_VOICE_SCRIPT)];
    expect((await Promise.race(both)).error).toBe("BAD_REQUEST");
    await until(() => (phone.copied.length > before ? true : undefined), "The copy being made");
    expect((await uma.ask("DELETE /api/cloud/account")).status).toBe(200);
    phone.voiceShopWorks = false;
    go();
    phone.copying = Promise.resolve();
    await Promise.all(both);
    expect(phone.copied).toHaveLength(before + 1);
    const id = `voice_${String(phone.copied.length)}`;
    expect(phone.dropped).not.toContain(id);
    phone.voiceShopWorks = true;
    await tidy();
    expect(phone.dropped).toContain(id);
    expect(await cloud.env.DB.prepare("SELECT COUNT(*) AS waiting FROM leftovers").first()).toEqual({ waiting: 0 });
  });

  test("that was made although the answer was lost is found by its name and deleted, and a new one stays", async () => {
    const una = await enter("una@example.com");
    phone.copyAnswerIsLost = true;
    expect((await upload(una, CLOUD_VOICE_SCRIPT)).error).toBe("PROVIDER_FAILED");
    phone.clipSays = CLOUD_VOICE_SCRIPT;
    expect((await trial("/api/cloud/demo", "192.0.2.9")).error).toBe("PROVIDER_FAILED");
    phone.copyAnswerIsLost = false;
    const made = phone.copied.length;
    const lost = [`voice_${String(made - 1)}`, `voice_${String(made)}`];
    expect((await upload(una, CLOUD_VOICE_SCRIPT)).status).toBe(200);
    await tidy();
    expect(phone.dropped).not.toContain(lost[0]);
    await cloud.env.DB.prepare("UPDATE leftovers SET since = since - 700").run();
    await tidy();
    expect(phone.dropped).toEqual(expect.arrayContaining(lost));
    expect(phone.dropped).not.toContain(`voice_${String(made + 1)}`);
    expect(await cloud.env.DB.prepare("SELECT COUNT(*) AS waiting FROM leftovers").first()).toEqual({ waiting: 0 });
  });

  test("deleting the voice during a call ends that call, which is settled like any other", async () => {
    const vic = await enter("vic@example.com");
    expect((await upload(vic, CLOUD_VOICE_SCRIPT)).status).toBe(200);
    const line = await talking(vic, newNumber(), CLOUD_OWN_VOICE);
    expect((await vic.ask("DELETE /api/cloud/voice")).status).toBe(200);
    expect(phone.ended).toContain(line.sid);
    expect(await line.end("completed", 300)).toBe(204);
    expect((await view(vic)).calls[0]).toMatchObject({ status: "done", freeSeconds: 300 });
  });
});
