import { env } from "cloudflare:workers";
import * as service from "../dist/src/worker.js";

const aheadMs = Number(env.CLOCK_AHEAD_MS);
const { now } = Date;
Date.now = () => now() + aheadMs;

export class CallRoom extends service.CallRoom {
  constructor(context, given) {
    const { storage } = context;
    const setAlarm = storage.setAlarm.bind(storage);
    storage.setAlarm = (at, options) => setAlarm(Number(at) - aheadMs, options);
    super(context, given);
  }
}

export { default } from "../dist/src/worker.js";
export * from "../dist/src/worker.js";
