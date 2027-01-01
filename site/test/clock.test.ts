import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { after, every, frame, onFrame, whenQuiet } from "../src/clock.ts";
import { Flag, follow } from "../src/told.ts";

const PICTURE_MS = 16;
let drawsEvery = PICTURE_MS;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "performance", "Date"] });
  drawsEvery = PICTURE_MS;
  const waiting = new Map<number, (now: number) => void>();
  let asked = 0;
  const draw = () => {
    after(drawsEvery, draw);
    for (const id of [...waiting.keys()]) {
      const job = waiting.get(id);
      waiting.delete(id);
      job?.(performance.now());
    }
  };
  after(drawsEvery, draw);
  vi.stubGlobal("requestAnimationFrame", (job: (now: number) => void) => {
    waiting.set(++asked, job);
    return asked;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void waiting.delete(id));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Time on the pages", () => {
  test("It happens at its time, in the same breath, and not when it was called off", () => {
    const seen: string[] = [];
    after(100, () => seen.push("one"));
    const callOff = after(100, () => seen.push("two"));
    vi.advanceTimersByTime(99);
    expect(seen).toEqual([]);
    callOff();
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(["one"]);
    callOff();
  });

  test("Again and again, until it is called off, also from within", () => {
    let times = 0;
    const callOff = every(50, () => {
      times += 1;
      if (times === 3) callOff();
    });
    vi.advanceTimersByTime(1000);
    expect(times).toBe(3);
  });

  test("A loop draws once in every picture, those who asked first go first, and called off in the middle it is over at once", () => {
    const seen: string[] = [];
    const loop = (name: string) => {
      let callOff = onFrame(function tick(now) {
        callOff = onFrame(tick);
        seen.push(`${name}${now}`);
      });
      return () => callOff();
    };
    const [stopA, stopB] = [loop("a"), loop("b")];
    vi.advanceTimersByTime(2 * PICTURE_MS);
    expect(seen).toEqual(["a16", "b16", "a32", "b32"]);
    onFrame(stopB);
    stopA();
    vi.advanceTimersByTime(3 * PICTURE_MS);
    expect(seen.slice(4)).toEqual(["b48"]);
  });

  test("What breaks in a picture is heard of, and the next picture still comes", async () => {
    onFrame(() => {
      throw new Error("It broke.");
    });
    expect(() => vi.advanceTimersByTime(PICTURE_MS)).toThrow("It broke.");
    const next = frame().then(() => "the next picture");
    vi.advanceTimersByTime(PICTURE_MS);
    expect(await next).toBe("the next picture");
  });

  test("A quiet moment comes when the browser draws in time, and at the latest after three seconds", () => {
    const at: number[] = [];
    const began = performance.now();
    whenQuiet(2600, 3000, () => at.push(performance.now() - began));
    vi.advanceTimersByTime(2700);
    expect(at).toHaveLength(1);
    drawsEvery = 90;
    whenQuiet(2600, 3000, () => at.push(performance.now() - began));
    vi.advanceTimersByTime(5599);
    expect(at).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(at).toHaveLength(2);
  });
});

describe("What a room is told", () => {
  test("How it is, at once, then every change once, and nothing more after it has left", () => {
    const flag = new Flag(true);
    const heard: boolean[] = [];
    const leave = follow(flag, (on) => heard.push(on));
    flag.set(true);
    flag.set(false);
    flag.set(false);
    flag.set(true);
    leave();
    flag.set(false);
    expect(heard).toEqual([true, false, true]);
  });
});
