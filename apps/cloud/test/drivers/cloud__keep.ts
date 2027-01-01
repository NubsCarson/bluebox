// spec/cloud/keep.md, "Story: Let it go on before my minutes run out"
import type { Driver, Options } from "../../gen/cloud__keep.conformance.ts";
import { beginAsking, changeKeep, readKeep, readKeepRow } from "../../src/money/keep.vibe";
import { addAccount, run, startCloud } from "../cloud.ts";

const cloud = await startCloud();
const db = cloud.env.DB;
const NOON = 1_800_000_000;
let round = 0;
let asks = 0;

const account = () => `acc_${String(round)}`;

export const driver: Driver = {
  async reset() {
    round += 1;
    await addAccount(cloud.env, account(), `${account()}@example.com`);
  },
  async dispatch(_key, event) {
    asks += 1;
    const done =
      event.type === "ask"
        ? beginAsking(db, account(), await run(readKeepRow(db, account())), { askId: `more_${String(asks)}`, askCard: "pm_1", month: event.month }, NOON)
        : changeKeep(db, account(), event);
    return (await run(done)) ? "accepted" : "refused";
  },
  async observe() {
    return run(readKeep(db, account()));
  },
};

export const options: Options = { keys: ["keep"], walks: 6, steps: 12 };
