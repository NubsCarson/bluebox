// spec/call/quick.md, "Story: Answer at once, and only when they are done / Nobody waits in silence for long, and on hold nothing is said"
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { whoeverIsFirst } from "../src/live-second-try.ts";
import { pause } from "./harness.ts";

const AGAIN_MS = 1500;

interface Plan {
  readonly givesAfter?: number;
  readonly endsAfter?: number;
  readonly breaksAfter?: number;
}

function pretendService(...plans: readonly Plan[]) {
  const asked: { readonly at: number; isStopped: boolean }[] = [];
  const given: string[] = [];
  const began = performance.now();
  const stop = new AbortController();
  let result = "waits";
  void whoeverIsFirst<string, string>(
    (give, signal) =>
      new Promise((resolve, reject) => {
        const number = asked.length + 1;
        const mine = { at: performance.now() - began, isStopped: false };
        asked.push(mine);
        signal.addEventListener("abort", () => {
          mine.isStopped = true;
        });
        const { givesAfter, endsAfter, breaksAfter } = plans[number - 1] ?? {};
        if (givesAfter !== undefined) void pause(givesAfter).then(() => give(`words ${String(number)}`));
        if (endsAfter !== undefined) void pause(endsAfter).then(() => resolve(`all of ${String(number)}`));
        if (breaksAfter !== undefined) void pause(breaksAfter).then(() => reject(new Error(`broke ${String(number)}`)));
      }),
    (one) => given.push(one),
    stop.signal,
    AGAIN_MS,
  ).then(
    (whole) => {
      result = whole;
    },
    (cause: unknown) => {
      result = (cause as Error).message;
    },
  );
  return { asked, given, stop, result: () => result };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("a quick answer is asked for once", async () => {
  const one = pretendService({ givesAfter: 400, endsAfter: 2500 });
  await vi.advanceTimersByTimeAsync(9000);
  expect(one.asked).toEqual([{ at: 0, isStopped: false }]);
  expect([one.given, one.result()]).toEqual([["words 1"], "all of 1"]);
});

test("a question that is stuck is asked once more, the first answer counts, and the other one is stopped", async () => {
  const late = pretendService({ givesAfter: 3000, endsAfter: 3100 }, { givesAfter: 300, endsAfter: 600 });
  await vi.advanceTimersByTimeAsync(9000);
  expect(late.asked).toEqual([
    { at: 0, isStopped: true },
    { at: AGAIN_MS, isStopped: false },
  ]);
  expect([late.given, late.result()]).toEqual([["words 2"], "all of 2"]);
  const after = pretendService({ givesAfter: 1700, endsAfter: 1900 }, { givesAfter: 900, endsAfter: 1000 });
  await vi.advanceTimersByTimeAsync(9000);
  expect(after.asked.map(({ isStopped }) => isStopped)).toEqual([false, true]);
  expect([after.given, after.result()]).toEqual([["words 1"], "all of 1"]);
});

test("an answer that breaks at once is told at once, one that breaks later waits for the second, and two that are stuck are given up after four seconds", async () => {
  const quick = pretendService({ breaksAfter: 200 });
  await vi.advanceTimersByTimeAsync(300);
  expect(quick.result()).toBe("broke 1");
  await vi.advanceTimersByTimeAsync(9000);
  expect(quick.asked).toHaveLength(1);
  const later = pretendService({ breaksAfter: 1600 }, { givesAfter: 500, endsAfter: 700 });
  await vi.advanceTimersByTimeAsync(9000);
  expect([later.given, later.result()]).toEqual([["words 2"], "all of 2"]);
  const both = pretendService();
  await vi.advanceTimersByTimeAsync(3900);
  expect(both.result()).toBe("waits");
  await vi.advanceTimersByTimeAsync(200);
  expect(both.result()).toBe("The hosted service does not answer in time.");
  expect(both.asked.map(({ isStopped }) => isStopped)).toEqual([true, true]);
});

test("what nobody needs any more is stopped at once", async () => {
  const one = pretendService();
  await vi.advanceTimersByTimeAsync(1000);
  one.stop.abort();
  await vi.advanceTimersByTimeAsync(5000);
  expect(one.asked).toEqual([{ at: 0, isStopped: true }]);
});
