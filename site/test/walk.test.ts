import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { after } from "../src/clock.ts";
import type { PhoneHandle } from "../src/phone/Phone.tsx";

interface Seen {
  asked: number;
  plain: boolean;
  covered: boolean;
  room: string;
}

const soon = (job: () => void) => void Promise.resolve().then(job);

async function houseWith(comes: () => boolean) {
  vi.resetModules();
  const { go } = await import("../src/place.ts");
  const { pageOf } = await import("../src/pages.ts");
  const { Walk } = await import("../src/walk.ts");
  const seen: Seen = { asked: 0, plain: false, covered: false, room: "/" };
  const phone = {
    show: vi.fn(),
    again: vi.fn(),
    hit: vi.fn(),
    keys: vi.fn(),
    focus: vi.fn(),
    open: vi.fn(() => Promise.resolve()),
    close: vi.fn((_stand: unknown, _keys: boolean, landed: () => void) => Promise.resolve().then(landed)),
  } satisfies PhoneHandle;
  const fetchIt = () => {
    seen.asked += 1;
    soon(() => {
      if (!comes()) return walk.phoneFell();
      walk.holdPhone(phone);
      walk.phoneIsUp();
    });
  };
  let isWanted = false;
  const nothing = () => undefined;
  const names: string[] = [];
  const walk = new Walk(pageOf("/"), {
    named: ({ path }) => void names.push(path),
    room: (id) => {
      seen.room = id;
      soon(walk.roomIsUp);
    },
    over: nothing,
    covered: (on) => void (seen.covered = on),
    lifted: nothing,
    wanted: () => {
      if (!isWanted) fetchIt();
      isWanted = true;
    },
    again: fetchIt,
    plain: (on) => void (seen.plain = on),
    world: nothing,
    ring: nothing,
    up: nothing,
  });
  const press = async (path: string) => {
    go(path);
    await walk.settle();
  };
  return { seen, phone, press, names, follow: walk.follow, go };
}

beforeEach(() => {
  vi.stubGlobal("history", { pushState: () => undefined, replaceState: () => undefined, state: null });
  vi.stubGlobal("requestAnimationFrame", (job: () => void) => after(0, job));
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("addEventListener", () => undefined);
  vi.stubGlobal("removeEventListener", () => undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe("The keypad is a file, and a file can fail to come", () => {
  test("It failed once: the next press asks again, and the phone opens as if nothing had been", async () => {
    let isBack = false;
    const { seen, phone, press } = await houseWith(() => isBack);
    await press("/get");
    expect(seen).toEqual({ asked: 1, plain: true, covered: true, room: "/" });
    isBack = true;
    await press("/prices");
    expect(seen).toEqual({ asked: 2, plain: false, covered: true, room: "/" });
    expect(phone.open).toHaveBeenCalledTimes(1);
    await press("/get");
    expect([seen.asked, phone.open.mock.calls.length]).toEqual([2, 1]);
  });

  test("It does not come at all: each page stands there in words, and the rooms still open", async () => {
    const { seen, press } = await houseWith(() => false);
    await press("/get");
    expect([seen.plain, seen.covered]).toEqual([true, true]);
    await press("/");
    expect([seen.plain, seen.covered, seen.room]).toEqual([false, false, "/"]);
    await press("/dave");
    expect([seen.plain, seen.covered, seen.room]).toEqual([false, false, "/dave"]);
    await press("/truth");
    expect([seen.plain, seen.covered, seen.room]).toEqual([true, true, "/dave"]);
  });
});

describe("The house follows the walk", () => {
  test("Each new address names the page and is told at once, the phone comes after that, and whoever has left hears nothing more", async () => {
    const { seen, phone, names, follow, go } = await houseWith(() => true);
    const tell = vi.fn(() => expect(phone.open).not.toHaveBeenCalled());
    const leave = follow(tell);
    go("/prices");
    expect([names, tell.mock.calls.length, seen.covered]).toEqual([["/", "/prices"], 1, false]);
    await vi.waitFor(() => expect(seen.covered).toBe(true));
    expect(phone.open).toHaveBeenCalledTimes(1);
    leave();
    go("/");
    expect([names.length, tell.mock.calls.length]).toEqual([2, 1]);
  });
});
