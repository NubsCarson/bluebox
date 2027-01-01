// spec/cloud/ears.md, "Story: Be heard right and at once / Live sound is paid by the minute that was set aside, and only for the seconds that were sent"
import { Effect } from "effect";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Asked } from "../src/http.vibe";
import { finish, hold, type Job } from "../src/money/wallet.vibe";
import { askedNow } from "../src/router.vibe";
import { setAside, settle, type Purse } from "../src/speech/live.vibe";
import { addAccount, codeOf, run, startCloud, type RunningCloud } from "./cloud.ts";
import { giveMoney } from "./voice.ts";

const RATE = 16_000;
const MINUTE_BYTES = RATE * 2 * 60;
const BEFORE = Date.UTC(2027, 0, 1, 23, 59, 30);
const AFTER = Date.UTC(2027, 0, 2, 0, 0, 30);
const DAY = 86_400;

let cloud: RunningCloud;

beforeAll(async () => {
  cloud = await startCloud();
  await cloud.env.DB.prepare("UPDATE desk SET listening_open = 1, speaking_open = 1").run();
  for (const [id, email] of [["acc_caller", "caller@example.com"], ["acc_other", "other@example.com"]] as const) {
    await addAccount(cloud.env, id, email);
    await giveMoney(cloud, id);
  }
}, 60_000);

afterEach(() => vi.useRealTimers());
afterAll(() => cloud.close());

const at = (time: number) => vi.useFakeTimers({ toFake: ["Date"], now: time });
const think = (accountId: string): Job => ({ accountId, projectId: null, service: "Speaking", meter: "ThoughtTokens", mostUnits: 100 });

async function worksNow(accountId: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await run(finish(cloud.env.DB, await run(hold(cloud.env.DB, think(accountId), now)), 50, now));
}

test.each(["acc_other", "acc_caller"])("a call goes on over midnight, also when %s has worked on the new day before its next minute", async (first) => {
  await cloud.env.DB.batch(["UPDATE desk SET day = 0, day_total = 0"].map((text) => cloud.env.DB.prepare(text)));
  const days = first === "acc_other" ? 0 : 7 * DAY * 1000;
  at(BEFORE + days);
  const asked = askedNow({ request: new Request("http://localhost/v1/audio/live"), url: new URL("http://localhost/v1/audio/live"), env: cloud.env, params: {}, later: () => undefined } satisfies Omit<Asked, "now">);
  const purse: Purse = { pays: () => Effect.succeed({ accountId: "acc_caller", projectId: null }) as never };
  purse.minute = await run(setAside(asked, purse));
  purse.minute.bytes = MINUTE_BYTES;
  const old = asked.now;

  at(AFTER + days);
  await worksNow(first);
  await run(settle(asked, purse, "MinuteIsFull", RATE));
  purse.minute = await run(setAside(asked, purse));
  expect(purse.minute.held.day).toBe(Math.floor((AFTER + days) / 86_400_000));
  await run(settle(asked, purse, "TheyLeft", RATE));

  expect(["HOUSE_LIMIT", "DAY_LIMIT"]).toContain(await codeOf(hold(cloud.env.DB, { ...think("acc_caller"), service: "Listening", meter: "HeardSeconds", mostUnits: 60 }, old)));
});
