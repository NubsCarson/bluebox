// spec/call/quick.md, "Story: Answer at once, and only when they are done / Nobody waits in silence for long, and on hold nothing is said"
import { QuickRules } from "@bluebox/core";
import { Duration, Effect } from "effect";
import { HostedTrouble } from "./hosted.ts";

const TOO_SLOW = "The hosted service does not answer in time.";

type Ask<Given, Whole> = (give: (one: Given) => void, signal: AbortSignal) => Promise<Whole>;

function toError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

async function after(ms: number, run: () => void): Promise<void> {
  await Effect.runPromise(Effect.sleep(Duration.millis(ms)));
  run();
}

export function whoeverIsFirst<Given, Whole>(ask: Ask<Given, Whole>, give: (one: Given) => void, signal: AbortSignal, askAgainAfterMs: number): Promise<Whole> {
  return new Promise((resolve, reject) => {
    const tries: AbortController[] = [];
    let first: AbortController | undefined;
    let running = 0;
    const isFirst = (mine: AbortController): boolean => {
      if (first === undefined) for (const other of tries) if (other !== mine) other.abort();
      first ??= mine;
      return first === mine;
    };
    const begin = () => {
      const mine = new AbortController();
      tries.push(mine);
      running += 1;
      ask((one) => {
        if (isFirst(mine)) give(one);
      }, AbortSignal.any([signal, mine.signal])).then(
        (whole) => {
          if (isFirst(mine)) resolve(whole);
        },
        (cause: unknown) => {
          running -= 1;
          if ((first === undefined && running > 0) || (first !== undefined && first !== mine)) return;
          first = mine;
          reject(toError(cause));
        },
      );
    };
    signal.addEventListener("abort", () => reject(toError(signal.reason)), { once: true });
    begin();
    void after(askAgainAfterMs, () => {
      if (first === undefined && !signal.aborted) begin();
    });
    void after(QuickRules.givenUpAfterMillis, () => {
      if (first === undefined) for (const one of tries) one.abort();
      if (first === undefined) reject(new HostedTrouble("NO_ANSWER", TOO_SLOW));
    });
  });
}
