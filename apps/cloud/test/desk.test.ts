// spec/cloud/desk.md, "Story: Stop everything with one switch"
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { sha256Hex, type DeskSwitch, type OfferView } from "@bluebox/core";
import { linksAllowed } from "../src/money/gate.vibe";
import { finish, hold, type Job } from "../src/money/wallet.vibe";
import { whyItStaysClosed } from "../src/watch/needs.ts";
import { OWNER_EMAIL, codeOf, run, tenMinutesWithoutABreak } from "./cloud.ts";
import { openShop, sessionOf, tellAll, visitor, wallet, whileOnAPlan, type Shop, type Visitor } from "./shop.ts";

let shop: Shop;
let owner: Visitor;
let ann: Visitor;

beforeAll(async () => {
  shop = await openShop({ CLOUD_MAIL_FROM: "codes@example.com" });
  await shop.cloud.env.DB.prepare("UPDATE desk SET links_open = 0, speaking_open = 0, listening_open = 0").run();
  owner = await visitor(shop.cloud, "owner", OWNER_EMAIL);
  ann = await visitor(shop.cloud, "ann");
}, 60_000);

afterAll(() => shop.close());

const now = () => Math.floor(Date.now() / 1000);

const turn = (name: DeskSwitch, on: boolean) => owner.ask("POST /api/cloud/desk/switch", { name, on });

async function onSale(): Promise<readonly string[]> {
  const offer: OfferView = await ann.ask("GET /api/cloud/offer");
  return offer.items.filter((entry) => entry.offered).map((entry) => entry.item);
}

function job(units = 100): Job {
  return { accountId: ann.id, projectId: "prj_1", service: "Speaking", meter: "SpokenLetters", mostUnits: units };
}

const work = () => codeOf(hold(shop.cloud.env.DB, job(), now()));

describe("The owner's desk", () => {
  test("opens each service by itself, and sells only what can be used", async () => {
    expect(await onSale()).toEqual([]);
    await turn("linksOpen", true);
    expect(await onSale()).toEqual([]);
    const { projects } = await ann.ask("POST /api/cloud/projects", { name: "My Mac" });
    await shop.cloud.env.DB.prepare("INSERT INTO api_keys (id, project_id, name, hash, last_four, created_at) VALUES ('key_ann', ?, 'My Mac', ?, 'ann1', 1)").bind(projects[0]?.id ?? "", sha256Hex("bbx_key_of_ann")).run();
    const theMacHears = async () => ((await (await shop.cloud.fetch("/v1/left", { headers: { authorization: "Bearer bbx_key_of_ann" } })).json()) as { readonly on_sale: boolean }).on_sale;
    expect(await theMacHears()).toBe(false);
    expect(await ann.refusal("POST /api/cloud/checkout", { item: "Bluebox" })).toBe("NOT_OPEN");
    expect(await turn("speakingOpen", true)).toMatchObject({ linksOpen: true, speakingOpen: true, listeningOpen: false });
    expect(await onSale()).toEqual(["Bluebox", "TopUp10", "TopUp25", "TopUp100"]);
    expect(await theMacHears()).toBe(true);
    expect((await ann.ask("GET /api/cloud/offer")).prices).toEqual([
      { meter: "SpokenLetters", unitPriceMicros: 100, open: true },
      { meter: "HeardSeconds", unitPriceMicros: 180, open: false },
      { meter: "ThoughtTokens", unitPriceMicros: 2, open: false },
    ]);
    for (const item of ["Starter", "Everything", "toString", null]) {
      expect(await ann.refusal("POST /api/cloud/checkout", { item })).toBe("BAD_REQUEST");
    }
    expect((await ann.ask("GET /api/cloud/offer")).signupsOpen).toBe(false);
    await turn("signupsOpen", true);
    expect((await ann.ask("GET /api/cloud/offer")).signupsOpen).toBe(true);
  });

  // spec/cloud/desk.md, "Story: Stop everything with one switch / A switch stays closed while something behind it is not set up, and says what"
  test("keeps a switch closed while its service is not set up, names what is missing, and can always be closed", async () => {
    await expect(turn("listeningOpen", true)).rejects.toThrow("Listening is not set up yet. Missing: AI.");
    await expect(turn("freeOpen", true)).rejects.toThrow("Listening is not set up yet. Missing: AI. Thinking is not set up yet. Missing: CLOUD_BRAIN_KIND.");
    expect(await owner.ask("GET /api/cloud/desk")).toMatchObject({ listeningOpen: false, freeOpen: false, speakingOpen: true });
    for (const name of ["listeningOpen", "freeOpen"] as const) expect(await owner.refusal("POST /api/cloud/desk/switch", { name, on: false })).toBe("done");
    expect(whyItStaysClosed("speakingOpen", { CLOUD_VOICE_KIND: "cartesia", CLOUD_VOICE_KEY: "a secret" })).toBe("Speaking is not set up yet. Missing: CLOUD_VOICE_API.");
  });

  test("stops every job, link and sale on the very next request, and opens again what was open", async () => {
    const { url } = await ann.ask("POST /api/cloud/checkout", { item: "Bluebox" });
    await tellAll(shop, shop.stripe.pay(sessionOf(url)).messages);
    expect(await work()).toBe("done");
    expect(await codeOf(linksAllowed(shop.cloud.env, ann.id, now()))).toBe("done");

    expect(await turn("stopped", true)).toMatchObject({ stopped: true, linksOpen: true, speakingOpen: true, signupsOpen: true });
    expect(await work()).toBe("STOPPED");
    expect(await codeOf(linksAllowed(shop.cloud.env, ann.id, now()))).toBe("STOPPED");
    expect(await onSale()).toEqual([]);
    expect(await ann.refusal("POST /api/cloud/checkout", { item: "TopUp10" })).toBe("NOT_OPEN");
    expect(await ann.refusal("POST /api/cloud/portal")).toBe("done");

    await turn("stopped", true);
    await turn("stopped", false);
    expect(await onSale()).toEqual(["Bluebox", "TopUp10", "TopUp25", "TopUp100"]);
    expect([await work(), await work(), await work()]).toEqual(["done", "done", "done"]);
    expect(await work()).toBe("BUSY");
  });

  test("shows what came in, went back and was used, and keeps one limit for the whole day", async () => {
    const ben = await visitor(shop.cloud, "ben");
    const { url } = await whileOnAPlan(shop.cloud, ben.id, "TopUp10", () => ben.ask("POST /api/cloud/checkout", { item: "TopUp10" }));
    const { payment, messages } = shop.stripe.pay(sessionOf(url));
    await tellAll(shop, [...messages, ...shop.stripe.refund(payment.id, 250)]);
    const held = await run(hold(shop.cloud.env.DB, { ...job(1_000), accountId: ben.id }, now()));
    await run(finish(shop.cloud.env.DB, held, 900, now()));
    expect(await owner.ask("GET /api/cloud/desk")).toMatchObject({
      accounts: 3,
      paidIn: 19_990_000,
      takenOut: 2_500_000,
      used: 90_000,
      dayTotal: 130_000,
      dayLimit: 200_000_000,
    });
    expect((await owner.ask("POST /api/cloud/desk/day-limit", { micros: 130_000 })).dayLimit).toBe(130_000);
    expect(await codeOf(hold(shop.cloud.env.DB, { ...job(1), accountId: ben.id }, now()))).toBe("HOUSE_LIMIT");
    for (const micros of [-1, 0.5, "5", null, 2 ** 60]) {
      expect(await owner.refusal("POST /api/cloud/desk/day-limit", { micros })).toBe("BAD_REQUEST");
    }
    expect((await owner.ask("POST /api/cloud/desk/day-limit", { micros: 200_000_000 })).dayLimit).toBe(200_000_000);
  });

  // spec/cloud/desk.md, "Story: Stop everything with one switch / Work starts only in an open service and inside the day's limit for all customers together"
  test("a full day ends no call that is running, up to a tenth more, and refuses every new one", async () => {
    const { DB } = shop.cloud.env;
    const noon = (Math.floor(now() / 86_400) + 0.5) * 86_400;
    const dora = await visitor(shop.cloud, "dora");
    const { url } = await whileOnAPlan(shop.cloud, dora.id, "TopUp10", () => dora.ask("POST /api/cloud/checkout", { item: "TopUp10" }));
    await tellAll(shop, shop.stripe.pay(sessionOf(url)).messages);
    const minute = { accountId: dora.id, projectId: null, service: "Listening", meter: "HeardSeconds", mostUnits: 60 } as const;
    const sentence = { ...job(10), accountId: dora.id };
    const full = (total: number) => DB.prepare("UPDATE desk SET day_limit = 1000000, day = ?, day_total = ?").bind(Math.floor(noon / 86_400), total).run();

    await DB.prepare("UPDATE desk SET listening_open = 1").run();
    await full(1_000_000);
    expect([await codeOf(hold(DB, minute, noon)), await codeOf(hold(DB, sentence, noon))]).toEqual(["HOUSE_LIMIT", "HOUSE_LIMIT"]);
    await full(900_000);
    const heard = await run(hold(DB, minute, noon));
    await full(1_000_000);
    await run(finish(DB, await run(hold(DB, sentence, noon)), 10, noon));
    await run(finish(DB, heard, 60, noon));
    await full(1_000_000);
    expect(await codeOf(hold(DB, sentence, noon + 1_799))).toBe("done");
    expect(await codeOf(hold(DB, sentence, noon + 1_801))).toBe("HOUSE_LIMIT");
    await full(1_100_000);
    expect(await codeOf(hold(DB, minute, noon))).toBe("HOUSE_LIMIT");
    await DB.prepare("UPDATE desk SET day_limit = 200000000, day_total = 0, listening_open = 0").run();
  });

  test("holds one account and nobody else, and only the owner can touch the desk", async () => {
    const cat = await visitor(shop.cloud, "cat");
    await owner.ask("POST /api/cloud/desk/freeze", { email: " Cat@Example.com ", frozen: true });
    await owner.ask("POST /api/cloud/desk/freeze", { email: "cat@example.com", frozen: true });
    expect(await wallet(cat)).toMatchObject({ frozen: true });
    expect(await cat.refusal("POST /api/cloud/checkout", { item: "TopUp10" })).toBe("FROZEN");
    expect(await wallet(ann)).toMatchObject({ frozen: false });
    await owner.ask("POST /api/cloud/desk/freeze", { email: "cat@example.com", frozen: false });
    expect(await cat.refusal("POST /api/cloud/checkout", { item: "Bluebox" })).toBe("done");
    expect(await owner.refusal("POST /api/cloud/desk/freeze", { email: "nobody@example.com", frozen: true })).toBe("NOT_FOUND");
    expect(await owner.refusal("POST /api/cloud/desk/freeze", { email: "cat@example.com", frozen: "yes" })).toBe("BAD_REQUEST");
    expect(await owner.refusal("POST /api/cloud/desk/switch", { name: "constructor", on: true })).toBe("BAD_REQUEST");
    for (const call of [
      "GET /api/cloud/desk",
      "POST /api/cloud/desk/switch",
      "POST /api/cloud/desk/day-limit",
      "POST /api/cloud/desk/freeze",
      "POST /api/cloud/desk/done",
    ] as const) {
      const asks = { name: "stopped", on: true, micros: 0, email: "ann@example.com", frozen: true, id: "mail-1" };
      expect(await cat.refusal(call, asks)).toBe("NOT_FOUND");
    }
    expect(await owner.ask("GET /api/cloud/desk")).toMatchObject({ stopped: false, dayLimit: 200_000_000 });
  });
});

// spec/cloud/money.md, "Story: Pay first, then use / Daily limits, the customer's stop and the owner's freeze refuse new work at once"
describe("A customer's own stop and limit", () => {
  test("refuses the next job, takes no money, and never allows more than $25 a day", async () => {
    const dan = await visitor(shop.cloud, "dan");
    const { url } = await whileOnAPlan(shop.cloud, dan.id, "TopUp25", () => dan.ask("POST /api/cloud/checkout", { item: "TopUp25" }));
    await tellAll(shop, shop.stripe.pay(sessionOf(url)).messages);
    const mine = (units: number) => codeOf(hold(shop.cloud.env.DB, { ...job(units), accountId: dan.id }, now()));

    expect(await dan.ask("POST /api/cloud/wallet/stopped", { stopped: true })).toMatchObject({ stopped: true, left: 25_000_000 });
    expect(await dan.ask("POST /api/cloud/wallet/stopped", { stopped: true })).toMatchObject({ stopped: true });
    expect(await mine(1)).toBe("STOPPED");
    expect(await dan.ask("POST /api/cloud/wallet/stopped", { stopped: false })).toMatchObject({ stopped: false });

    expect(await dan.ask("POST /api/cloud/wallet/day-limit", { micros: 10_000 })).toMatchObject({ dayLimit: 10_000, dayLimitToday: 10_000 });
    expect(await mine(101)).toBe("DAY_LIMIT");
    expect(await mine(100)).toBe("done");
    expect(await mine(1)).toBe("DAY_LIMIT");
    for (const micros of [25_000_001, -1, 0.5, "3000", null]) {
      expect(await dan.refusal("POST /api/cloud/wallet/day-limit", { micros })).toBe("BAD_REQUEST");
    }
    expect(await dan.refusal("POST /api/cloud/wallet/stopped", { stopped: "no" })).toBe("BAD_REQUEST");
    expect(await dan.ask("POST /api/cloud/wallet/day-limit", { micros: 25_000_000 })).toMatchObject({
      dayLimit: 25_000_000,
      dayLimitToday: 20_000_000,
      usedToday: 10_000,
      held: 10_000,
      left: 24_990_000,
    });
    expect((await wallet(dan)).lines.map((line) => line.kind)).toEqual(["setting", "hold", "setting", "setting", "setting", "payment"]);
  });

  test("can be changed 30 times in ten minutes and not without end, and stop always works", async () => {
    const fin = await visitor(shop.cloud, "fin");
    await tenMinutesWithoutABreak();
    const answers = [];
    for (let turn = 0; turn < 31; turn += 1) {
      answers.push(
        turn % 2 === 0
          ? await fin.refusal("POST /api/cloud/wallet/day-limit", { micros: 1_000 + turn })
          : await fin.refusal("POST /api/cloud/wallet/stopped", { stopped: false }),
      );
    }
    expect(answers).toEqual([...Array.from({ length: 30 }, () => "done"), "TOO_OFTEN"]);
    expect(await fin.refusal("POST /api/cloud/wallet/stopped", { stopped: false })).toBe("TOO_OFTEN");
    for (let turn = 0; turn < 3; turn += 1) {
      expect(await fin.ask("POST /api/cloud/wallet/stopped", { stopped: true })).toMatchObject({ stopped: true });
    }
    expect((await wallet(fin)).lines.filter((line) => line.kind === "setting")).toHaveLength(16);
  });
});
