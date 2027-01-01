import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const made: Context[] = [];
let isLikeAnIPhone = false;

class Param {
  value = 1;
  readonly goals: number[] = [];
  setValueAtTime(to: number) {
    this.value = to;
  }
  setTargetAtTime(to: number) {
    this.goals.push(to);
  }
  linearRampToValueAtTime() {
    return this;
  }
  exponentialRampToValueAtTime() {
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}
class Node_ {
  readonly gain = new Param();
  readonly threshold = new Param();
  readonly frequency = new Param();
  type = "";
  connect(to: unknown) {
    return to;
  }
  disconnect() {
    return undefined;
  }
  start() {
    started += 1;
  }
  stop() {
    return undefined;
  }
}
let started = 0;
class Context extends EventTarget {
  state = "suspended";
  currentTime = 0;
  readonly destination = {};
  readonly gains: Node_[] = [];
  constructor() {
    super();
    made.push(this);
  }
  createGain() {
    const node = new Node_();
    this.gains.push(node);
    return node;
  }
  createDynamicsCompressor() {
    return new Node_();
  }
  createOscillator() {
    return new Node_();
  }
  async resume() {
    const mayBeHeard = !isLikeAnIPhone || active;
    await Promise.resolve();
    if (!mayBeHeard) return;
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  }
  async suspend() {
    await Promise.resolve();
    this.state = "suspended";
    this.dispatchEvent(new Event("statechange"));
  }
}

let active = false;
let page: EventTarget;
let documentOf: EventTarget & { hidden: boolean };
const store = new Map<string, string>();

class Element_ {
  constructor(private readonly isSwitch: boolean) {}
  closest() {
    return this.isSwitch ? this : null;
  }
}
const press = (name: string, { on = new Element_(false), counts = true } = {}) => {
  active = counts;
  const event = new Event(name);
  Object.defineProperty(event, "target", { value: on });
  page.dispatchEvent(event);
  active = false;
};
const settle = async () => {
  await vi.advanceTimersByTimeAsync(1000);
};
const visit = async () => {
  vi.resetModules();
  page = new EventTarget();
  documentOf = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", documentOf);
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  return (await import("../src/sound.ts")).sound;
};

beforeEach(() => {
  vi.useFakeTimers();
  made.length = 0;
  started = 0;
  isLikeAnIPhone = false;
  store.clear();
  vi.stubGlobal("Element", Element_);
  vi.stubGlobal("AudioContext", Context);
  vi.stubGlobal("navigator", {
    get userActivation() {
      return { isActive: active };
    },
  });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the one sound switch", () => {
  test("is on from the start, and silent until somebody presses something", async () => {
    const sound = await visit();
    expect(sound.hearing).toBe("on");
    sound.ring();
    expect([sound.audio(), made.length, started]).toEqual([null, 0, 0]);
  });

  test("waits for the first press even where a browser would let it begin by itself", async () => {
    const sound = await visit();
    sound.ready();
    await made[0].resume();
    await settle();
    expect([sound.hearing, made[0].state, made[0].gains[0].gain.goals]).toEqual(["on", "suspended", []]);
    press("pointerdown");
    await settle();
    expect([sound.hearing, made[0].state]).toEqual(["live", "running"]);
  });

  test.each(["pointerdown", "touchend", "keydown", "click"])("wakes with the first %s anywhere, softly, and without the hold music", async (name) => {
    const sound = await visit();
    press(name);
    expect([sound.hearing, sound.music, made.length]).toEqual(["live", false, 1]);
    const [end] = made[0].gains;
    expect(end.gain.value).toBe(0);
    expect(end.gain.goals).toEqual([0.6]);
    sound.ring();
    expect(started).toBeGreaterThan(0);
    press("pointerdown");
    press("click");
    await settle();
    expect([made.length, end.gain.goals]).toEqual([1, [0.6]]);
  });

  test("waits on an iPhone until the finger lifts", async () => {
    isLikeAnIPhone = true;
    const sound = await visit();
    press("pointerdown", { counts: false });
    await settle();
    expect(sound.hearing).toBe("on");
    press("touchend");
    await settle();
    expect([sound.hearing, made[0].state]).toEqual(["live", "running"]);
  });

  test("says so when the browser does not let it be heard after all", async () => {
    isLikeAnIPhone = true;
    const sound = await visit();
    press("touchend");
    await Promise.resolve();
    made[0].state = "suspended";
    await settle();
    expect(sound.hearing).toBe("on");
  });

  test("the button as the very first press is quiet at once, and stays quiet on the next visit", async () => {
    const sound = await visit();
    press("pointerdown", { on: new Element_(true) });
    press("click", { on: new Element_(true) });
    expect(made.length).toBe(0);
    sound.set(false);
    press("pointerdown");
    await settle();
    expect([sound.hearing, made.length, store.get("bluebox-sound")]).toEqual(["off", 0, "off"]);

    const next = await visit();
    press("pointerdown");
    next.natural();
    next.ready();
    expect([next.hearing, next.audio(), made.length]).toEqual(["off", null, 0]);
  });

  test("switched on by hand it may have its music, and nothing is kept", async () => {
    store.set("bluebox-sound", "off");
    const sound = await visit();
    active = true;
    sound.set(true);
    active = false;
    await settle();
    expect([sound.hearing, sound.music, store.size]).toEqual(["live", true, 0]);
    sound.set(false);
    await settle();
    expect([sound.hearing, sound.music, made[0].state]).toEqual(["off", false, "suspended"]);
  });

  test("is silent in a tab nobody looks at, and comes back softly", async () => {
    const sound = await visit();
    press("pointerdown");
    await settle();
    documentOf.hidden = true;
    documentOf.dispatchEvent(new Event("visibilitychange"));
    await settle();
    sound.ring();
    expect([made[0].state, sound.audio(), started]).toEqual(["suspended", null, 0]);
    documentOf.hidden = false;
    documentOf.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect([made[0].state, sound.hearing, made[0].gains[0].gain.value]).toEqual(["running", "live", 0]);
  });

  test("is silent after the page was left", async () => {
    const sound = await visit();
    press("pointerdown");
    await settle();
    page.dispatchEvent(new Event("pagehide"));
    await settle();
    expect([made[0].state, sound.audio()]).toEqual(["suspended", null]);
  });

  test("switched off in one tab it is off in the others", async () => {
    const sound = await visit();
    press("pointerdown");
    store.set("bluebox-sound", "off");
    page.dispatchEvent(new Event("storage"));
    await settle();
    expect([sound.hearing, made[0].state]).toEqual(["off", "suspended"]);
  });

  test("stays off for this visit when the browser keeps nothing", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("nothing is kept");
      },
      removeItem: () => undefined,
    });
    const sound = await visit();
    press("pointerdown");
    sound.set(false);
    page.dispatchEvent(new Event("pagehide"));
    page.dispatchEvent(new Event("pageshow"));
    press("pointerdown");
    await settle();
    expect([sound.hearing, made[0].state]).toEqual(["off", "suspended"]);
  });
});
