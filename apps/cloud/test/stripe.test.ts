// spec/cloud/money.md, "Story: Buy a plan or a top-up and get exactly that"
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { Plans } from "@bluebox/core";
import { closeMoney } from "../src/money/calls.vibe";
import { settlePayment } from "../src/money/payments.vibe";
import { buy, offer } from "../src/money/sale.vibe";
import { Price, askStripe } from "../src/money/stripe.vibe";
import { hold, type Job } from "../src/money/wallet.vibe";
import { OWNER_EMAIL, codeOf, run, tenMinutesWithoutABreak } from "./cloud.ts";
import { FAKE_STRIPE_KEY, FAKE_WEBHOOK_SECRET, type StripeMessage } from "./fake-stripe.ts";
import { moneyLeft, openShop, sessionOf, tell, tellAll, visitor, wallet, type Shop, type Visitor } from "./shop.ts";

const DAY = 86_400;
const PLAN_MONEY = 19_000_000;

let shop: Shop;
let owner: Visitor;

beforeAll(async () => {
  shop = await openShop();
  owner = await visitor(shop.cloud, "owner", OWNER_EMAIL);
}, 60_000);

beforeEach(async () => {
  shop.stripe.down = false;
  shop.stripe.secondsAgo = 0;
  await shop.cloud.env.DB.prepare("UPDATE desk SET stopped = 0, day_limit = 1000000000").run();
  await shop.cloud.env.DB.prepare("DELETE FROM tries").run();
});

afterAll(() => shop.close());

const now = () => Math.floor(Date.now() / 1000);

async function order(person: Visitor, item: Plans.Item): Promise<string> {
  return sessionOf((await person.ask("POST /api/cloud/checkout", { item })).url);
}

function speak(person: Visitor, letters = 100): Promise<string> {
  const job: Job = { accountId: person.id, projectId: "prj_1", service: "Speaking", meter: "SpokenLetters", mostUnits: letters };
  return codeOf(hold(shop.cloud.env.DB, job, now()));
}

async function waiting(): Promise<readonly string[]> {
  return (await owner.ask("GET /api/cloud/desk")).attention.map((note) => note.id);
}

async function runTheClock(): Promise<void> {
  await shop.cloud.env.DB.prepare("UPDATE stripe_state SET compared_day = 0").run();
  const outcome = await shop.cloud.server.getWorker().scheduled({ cron: "*/5 * * * *" });
  expect(outcome.outcome).toBe("ok");
}

describe("Buying on Stripe's page", () => {
  test("adds exactly $19 for one $19 plan, however its three messages arrive", async () => {
    const ann = await visitor(shop.cloud, "ann");
    const { messages, payment } = shop.stripe.pay(await order(ann, "Creator"));
    const [completed, invoicePaid, succeeded] = messages as [StripeMessage, StripeMessage, StripeMessage];

    const together = await Promise.all([succeeded, invoicePaid, completed, invoicePaid].map((message) => tell(shop, message)));
    expect(together).toEqual([200, 200, 200, 200]);
    expect(await tellAll(shop, [succeeded, completed, invoicePaid, completed, succeeded])).toEqual([200, 200, 200, 200, 200]);

    expect(await moneyLeft(shop.cloud, ann.id)).toBe(PLAN_MONEY);
    const seen = await wallet(ann);
    expect(seen).toMatchObject({ left: PLAN_MONEY, held: 0, frozen: false, disputed: false });
    expect(seen.plan).toMatchObject({ item: "Creator", ending: false, open: true });
    expect(seen.plan.paidUntil).toBe(payment.created + 30 * DAY);
    expect(seen.lines.map(({ kind, amount }) => ({ kind, amount }))).toEqual([{ kind: "payment", amount: PLAN_MONEY }]);

    const { messages: next } = shop.stripe.renew(shop.stripe.all("subscription")[0]?.id ?? "");
    expect(await tellAll(shop, next.toReversed())).toEqual([200, 200]);
    const renewed = await wallet(ann);
    expect(renewed.left).toBe(2 * PLAN_MONEY);
    expect(renewed.plan.paidUntil).toBe(payment.created + 60 * DAY);
  });

  test("shows the money at once on the way back from Stripe, and only to the person who paid", async () => {
    const ben = await visitor(shop.cloud, "ben");
    const other = await visitor(shop.cloud, "other");
    const session = await order(ben, "TopUp10");
    expect((await ben.ask("POST /api/cloud/checkout/arrived", { session })).left).toBe(0);
    const { messages } = shop.stripe.pay(session);
    expect((await ben.ask("POST /api/cloud/checkout/arrived", { session })).left).toBe(10_000_000);
    await tellAll(shop, messages);
    expect((await wallet(ben)).left).toBe(10_000_000);
    expect(await other.refusal("POST /api/cloud/checkout/arrived", { session })).toBe("NOT_FOUND");
    expect((await wallet(other)).left).toBe(0);
  });

  test("takes two $5 refunds back once each, and takes a disputed payment out until it is won", async () => {
    const cat = await visitor(shop.cloud, "cat");
    const { messages, payment } = shop.stripe.pay(await order(cat, "Creator"));
    const [firstCreated, firstRefunded] = shop.stripe.refund(payment.id, 500) as [StripeMessage, StripeMessage];
    const [secondCreated, secondRefunded] = shop.stripe.refund(payment.id, 500) as [StripeMessage, StripeMessage];
    await tellAll(shop, [secondRefunded, firstCreated, ...messages, firstRefunded, secondCreated, secondRefunded]);
    expect(await moneyLeft(shop.cloud, cat.id)).toBe(9_000_000);
    expect((await wallet(cat)).plan.open).toBe(true);

    const dan = await visitor(shop.cloud, "dan");
    const paid = shop.stripe.pay(await order(dan, "Creator"));
    await tellAll(shop, paid.messages);
    expect(await speak(dan)).toBe("done");
    expect(await moneyLeft(shop.cloud, dan.id)).toBe(PLAN_MONEY - 10_000);
    expect(await tellAll(shop, shop.stripe.dispute(paid.payment.id))).toEqual([200, 200]);
    expect(await moneyLeft(shop.cloud, dan.id)).toBe(-10_000);
    expect(await speak(dan)).toBe("FROZEN");
    expect(await wallet(dan)).toMatchObject({ disputed: true, frozen: false, plan: { open: false, paidUntil: 0 } });
    expect(await owner.refusal("POST /api/cloud/desk/done", { id: `${paid.payment.id}:OpenDispute` })).toBe("NOT_FOUND");
    expect(await waiting()).toContain(`${paid.payment.id}:OpenDispute`);
    expect(await dan.refusal("POST /api/cloud/checkout", { item: "TopUp10" })).toBe("FROZEN");

    await tell(shop, shop.stripe.decide(paid.payment.id, "won"));
    expect(await moneyLeft(shop.cloud, dan.id)).toBe(PLAN_MONEY - 10_000);
    expect(await speak(dan)).toBe("done");
    expect(await wallet(dan)).toMatchObject({ disputed: false, plan: { open: true } });
    expect(await waiting()).not.toContain(`${paid.payment.id}:OpenDispute`);
  });

  test("never lets an old answer from Stripe replace a newer one", async () => {
    const uma = await visitor(shop.cloud, "uma");
    const { stripe } = shop;
    const { messages, payment } = stripe.pay(await order(uma, "Creator"));
    const [completed, invoicePaid] = messages as [StripeMessage, StripeMessage];
    await tell(shop, completed);
    for (const route of ["GET /v1/payment_intents/:id", "GET /v1/disputes"]) {
      const slow = stripe.keepWaiting(route);
      const late = tell(shop, { ...invoicePaid, id: `evt_late_${route.length.toString()}` });
      await slow.asked;
      await tellAll(shop, route.endsWith(":id") ? stripe.refund(payment.id, 500) : stripe.dispute(payment.id));
      slow.answer();
      expect(await late).toBe(200);
      expect(await wallet(uma)).toMatchObject(
        route.endsWith(":id")
          ? { left: 14_000_000, disputed: false, plan: { open: true } }
          : { left: 0, disputed: true, plan: { open: false } },
      );
    }
    const slow = stripe.keepWaiting("GET /v1/subscriptions/:id");
    const plan = stripe.get(stripe.all("subscription")[0]?.id ?? "");
    const late = tell(shop, stripe.message("customer.subscription.updated", plan));
    await slow.asked;
    await tell(shop, stripe.cancelLater(plan.id));
    slow.answer();
    expect(await late).toBe(200);
    expect((await wallet(uma)).plan.ending).toBe(true);
  });

  test("holds nobody because of an old answer about a dispute that is over", async () => {
    const vic = await visitor(shop.cloud, "vic");
    const { stripe } = shop;
    const { messages, payment } = stripe.pay(await order(vic, "Link"));
    await tellAll(shop, messages);
    const [created, withdrawn] = stripe.dispute(payment.id) as [StripeMessage, StripeMessage];
    const slow = stripe.keepWaiting("GET /v1/disputes");
    const late = tell(shop, withdrawn);
    await slow.asked;
    await tell(shop, stripe.decide(payment.id, "won"));
    slow.answer();
    expect(await late).toBe(200);
    expect(await tell(shop, created)).toBe(200);
    expect(await wallet(vic)).toMatchObject({ frozen: false, disputed: false, plan: { open: true } });
    expect((await waiting()).filter((id) => id.startsWith(payment.id))).toEqual([]);
  });

  test("keeps the money of a lost dispute out and holds the account until the owner lifts it", async () => {
    const eve = await visitor(shop.cloud, "eve");
    const { messages, payment } = shop.stripe.pay(await order(eve, "TopUp25"));
    await tellAll(shop, messages);
    await tellAll(shop, shop.stripe.dispute(payment.id, "a_word_from_the_future"));
    expect(await wallet(eve)).toMatchObject({ left: 0, disputed: true });
    const lost = shop.stripe.decide(payment.id, "lost");
    await tell(shop, lost);
    expect(await wallet(eve)).toMatchObject({ left: 0, disputed: false, frozen: true });
    expect(await waiting()).toContain(`${payment.id}:LostDispute`);

    await tellAll(shop, shop.stripe.pay(await payAfterHold(eve)).messages);
    expect(await speak(eve)).toBe("done");
    await tell(shop, { ...lost, id: "evt_again" });
    expect(await wallet(eve)).toMatchObject({ frozen: false });
    expect(await waiting()).not.toContain(`${payment.id}:LostDispute`);
  });

  async function payAfterHold(person: Visitor): Promise<string> {
    expect(await person.refusal("POST /api/cloud/checkout", { item: "TopUp10" })).toBe("FROZEN");
    await owner.ask("POST /api/cloud/desk/freeze", { email: `${person.id.slice(4)}@example.com`, frozen: false });
    return order(person, "TopUp10");
  }

  test("opens a Link for the time that was paid, and closes it after a refund or a dispute", async () => {
    const fay = await visitor(shop.cloud, "fay");
    const link = shop.stripe.pay(await order(fay, "Link"));
    await tellAll(shop, link.messages);
    expect(await wallet(fay)).toMatchObject({ left: 0, lines: [], plan: { item: "Link", open: true } });
    shop.stripe.refund(link.payment.id, 200);
    await tellAll(shop, shop.stripe.refund(link.payment.id, 100));
    expect((await wallet(fay)).plan.open).toBe(true);
    await tellAll(shop, shop.stripe.refund(link.payment.id, 200));
    expect((await wallet(fay)).plan).toMatchObject({ item: "Link", open: false, paidUntil: 0 });

    const gus = await visitor(shop.cloud, "gus");
    const paid = shop.stripe.pay(await order(gus, "Link"));
    await tellAll(shop, paid.messages);
    await tellAll(shop, shop.stripe.dispute(paid.payment.id));
    expect(await wallet(gus)).toMatchObject({ frozen: true, disputed: true, plan: { open: false } });
    await tell(shop, shop.stripe.decide(paid.payment.id, "won"));
    expect(await wallet(gus)).toMatchObject({ frozen: true, disputed: false, plan: { open: true } });
    expect(await waiting()).toContain(`${paid.payment.id}:over`);
    await owner.ask("POST /api/cloud/desk/freeze", { email: "gus@example.com", frozen: false });
    expect(await wallet(gus)).toMatchObject({ frozen: false });
    expect(await waiting()).not.toContain(`${paid.payment.id}:over`);
  });

  test("credits our own price whatever the currency, and nothing for a discount, two at once or an old balance", async () => {
    const hal = await visitor(shop.cloud, "hal");
    await tellAll(shop, shop.stripe.pay(await order(hal, "TopUp25"), { currency: "jpy", perDollar: 1.5 }).messages);
    expect(await moneyLeft(shop.cloud, hal.id)).toBe(25_000_000);

    const cases: readonly [Plans.Item, Parameters<typeof shop.stripe.pay>[1], object?][] = [
      ["TopUp10", { discount: 999 }],
      ["TopUp10", {}, { bought: { price: "price_topup10", quantity: 2 } }],
      ["TopUp10", {}, { bought: { price: "price_elsewhere", quantity: 1 } }],
      ["Creator", { discount: 1_800 }],
    ];
    for (const [item, options, changed] of cases) {
      const session = await order(hal, item);
      if (changed !== undefined) {
        shop.stripe.change(session, { ...changed });
      }
      const { payment, messages } = shop.stripe.pay(session, options);
      expect(new Set(await tellAll(shop, messages))).toEqual(new Set([200]));
      expect(await moneyLeft(shop.cloud, hal.id)).toBe(25_000_000);
      expect(await waiting()).toContain(`${payment.id}:unclear`);
    }
    expect((await wallet(hal)).plan.open).toBe(false);

    const ida = await visitor(shop.cloud, "ida");
    const { payment, messages } = shop.stripe.pay(await order(ida, "Creator"), { fromBalance: 1_500 });
    await tellAll(shop, messages);
    expect(await wallet(ida)).toMatchObject({ left: 0, plan: { open: false } });
    const note = `${payment.id}:unclear`;
    expect(await waiting()).toContain(note);
    const notes = (await owner.ask("POST /api/cloud/desk/done", { id: note })).attention;
    expect(notes.map(({ id }) => id)).not.toContain(note);
    await tellAll(shop, [shop.stripe.message("payment_intent.succeeded", payment)]);
    expect(await waiting()).not.toContain(note);
    expect(await owner.refusal("POST /api/cloud/desk/done", { id: note })).toBe("NOT_FOUND");
  });

  test("keeps a plan paid when its price id is taken out or replaced, and sells it no more", async () => {
    const { env } = shop.cloud;
    const una = await visitor(shop.cloud, "una");
    const first = shop.stripe.pay(await order(una, "Creator"));
    const subscription = shop.stripe.all("subscription")[0]?.id ?? "";
    const takenOut = { ...env, STRIPE_PRICE_CREATOR_MONTHLY: "" };
    await run(settlePayment(takenOut, first.payment.id, now()));
    expect(await wallet(una)).toMatchObject({ left: PLAN_MONEY, plan: { item: "Creator", open: true } });
    const { paidUntil } = (await wallet(una)).plan;
    await run(settlePayment(takenOut, shop.stripe.renew(subscription).payment.id, now()));
    expect((await wallet(una)).left).toBe(2 * PLAN_MONEY);
    expect((await wallet(una)).plan.paidUntil).toBeGreaterThan(paidUntil);
    expect((await run(offer(takenOut))).items.find(({ item }) => item === "Creator")?.offered).toBe(false);
    expect(await codeOf(buy(takenOut, { accountId: una.id, email: "", owner: false, sessionHash: "", signedInAt: 0 }, "Creator", now()))).toBe("NOT_OPEN");

    shop.stripe.addPrice("price_creator_new", 1900, true);
    const replaced = { ...env, STRIPE_PRICE_CREATOR_MONTHLY: "price_creator_new, price_creator" };
    await run(settlePayment(replaced, shop.stripe.renew(subscription).payment.id, now()));
    expect((await wallet(una)).left).toBe(3 * PLAN_MONEY);
    const vera = await visitor(shop.cloud, "vera");
    const person = { accountId: vera.id, email: "vera@example.com", owner: false, sessionHash: "", signedInAt: 0 };
    const bought = shop.stripe.pay(sessionOf(await run(buy(replaced, person, "Creator", now()))));
    expect(shop.stripe.all("subscription")[0]?.price).toBe("price_creator_new");
    await run(settlePayment(replaced, bought.payment.id, now()));
    expect((await wallet(vera)).left).toBe(PLAN_MONEY);
    expect((await waiting()).filter((id) => id.startsWith(first.payment.id) || id.startsWith(bought.payment.id))).toEqual([]);
  });

  test("lets one account ask Stripe only so often, and asks nothing about a payment that is already here", async () => {
    const wes = await visitor(shop.cloud, "wes");
    const session = await order(wes, "TopUp10");
    await tenMinutesWithoutABreak();
    const asked = shop.stripe.calls.length;
    const early = [];
    for (let turn = 0; turn < 40; turn += 1) early.push(await wes.refusal("POST /api/cloud/checkout/arrived", { session }));
    expect(early.filter((answer) => answer === "done")).toHaveLength(20);
    expect(early.at(-1)).toBe("TOO_OFTEN");
    expect(shop.stripe.calls.length - asked).toBeLessThanOrEqual(40);

    const xia = await visitor(shop.cloud, "xia");
    const paid = await order(xia, "TopUp10");
    shop.stripe.pay(paid);
    expect((await xia.ask("POST /api/cloud/checkout/arrived", { session: paid })).left).toBe(10_000_000);
    const before = shop.stripe.calls.length;
    for (let turn = 0; turn < 30; turn += 1) {
      expect((await xia.ask("POST /api/cloud/checkout/arrived", { session: paid })).left).toBe(10_000_000);
    }
    expect(shop.stripe.calls).toHaveLength(before);
    await tenMinutesWithoutABreak();
    await shop.cloud.env.DB.prepare("DELETE FROM tries").run();
    const doors = [];
    for (let turn = 0; turn < 25; turn += 1) doors.push(await xia.refusal("POST /api/cloud/portal"));
    expect([doors.filter((answer) => answer === "done").length, doors.at(-1)]).toEqual([20, "TOO_OFTEN"]);
  });

  test("sells nothing whose price at Stripe is not the price in our list", async () => {
    const tom = await visitor(shop.cloud, "tom");
    const { stripe } = shop;
    const right = [stripe.get("price_topup25"), stripe.get("price_link")] as const;
    stripe.change("price_topup25", { unit_amount: 200 });
    expect(await tom.refusal("POST /api/cloud/checkout", { item: "TopUp25" })).toBe("NOT_OPEN");
    stripe.change("price_topup25", { unit_amount: 2_500, currency: "jpy" });
    expect(await tom.refusal("POST /api/cloud/checkout", { item: "TopUp25" })).toBe("NOT_OPEN");
    stripe.change("price_link", { recurring: { interval: "year", interval_count: 1 } });
    expect(await tom.refusal("POST /api/cloud/checkout", { item: "Link" })).toBe("NOT_OPEN");
    expect(await waiting()).toEqual(expect.arrayContaining(["TopUp25:price", "Link:price"]));
    for (const price of right) {
      stripe.change(price.id, price);
    }
    await order(tom, "TopUp25");
    expect(await waiting()).not.toContain("TopUp25:price");
  });

  test("waits for a slow payment to clear before it adds anything", async () => {
    const jan = await visitor(shop.cloud, "jan");
    const { messages, payment } = shop.stripe.pay(await order(jan, "TopUp10"), { later: true });
    await tellAll(shop, messages);
    expect(await moneyLeft(shop.cloud, jan.id)).toBe(0);
    await tell(shop, shop.stripe.clear(payment.id));
    expect(await moneyLeft(shop.cloud, jan.id)).toBe(10_000_000);
  });

  test("believes only messages Stripe signed in the last five minutes", async () => {
    const kim = await visitor(shop.cloud, "kim");
    const { messages } = shop.stripe.pay(await order(kim, "TopUp10"));
    const body = JSON.stringify(messages[0]);
    const send = async (signature: string | undefined, sent = body) => {
      const response = await shop.cloud.fetch("/stripe/webhook", {
        method: "POST",
        body: sent,
        headers: signature === undefined ? {} : { "stripe-signature": signature },
      });
      return response.status;
    };
    const { stripe } = shop;
    const good = stripe.signature(body);
    const digest = good.split(",")[1]?.slice(3) ?? "";
    for (const bad of [
      undefined,
      "",
      `v1=${digest}`,
      `t=${String(now())}`,
      `t=${String(now())},v1=not-hex`,
      `t=${String(now())},v0=${digest}`,
      `${good},t=1`,
      stripe.signature(body, now() - 301),
      stripe.signature(body, now() + 330),
      stripe.signature(body, now(), "another-secret"),
      stripe.signature(`${body} `),
    ]) {
      expect(await send(bad), String(bad)).toBe(400);
    }
    expect(await send(good, body.replace("checkout.session.completed", "checkout.session.expired"))).toBe(400);
    expect(await send(stripe.signature("[]"), "[]")).toBe(400);
    expect(await send(stripe.signature("x".repeat(1_000_001)), "x".repeat(1_000_001))).toBe(413);
    expect(await moneyLeft(shop.cloud, kim.id)).toBe(0);

    const rolled = stripe.signature(body).replace(",v1=", `,v1=${"a".repeat(64)},v1=`);
    expect(await send(rolled)).toBe(200);
    expect(await moneyLeft(shop.cloud, kim.id)).toBe(10_000_000);
  });

  test("counts nothing twice when the line to Stripe breaks halfway", async () => {
    const lea = await visitor(shop.cloud, "lea");
    const { stripe, cloud } = shop;
    stripe.cutAfter = "POST /v1/customers";
    expect(await lea.refusal("POST /api/cloud/checkout", { item: "Creator" })).toBe("STRIPE_SILENT");
    const customers = stripe.all("customer").length;
    const session = await order(lea, "Creator");
    expect(stripe.all("customer")).toHaveLength(customers);

    const { messages } = stripe.pay(session);
    const [completed] = messages as [StripeMessage];
    for (const step of ["GET /v1/payment_intents/:id", "GET /v1/invoices/:id", "GET /v1/disputes", "GET /v1/subscriptions/:id"]) {
      stripe.cutAfter = step;
      expect(await tell(shop, completed), step).toBe(502);
    }
    stripe.down = true;
    expect(await tell(shop, completed)).toBe(502);
    stripe.down = false;
    expect(await tell(shop, completed)).toBe(200);
    expect(await moneyLeft(cloud, lea.id)).toBe(PLAN_MONEY);
    expect((await wallet(lea)).plan.open).toBe(true);
  });

  test("sends somebody who already has a plan to Stripe's own page, where a plan can only be cancelled", async () => {
    const max = await visitor(shop.cloud, "max");
    const { stripe } = shop;
    expect(await max.refusal("POST /api/cloud/portal")).toBe("NOT_FOUND");
    const forgotten = await order(max, "Link");
    const chosen = await order(max, "Creator");
    expect(stripe.get(forgotten).status).toBe("expired");
    await tellAll(shop, stripe.pay(chosen).messages);

    const page = await max.ask("POST /api/cloud/checkout", { item: "Link" });
    expect(new URL(page.url).hostname).toBe("billing.stripe.com");
    expect(new URL((await max.ask("POST /api/cloud/portal")).url).hostname).toBe("billing.stripe.com");
    const settings = stripe.all("billing_portal.configuration");
    expect(settings).toHaveLength(1);
    expect(Object.keys(settings[0]?.asked as object).some((name) => name.includes("subscription_update"))).toBe(false);

    const plan = stripe.all("subscription")[0]?.id ?? "";
    await tell(shop, stripe.cancelLater(plan));
    expect((await wallet(max)).plan).toMatchObject({ item: "Creator", ending: true, open: true });
    expect((await waiting()).filter((id) => id.endsWith(":twice"))).toEqual([]);

    await tellAll(shop, stripe.pay(forgotten).messages);
    expect((await wallet(max)).left).toBe(PLAN_MONEY);
    expect((await waiting()).filter((id) => id.endsWith(":twice"))).toHaveLength(1);
  });

  test("stops the subscription and the open orders of an account that is closed", async () => {
    const ned = await visitor(shop.cloud, "ned");
    const { stripe, cloud } = shop;
    const link = stripe.pay(await order(ned, "Link"));
    await tellAll(shop, link.messages);
    const plan = stripe.all("subscription")[0]?.id ?? "";
    const late = await order(ned, "TopUp10");
    stripe.down = true;
    expect(await codeOf(closeMoney(cloud.env, ned.id, now()))).toBe("STRIPE_SILENT");
    stripe.down = false;
    await run(closeMoney(cloud.env, ned.id, now()));
    await run(closeMoney(cloud.env, ned.id, now()));
    await run(closeMoney(cloud.env, owner.id, now()));
    expect(stripe.get(plan).status).toBe("canceled");
    expect(stripe.get(late).status).toBe("expired");
    expect((await wallet(ned)).plan.ending).toBe(true);

    await cloud.env.DB.prepare("UPDATE accounts SET closed_at = ? WHERE id = ?").bind(now(), ned.id).run();
    const { messages, payment } = stripe.pay(late);
    await tellAll(shop, [...messages, ...stripe.refund(link.payment.id, 100)]);
    expect(await waiting()).toContain(`${payment.id}:closed`);
    expect((await waiting()).filter((id) => id.endsWith(":closed"))).toHaveLength(1);

    const lost = `${link.payment.id}:LostDispute`;
    await tellAll(shop, [...stripe.dispute(link.payment.id), stripe.decide(link.payment.id, "lost")]);
    expect(await waiting()).toContain(lost);
    await owner.ask("POST /api/cloud/desk/done", { id: lost });
    await tell(shop, stripe.decide(link.payment.id, "lost"));
    expect(await waiting()).not.toContain(lost);
  });

  test("repairs a lost message once a day, and shows the owner what it could not settle", async () => {
    const { stripe, cloud } = shop;
    const oda = await visitor(cloud, "oda");
    const pia = await visitor(cloud, "pia");
    const quy = await visitor(cloud, "quy");
    const ria = await visitor(cloud, "ria");
    const buyTwoDaysAgo = async (person: Visitor, item: Plans.Item) => {
      stripe.secondsAgo = 2 * DAY;
      const paid = stripe.pay(await order(person, item));
      return { ...paid, plan: stripe.all("subscription")[0]?.id ?? "" };
    };
    await buyTwoDaysAgo(oda, "Creator");
    const refunded = await buyTwoDaysAgo(pia, "Creator");
    const notRefunded = await buyTwoDaysAgo(quy, "TopUp10");
    const cancelled = await buyTwoDaysAgo(ria, "Link");
    await tellAll(shop, [...refunded.messages, ...notRefunded.messages, ...stripe.refund(notRefunded.payment.id, 500), ...cancelled.messages]);
    await cloud.env.DB.prepare("UPDATE payments SET as_of = ? WHERE id = ?").bind((now() - 2 * DAY) * 1000, refunded.payment.id).run();
    stripe.secondsAgo = DAY;
    stripe.refund(refunded.payment.id, 500);
    stripe.failRefund(notRefunded.payment.id);
    stripe.cancelLater(cancelled.plan);
    stripe.secondsAgo = 0;
    await cloud.env.DB.prepare("DELETE FROM plans WHERE account_id = ?").bind(pia.id).run();
    expect(await moneyLeft(cloud, oda.id)).toBe(0);

    stripe.down = true;
    await runTheClock();
    expect(await waiting()).toContain("stripe:unfinished");
    stripe.down = false;
    await runTheClock();
    expect(await waiting()).not.toContain("stripe:unfinished");
    expect(await waiting()).toContain("stripe:late");
    expect(await wallet(oda)).toMatchObject({ left: PLAN_MONEY, plan: { open: true, item: "Creator" } });
    expect(await wallet(pia)).toMatchObject({ left: 14_000_000, plan: { ending: false, open: true } });
    expect(await wallet(quy)).toMatchObject({ left: 10_000_000 });
    expect(await wallet(ria)).toMatchObject({ plan: { item: "Link", ending: true, open: true } });

    const calls = stripe.calls.length;
    await cloud.server.getWorker().scheduled({ cron: "*/5 * * * *" });
    expect(stripe.calls).toHaveLength(calls);
    await cloud.env.DB.prepare("DELETE FROM plans WHERE account_id = ?").bind(ria.id).run();
    await runTheClock();
    expect((await wallet(ria)).plan).toMatchObject({ item: "Link", ending: true, open: true });
    expect(await waiting()).toContain("stripe:late");
    await runTheClock();
    expect(await waiting()).not.toContain("stripe:late");
    expect(await moneyLeft(cloud, oda.id)).toBe(PLAN_MONEY);
  });

  test("adds nothing for an invoice of $0, which has no payment behind it", async () => {
    const rex = await visitor(shop.cloud, "rex");
    const { messages, payment } = shop.stripe.pay(await order(rex, "Creator"));
    const bill = shop.stripe.all("invoice_payment").find((entry) => (entry.payment as { payment_intent: string }).payment_intent === payment.id);
    shop.stripe.change(bill?.id ?? "", { invoice: "in_other" });
    const [, invoicePaid] = messages as [StripeMessage, StripeMessage];
    expect(await tell(shop, invoicePaid)).toBe(200);
    expect(await wallet(rex)).toMatchObject({ left: 0, plan: { open: false } });
  });

  test("keeps its keys to itself: in answers, in its log, and away from any address but Stripe's", async () => {
    const { cloud } = shop;
    const answers = [await owner.ask("GET /api/cloud/desk"), await owner.ask("GET /api/cloud/offer"), await wallet(owner)];
    const written = JSON.stringify([cloud.server.getLogs(), answers]);
    expect(written).toContain("Stripe did not answer");
    for (const secret of [FAKE_WEBHOOK_SECRET, FAKE_STRIPE_KEY, "@example.com"]) {
      expect(written).not.toContain(secret);
    }
    const calls = vi.spyOn(globalThis, "fetch");
    for (const address of ["https://stripe.example.com", "http://127.0.0.1.example.com:80", "http://localhost:4300"]) {
      const env = { ...cloud.env, CLOUD_STRIPE_API: address };
      expect(await codeOf(askStripe(env, Price, "GET", "/v1/prices/price_creator"))).toBe("NOT_OPEN");
    }
    expect(calls).not.toHaveBeenCalled();
    calls.mockRestore();
  });
});

describe("Buying while Stripe handles the tax", () => {
  let taxed: Shop;

  beforeAll(async () => {
    taxed = await openShop({ STRIPE_MANAGED_PAYMENTS: "yes" });
  }, 60_000);

  afterAll(() => taxed.close());

  test("adds nothing for the tax, and gives the whole credit back with the whole refund", async () => {
    const quinn = await visitor(taxed.cloud, "quinn");
    const { url } = await quinn.ask("POST /api/cloud/checkout", { item: "Creator" });
    const { messages, payment } = taxed.stripe.pay(sessionOf(url));
    expect(payment.amount).toBe(2_280);
    await tellAll(taxed, messages);
    expect(await moneyLeft(taxed.cloud, quinn.id)).toBe(PLAN_MONEY);
    await tellAll(taxed, taxed.stripe.refund(payment.id, 1_140));
    expect(await moneyLeft(taxed.cloud, quinn.id)).toBe(PLAN_MONEY / 2);
    await tellAll(taxed, taxed.stripe.refund(payment.id, 1_140));
    expect(await wallet(quinn)).toMatchObject({ left: 0, plan: { open: false } });

    const topUp = await quinn.ask("POST /api/cloud/checkout", { item: "TopUp10" });
    const paid = taxed.stripe.pay(sessionOf(topUp.url), { currency: "eur", perDollar: 0.9 });
    expect(paid.payment.amount).toBe(1_080);
    await tellAll(taxed, paid.messages);
    expect(await moneyLeft(taxed.cloud, quinn.id)).toBe(10_000_000);
  });
});

describe("A service whose Stripe settings are not finished", () => {
  let unfinished: Shop;

  beforeAll(async () => {
    unfinished = await openShop({ STRIPE_WEBHOOK_SECRET: "" });
  }, 60_000);

  afterAll(() => unfinished.close());

  test("sells nothing, hears nothing and asks Stripe nothing", async () => {
    const sam = await visitor(unfinished.cloud, "sam");
    expect((await sam.ask("GET /api/cloud/offer")).items.some((entry) => entry.offered)).toBe(false);
    expect(await sam.refusal("POST /api/cloud/checkout", { item: "Creator" })).toBe("NOT_OPEN");
    const body = JSON.stringify(unfinished.stripe.message("invoice.paid", unfinished.stripe.get("price_creator")));
    const response = await unfinished.cloud.fetch("/stripe/webhook", {
      method: "POST",
      body,
      headers: { "stripe-signature": unfinished.stripe.signature(body, now(), "") },
    });
    expect(response.status).toBe(503);
    await unfinished.cloud.server.getWorker().scheduled({ cron: "*/5 * * * *" });
    expect(unfinished.stripe.calls).toEqual([]);
  });
});

describe("A service as the publish script leaves it", () => {
  test("sells what has a price id and nothing else, also when settings are missing and not only empty", async () => {
    const { env } = shop.cloud;
    const published = Object.fromEntries(
      Object.entries(env).filter(([name]) => !/^(?:STRIPE_PRICE_(?!LINK)|STRIPE_MANAGED|CLOUD_SUPPORT)/.test(name)),
    ) as unknown as typeof env;
    expect(published.STRIPE_PRICE_STUDIO_MONTHLY).toBeUndefined();
    const { items, supportEmail } = await run(offer(published));
    expect(items.filter(({ offered }) => offered).map(({ item }) => item)).toEqual(["Link"]);
    expect(supportEmail).toBeNull();
    expect((await run(offer({ ...published, CLOUD_SUPPORT_EMAIL: " help@example.com " }))).supportEmail).toBe("help@example.com");
  });
});

// spec/cloud/money.md, "Story: Buy a plan or a top-up and get exactly that / Test payments buy only for the owner"
describe("A service with Stripe's test key", () => {
  let trial: Shop;

  beforeAll(async () => {
    trial = await openShop({ STRIPE_SECRET_KEY: "sk_test_pretend" });
  }, 60_000);

  afterAll(() => trial.close());

  test("sells to the owner only, opens no sign-ups and says that payments are tests", async () => {
    const boss = await visitor(trial.cloud, "boss", OWNER_EMAIL);
    const yan = await visitor(trial.cloud, "yan");
    expect(await yan.refusal("POST /api/cloud/checkout", { item: "TopUp10" })).toBe("NOT_OPEN");
    expect(await boss.refusal("POST /api/cloud/desk/switch", { name: "signupsOpen", on: true })).toBe("TEST_PAYMENTS");
    expect(await boss.refusal("POST /api/cloud/desk/switch", { name: "signupsOpen", on: false })).toBe("done");
    await trial.cloud.env.DB.prepare("UPDATE desk SET signups_open = 1").run();
    expect((await yan.ask("GET /api/cloud/offer")).signupsOpen).toBe(false);
    expect(await boss.ask("GET /api/cloud/desk")).toMatchObject({ testPayments: true, supportEmail: null });
    const { url } = await boss.ask("POST /api/cloud/checkout", { item: "TopUp10" });
    await tellAll(trial, trial.stripe.pay(sessionOf(url)).messages);
    expect(await wallet(boss)).toMatchObject({ left: 10_000_000, dayLimit: 25_000_000, dayLimitToday: 10_000_000 });
    expect(await owner.ask("GET /api/cloud/desk")).toMatchObject({ testPayments: false });
  });
});
