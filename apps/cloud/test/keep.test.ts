// spec/cloud/keep.md, "Story: Let it go on before my minutes run out"; spec/cloud/money.md, "Story: Buy a plan or a top-up and get exactly that / Each payment is answered with a letter that reads Bluebox"
import { sha256Hex } from "@bluebox/core";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { whatOwnerWasTold } from "../src/money/attention.vibe";
import { addMore } from "../src/money/keep.vibe";
import { settlePayment } from "../src/money/payments.vibe";
import { finish, hold, setWallet, type Job } from "../src/money/wallet.vibe";
import { OWNER_EMAIL, codeOf, run } from "./cloud.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { moneyLeft, openShop, sessionOf, tell, tellAll, visitor, wallet, type Shop, type Visitor } from "./shop.ts";

const STEP = 10_000_000;
const ONE_DOLLAR = 1_000_000;
const PLAN_MONEY = 9_990_000;
const HOUR = 3_600;
const DAY = 24 * HOUR;

let shop: Shop;
let mail: FakeMail;

beforeAll(async () => {
  mail = await startMail();
  shop = await openShop({ CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com", CLOUD_SUPPORT_EMAIL: "help@example.com" });
  await visitor(shop.cloud, "owner", OWNER_EMAIL);
}, 60_000);

beforeEach(async () => {
  shop.stripe.card = "pays";
  mail.refuse(false);
  await shop.cloud.env.DB.batch(["UPDATE desk SET stopped = 0, day_limit = 1000000000", "DELETE FROM tries"].map((each) => shop.cloud.env.DB.prepare(each)));
});

afterAll(async () => {
  await shop.close();
  await mail.close();
});

const now = () => Math.floor(Date.now() / 1000);
const bills = () => shop.stripe.all("invoice").filter(({ billing_reason: reason }) => reason === "manual");
const lettersTo = (person: Visitor) => mail.letters.filter(({ to }) => to === `${person.id.slice(4)}@example.com`);
const more = (person: Visitor, at = now()) => codeOf(addMore(shop.cloud.env, person.id, at));
const going = async (person: Visitor) => (await wallet(person)).keepGoing;
const ask = (person: Visitor, on: boolean, limit = 3 * STEP) => person.refusal("POST /api/cloud/wallet/keep-going", { on, limit });

async function spend(person: Visitor, micros: number): Promise<void> {
  const db = shop.cloud.env.DB;
  const job: Job = { accountId: person.id, projectId: "prj_1", service: "Speaking", meter: "SpokenLetters", mostUnits: micros / 100 };
  await run(finish(db, await run(hold(db, job, now())), job.mostUnits, now()));
}

async function customer(name: string, left = ONE_DOLLAR): Promise<Visitor> {
  const person = await visitor(shop.cloud, name);
  const { url } = await person.ask("POST /api/cloud/checkout", { item: "Bluebox" });
  await tellAll(shop, shop.stripe.pay(sessionOf(url)).messages);
  if (left < PLAN_MONEY) await spend(person, PLAN_MONEY - left);
  return person;
}

async function theClock(): Promise<void> {
  expect((await shop.cloud.server.getWorker().scheduled({ cron: "*/5 * * * *" })).outcome).toBe("ok");
}

// spec/cloud/money.md, "Story: Pay first, then use / Who leaves in the first week reads that unused money comes back"
test("the page for leaving knows until when unused money comes back: seven days after the first payment, and only when some is left", async () => {
  const nobody = await visitor(shop.cloud, "nia");
  expect((await wallet(nobody)).moneyBackUntil).toBeNull();
  const ann = await customer("anja", 2 * ONE_DOLLAR);
  const today = Math.floor(now() / DAY);
  expect((await wallet(ann)).moneyBackUntil).toBe((today + 7) * DAY);
  const setFirstDay = (day: number) => shop.cloud.env.DB.prepare("UPDATE wallets SET state = json_set(state, '$.firstDay', ?) WHERE account_id = ?").bind(day, ann.id).run();
  await setFirstDay(today - 6);
  expect((await wallet(ann)).moneyBackUntil).toBe((today + 1) * DAY);
  await setFirstDay(today - 7);
  expect((await wallet(ann)).moneyBackUntil).toBeNull();
  await setFirstDay(today);
  await spend(ann, 2 * ONE_DOLLAR);
  expect((await wallet(ann)).moneyBackUntil).toBeNull();
});

describe("Keep going when I run out", () => {
  test("is off at the start, needs the open plan, and takes a limit from $10 to $200", async () => {
    const nobody = await visitor(shop.cloud, "nobody");
    expect(await ask(nobody, true)).toBe("NO_PLAN");
    const ann = await customer("ann");
    expect(await going(ann)).toEqual({ isOn: false, limit: 30_000_000, addedThisMonth: 0, problem: null });
    expect(await more(ann)).toBe("done");
    expect([await moneyLeft(shop.cloud, ann.id), bills()]).toEqual([ONE_DOLLAR, []]);
    for (const limit of [0, 9_999_999, 200_000_001, 1.5, "30", null]) {
      expect(await ann.refusal("POST /api/cloud/wallet/keep-going", { on: true, limit }), String(limit)).toBe("BAD_REQUEST");
    }
    expect(await ask(ann, true, 2 * STEP)).toBe("done");
    expect(await ask(ann, true, 2 * STEP)).toBe("done");
    expect(await ask(ann, true, 4 * STEP)).toBe("done");
    expect(await going(ann)).toMatchObject({ isOn: true, limit: 4 * STEP });
    expect(await ask(ann, false)).toBe("done");
    expect(await ask(ann, false)).toBe("done");
    expect(await going(ann)).toMatchObject({ isOn: false, limit: 4 * STEP });
  });

  // spec/cloud/keep.md, "Story: Let it go on before my minutes run out / Money is added only when it is nearly gone, when it is of use today, and while the plan goes on"
  test("adds $10 once when little is left, also when many jobs ask at once, and a letter says so", async () => {
    const { cloud, stripe } = shop;
    const ben = await customer("ben", 1_050_000);
    await ask(ben, true);
    expect([await more(ben), await moneyLeft(cloud, ben.id)]).toEqual(["done", 1_050_000]);
    await spend(ben, 100);
    const before = bills().length;
    expect(new Set(await Promise.all(Array.from({ length: 5 }, () => more(ben))))).toEqual(new Set(["done"]));
    expect([await moneyLeft(cloud, ben.id), bills().length - before]).toEqual([1_049_900 + STEP, 1]);
    expect(bills()[0]).toMatchObject({ status: "paid", total: 1_000, statement_descriptor: "BLUEBOX" });
    expect(await going(ben)).toEqual({ isOn: true, limit: 30_000_000, addedThisMonth: STEP, problem: null });

    const payment = stripe.all("payment_intent")[0];
    await tell(shop, stripe.message("payment_intent.succeeded", payment ?? stripe.get("")));
    await tell(shop, stripe.message("invoice.paid", bills()[0] ?? stripe.get("")));
    expect([await moneyLeft(cloud, ben.id), (await going(ben)).addedThisMonth]).toEqual([1_049_900 + STEP, STEP]);
    await theClock();
    await expect.poll(() => lettersTo(ben).map(({ subject }) => subject)).toEqual(["Your Bluebox receipt, $9.99", "Bluebox added $10"]);
    const [receipt = "", added = ""] = lettersTo(ben).map(({ text }) => text);
    for (const line of ["You paid $9.99 to Bluebox on ", "For: one month of Bluebox, until ", "Your card bill says: BLUEBOX", "Left to spend now: $9.99", "/billing", "help@example.com"]) expect(receipt).toContain(line);
    for (const line of ["This month it has added $10 of at most $30.", "You paid $10.00 to Bluebox on ", "switch it off", "Left to spend now: $11.04"]) expect(added).toContain(line);
  });

  test("never passes the limit of the month, says once that it is reached, and starts again with the next month", async () => {
    const { cloud } = shop;
    const cat = await customer("cat");
    await cloud.env.DB.prepare("UPDATE wallets SET state = json_set(state, '$.firstDay', 1) WHERE account_id = ?").bind(cat.id).run();
    await ask(cat, true, 2 * STEP + 1);
    for (const turn of [1, 2]) {
      await more(cat);
      expect((await going(cat)).addedThisMonth, String(turn)).toBe(turn * STEP);
      if (turn === 1) await spend(cat, STEP);
    }
    await cloud.env.DB.prepare("UPDATE wallets SET state = json_set(state, '$.used', json_extract(state, '$.used') + ?, '$.dayTotal', 0) WHERE account_id = ?").bind(STEP, cat.id).run();
    expect(await moneyLeft(cloud, cat.id)).toBe(ONE_DOLLAR);
    const before = bills().length;
    for (let turn = 0; turn < 3; turn += 1) await more(cat);
    expect([await moneyLeft(cloud, cat.id), bills().length]).toEqual([ONE_DOLLAR, before]);
    await theClock();
    await expect.poll(() => lettersTo(cat).filter(({ subject }) => subject === "Your limit for this month is reached")).toHaveLength(1);

    await cloud.env.DB.prepare("UPDATE keep_going SET month = month - 1 WHERE account_id = ?").bind(cat.id).run();
    expect((await going(cat)).addedThisMonth).toBe(0);
    await more(cat);
    expect([await moneyLeft(cloud, cat.id), (await going(cat)).addedThisMonth]).toEqual([ONE_DOLLAR + STEP, STEP]);
  });

  test("adds nothing when it would be of no use: work stopped, no room today, cancelled, a dispute", async () => {
    const { cloud, stripe } = shop;
    const { DB: db } = cloud.env;
    const dan = await customer("dan");
    await ask(dan, true);
    const before = bills().length;
    const nothing = async (what: string) => {
      await more(dan);
      expect(bills().length, what).toBe(before);
    };
    await dan.ask("POST /api/cloud/wallet/stopped", { stopped: true });
    await nothing("stopped by the person");
    await dan.ask("POST /api/cloud/wallet/stopped", { stopped: false });
    await db.prepare("UPDATE desk SET stopped = 1").run();
    await nothing("stopped by the owner");
    await db.prepare("UPDATE desk SET stopped = 0").run();
    await dan.ask("POST /api/cloud/wallet/day-limit", { micros: 9_000_000 });
    await nothing("no room today");
    await dan.ask("POST /api/cloud/wallet/day-limit", { micros: 25_000_000 });
    await db.prepare("UPDATE plans SET ending = 1 WHERE account_id = ?").bind(dan.id).run();
    await nothing("cancelled");
    await db.prepare("UPDATE plans SET ending = 0, paid_until = ? WHERE account_id = ?").bind(now() - 60, dan.id).run();
    await nothing("not paid for this month");
    await db.prepare("UPDATE plans SET paid_until = 4000000000 WHERE account_id = ?").bind(dan.id).run();
    const price = stripe.get("price_topup10");
    stripe.change("price_topup10", { unit_amount: 2_000 });
    await nothing("another price at Stripe");
    const told = () => run(whatOwnerWasTold(db, "TopUp10:price"));
    expect(await told()).toBe("waiting");
    stripe.change("price_topup10", price);
    const paid = stripe.all("payment_intent").find(({ customer: of }) => of === stripe.all("subscription")[0]?.customer);
    await tellAll(shop, stripe.dispute(paid?.id ?? ""));
    await nothing("a dispute");
    await tell(shop, stripe.decide(paid?.id ?? "", "won"));
    await more(dan);
    expect(bills().length).toBe(before + 1);
    expect(await told()).toBe("settled");
  });

  test.each([
    ["says no", "CardSaidNo", "Your card said no. Nothing was charged."],
    ["asks for the person", "NeedsYou", "Your bank wants you to confirm the payment yourself"],
  ] as const)("a card that %s adds nothing, switches it off, takes the bill back and is not asked again", async (feels, problem, says) => {
    const { cloud, stripe } = shop;
    const person = await customer(feels === "says no" ? "eve" : "eva");
    await ask(person, true);
    stripe.card = feels;
    expect([await more(person), await moneyLeft(cloud, person.id)]).toEqual(["done", ONE_DOLLAR]);
    expect(await going(person)).toEqual({ isOn: false, limit: 30_000_000, addedThisMonth: 0, problem });
    expect(bills()[0]?.status).toBe("void");
    const asked = stripe.calls.length;
    await more(person);
    expect(stripe.calls).toHaveLength(asked);
    await theClock();
    await expect.poll(() => lettersTo(person).at(-1)).toMatchObject({ subject: "Bluebox could not add $10", text: expect.stringContaining(says) as string });
    stripe.card = "pays";
    await ask(person, true);
    expect((await going(person)).problem).toBeNull();
    await more(person);
    expect(await moneyLeft(cloud, person.id)).toBe(ONE_DOLLAR + STEP);
  });

  test("without a card it says so and makes no bill, and the card of the account is taken when the plan has none of its own", async () => {
    const { cloud, stripe } = shop;
    const fay = await customer("fay");
    await ask(fay, true);
    const plan = stripe.all("subscription")[0];
    stripe.change(plan?.id ?? "", { default_payment_method: null });
    const before = bills().length;
    await more(fay);
    expect([await going(fay), bills().length]).toMatchObject([{ isOn: false, problem: "NoCard" }, before]);
    stripe.change(String(plan?.customer), { invoice_settings: { default_payment_method: "pm_of_the_account" } });
    await ask(fay, true);
    await more(fay);
    expect([await moneyLeft(cloud, fay.id), bills()[0]]).toMatchObject([ONE_DOLLAR + STEP, { default_payment_method: "pm_of_the_account" }]);
  });

  // spec/cloud/keep.md, "Story: Let it go on before my minutes run out / What broke off in the middle is finished later, and nobody pays twice"
  test("switched off in the middle, the bill is taken back when it is not paid yet, and counts when it is", async () => {
    const { cloud, stripe } = shop;
    const gus = await customer("gus");
    await ask(gus, true);
    for (const [route, left] of [
      ["POST /v1/invoices/:id/finalize", ONE_DOLLAR],
      ["POST /v1/invoices/:id/pay", ONE_DOLLAR + STEP],
    ] as const) {
      const slow = stripe.keepWaiting(route);
      const adding = more(gus);
      await slow.asked;
      expect(await ask(gus, false)).toBe("done");
      slow.answer();
      expect(await adding).toBe("done");
      expect([await moneyLeft(cloud, gus.id), bills()[0]?.status], route).toEqual([left, left === ONE_DOLLAR ? "void" : "paid"]);
      expect(await going(gus)).toMatchObject({ isOn: false, addedThisMonth: left - ONE_DOLLAR, problem: null });
      await ask(gus, true);
    }
  });

  test("finishes what broke off at any step, and pays once", async () => {
    const { cloud, stripe } = shop;
    for (const [index, route] of ["POST /v1/invoices", "POST /v1/invoiceitems", "POST /v1/invoices/:id/finalize", "POST /v1/invoices/:id/pay", "GET /v1/invoice_payments"].entries()) {
      const person = await customer(`hal${String(index)}`);
      await ask(person, true);
      const before = bills().length;
      stripe.cutAfter = route;
      expect(await more(person), route).toBe("STRIPE_SILENT");
      expect(await more(person), route).toBe("done");
      expect((await going(person)).addedThisMonth).toBe(STEP);
      if (route === "POST /v1/invoices/:id/pay") {
        const payment = stripe.all("payment_intent")[0]?.id ?? "";
        await run(settlePayment(cloud.env, payment, now()));
        expect(await moneyLeft(cloud, person.id)).toBe(ONE_DOLLAR + STEP);
      }
      await cloud.env.DB.prepare("UPDATE keep_going SET asked_at = asked_at - 121 WHERE asked > 0").run();
      await theClock();
      await theClock();
      expect([await moneyLeft(cloud, person.id), bills().length - before], route).toEqual([ONE_DOLLAR + STEP, 1]);
      expect(await going(person)).toMatchObject({ isOn: true, addedThisMonth: STEP });
    }
  }, 60_000);

  test.each([
    ["the account is on hold", (person: Visitor) => run(setWallet(shop.cloud.env.DB, person.id, { type: "freeze" }, now()))],
    ["the person stopped the work", (person: Visitor) => person.ask("POST /api/cloud/wallet/stopped", { stopped: true })],
    ["the owner stopped everything", () => shop.cloud.env.DB.prepare("UPDATE desk SET stopped = 1").run()],
    ["the plan was cancelled", (person: Visitor) => shop.cloud.env.DB.prepare("UPDATE plans SET ending = 1 WHERE account_id = ?").bind(person.id).run()],
    ["the plan is over after a refund", (person: Visitor) => shop.cloud.env.DB.prepare("UPDATE plans SET paid_until = 1, ending = 1 WHERE account_id = ?").bind(person.id).run()],
    ["the limit of the month is lower", (person: Visitor) => shop.cloud.env.DB.prepare("UPDATE keep_going SET added = month_limit WHERE account_id = ?").bind(person.id).run()],
  ] as const)("what broke off is not charged hours later when %s: the bill is taken back", async (what, change) => {
    const { cloud, stripe } = shop;
    const person = await customer(`late${what.replaceAll(" ", "")}`);
    await ask(person, true);
    stripe.cutAfter = "POST /v1/invoices";
    expect(await more(person)).toBe("STRIPE_SILENT");
    await change(person);
    await cloud.env.DB.prepare("UPDATE keep_going SET asked_at = asked_at - ? WHERE asked > 0").bind(5 * HOUR).run();
    await theClock();
    await theClock();
    expect([await moneyLeft(cloud, person.id), bills()[0]?.status]).toEqual([ONE_DOLLAR, "void"]);
    const row = await cloud.env.DB.prepare("SELECT is_on AS isOn, asked FROM keep_going WHERE account_id = ?").bind(person.id).first();
    expect(row).toEqual({ isOn: 1, asked: 0 });
  });

  test("gives up after 20 hours without an answer, takes the bill back and tells the owner", async () => {
    const { cloud, stripe } = shop;
    const ida = await customer("ida");
    await ask(ida, true);
    stripe.cutAfter = "POST /v1/invoices/:id/finalize";
    expect(await more(ida)).toBe("STRIPE_SILENT");
    await cloud.env.DB.prepare("UPDATE keep_going SET asked_at = asked_at - ? WHERE asked > 0").bind(20 * HOUR).run();
    await theClock();
    expect([await moneyLeft(cloud, ida.id), bills()[0]?.status, await going(ida)]).toMatchObject([ONE_DOLLAR, "void", { isOn: true, addedThisMonth: 0 }]);
    const notes = await cloud.env.DB.prepare("SELECT what FROM attention WHERE seen_at IS NULL AND id LIKE 'more_%'").all<{ readonly what: string }>();
    expect(notes.results).toEqual([{ what: expect.stringContaining("is not settled after 20 hours") as string }]);
  });

  test("an account with nothing left asks what is left and finds $10, and a deleted one pays nothing more", async () => {
    const { cloud } = shop;
    const jan = await customer("jan", 0);
    await ask(jan, true);
    const project = (await jan.ask("POST /api/cloud/projects", { name: "Calls" })).projects[0]?.id ?? "";
    const key = "bbx_key_of_jan";
    await cloud.env.DB.prepare("INSERT INTO api_keys (id, project_id, name, hash, last_four, created_at) VALUES ('key_jan', ?, 'My Mac', ?, 'jan', 1)")
      .bind(project, sha256Hex(key))
      .run();
    const left = await cloud.fetch("/v1/left", { headers: { authorization: `Bearer ${key}` } });
    expect(await left.json()).toMatchObject({ left_micros: STEP, plan: "Bluebox" });

    await spend(jan, STEP);
    const before = bills().length;
    expect(await jan.refusal("DELETE /api/cloud/account")).toBe("done");
    await more(jan);
    expect(bills()).toHaveLength(before);
  });
});

describe("A letter for each payment", () => {
  test("goes out once, names what Stripe writes on the card bill, and waits while the mail is broken", async () => {
    const { stripe } = shop;
    mail.refuse(true);
    const kim = await customer("kim", PLAN_MONEY);
    const { url } = await kim.ask("POST /api/cloud/checkout", { item: "TopUp25" });
    const { messages } = stripe.pay(sessionOf(url));
    await tellAll(shop, [...messages, ...messages.toReversed()]);
    expect(lettersTo(kim)).toEqual([]);
    mail.refuse(false);
    await theClock();
    await theClock();
    expect(lettersTo(kim).map(({ subject }) => subject)).toEqual(["Your Bluebox receipt, $9.99", "Your Bluebox receipt, $25.00"]);
    for (const line of ["For: $25 to spend. It does not expire.", "Your card bill says: SHARED* BLUEBOX", "Left to spend now: $34.99"]) expect(lettersTo(kim)[1]?.text).toContain(line);
  });
});
