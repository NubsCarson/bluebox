import { env } from "cloudflare:workers";

const { now } = Date;
Date.now = () => now() + Number(env.CLOCK_AHEAD_MS);

export { default } from "../dist/src/worker.js";
export * from "../dist/src/worker.js";
