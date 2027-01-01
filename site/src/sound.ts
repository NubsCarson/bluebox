import { useSyncExternalStore } from "react";
import { after } from "./clock.ts";
import { quietly } from "./quietly.ts";
import type { Told } from "./told.ts";

export type Hearing = "off" | "on" | "live";
export interface Bus {
  readonly context: AudioContext;
  readonly out: GainNode;
  readonly leave: () => void;
}

const STORE = "bluebox-sound";
const SWITCH = ".bb-sound";
const FRIENDLY = 0.6;
const SOFTLY = 0.18;
const PATIENCE_MS = 600;

const wasOff = () => {
  try {
    return localStorage.getItem(STORE) === "off";
  } catch {
    return false;
  }
};
let isOn = typeof window === "undefined" || !wasOff();
let isAwake = false;
let isPressed = false;
let wantsMusic = false;
let hasLeft = false;
let isKept = true;
let context: AudioContext | null = null;
let end: GainNode | null = null;
let house: Bus | null = null;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
const isHere = () => !document.hidden && !hasLeft;

const build = () => {
  if (context || typeof AudioContext === "undefined") return;
  quietly(() => {
    const { audioSession } = navigator as unknown as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "ambient";
  });
  context = new AudioContext();
  end = context.createGain();
  end.gain.value = 0;
  end.connect(context.destination);
  context.addEventListener("statechange", heed);
  house = sound.bus();
};
const fade = (to: number, seconds: number) => {
  if (!context || !end) return;
  const { gain } = end;
  const now = context.currentTime;
  gain.cancelScheduledValues(now);
  if (to > 0) gain.setValueAtTime(0, now);
  gain.setTargetAtTime(to, now, seconds);
};
const up = () => {
  if (isAwake) return;
  isAwake = true;
  fade(FRIENDLY, SOFTLY);
  tell();
};
const heed = () => {
  if (!context || !isHere()) return;
  if (context.state === "running") {
    if (isOn && isPressed) up();
    else void context.suspend();
  } else if (isAwake) {
    isAwake = false;
    tell();
  }
};
const wake = (isSure: boolean) => {
  if (!isOn || !isHere()) return;
  isPressed = true;
  build();
  if (!context) return;
  if (context.state !== "running") {
    context.resume().catch(() => undefined);
    after(PATIENCE_MS, heed);
  }
  if (isSure) up();
};
const turn = (on: boolean) => {
  isOn = on;
  wantsMusic = false;
  if (!on) {
    isAwake = false;
    fade(0, 0.02);
    after(150, () => {
      if (!isOn) void context?.suspend();
    });
  }
  tell();
};

const clips = new Map<string, AudioBuffer>();
const files = new Map<string, Promise<AudioBuffer>>();

export const sound = {
  get hearing(): Hearing {
    return isOn ? (isAwake ? "live" : "on") : "off";
  },
  get live() {
    return isOn && isAwake;
  },
  get music() {
    return isOn && isAwake && wantsMusic;
  },
  set(on: boolean) {
    isKept = false;
    quietly(() => {
      if (on) localStorage.removeItem(STORE);
      else localStorage.setItem(STORE, "off");
      isKept = true;
    });
    turn(on);
    if (!on) return;
    wantsMusic = true;
    wake(true);
  },
  natural() {
    wake(navigator.userActivation?.isActive !== false);
  },
  ready() {
    if (isOn) build();
  },
  audio(): Bus | null {
    return isOn && isAwake && isHere() ? house : null;
  },
  bus(threshold = -24): Bus | null {
    if (!context || !end) return null;
    const own = context;
    const out = own.createGain();
    const lid = own.createDynamicsCompressor();
    lid.threshold.value = threshold;
    out.connect(lid).connect(end);
    const leave = () => {
      out.gain.setTargetAtTime(0, own.currentTime, 0.02);
      after(150, () => {
        out.disconnect();
        lid.disconnect();
      });
    };
    return { context: own, out, leave };
  },
  load(url: string) {
    let file = files.get(url);
    if (!file) {
      file = fetch(url)
        .then((answer) => answer.arrayBuffer())
        .then((bytes) => new OfflineAudioContext(1, 1, 48_000).decodeAudioData(bytes));
      files.set(url, file);
      file.then((clip) => clips.set(url, clip)).catch(() => files.delete(url));
    }
    return file;
  },
  clip: (url: string) => clips.get(url),
  ring(long = 0.4) {
    for (let at = 0; at < long; at += 0.052) {
      tone(1290, 1280, 0.12, 0.05, at, "triangle");
      tone(1612, 1604, 0.1, 0.04, at + 0.026, "triangle");
    }
  },
  thunk() {
    tone(150, 48, 0.16, 0.4);
    tone(1290, 1284, 0.5, 0.02, 0.01, "triangle");
  },
};

function tone(from: number, to: number, long: number, loud: number, at = 0, type: OscillatorType = "sine") {
  const now = sound.audio();
  if (!now) return;
  const start = now.context.currentTime + at;
  const voice = now.context.createOscillator();
  const gain = now.context.createGain();
  voice.type = type;
  voice.frequency.setValueAtTime(from, start);
  voice.frequency.exponentialRampToValueAtTime(to, start + long);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(loud, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0008, start + long);
  voice.connect(gain).connect(now.out);
  voice.start(start);
  voice.stop(start + long + 0.02);
}

if (typeof window !== "undefined") {
  const press = (event: Event) => {
    if (sound.audio() && context?.state === "running") return;
    if (event.target instanceof Element && event.target.closest(SWITCH)) return;
    const counts = navigator.userActivation?.isActive !== false;
    if (counts || event.type === "touchend" || event.type === "click") wake(counts);
  };
  for (const name of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) addEventListener(name, press, { capture: true, passive: true });

  const look = () => {
    if (!context || !isAwake) return;
    if (!isHere()) {
      void context.suspend();
      return;
    }
    fade(FRIENDLY, SOFTLY);
    context.resume().catch(() => undefined);
    after(PATIENCE_MS, heed);
  };
  const agree = () => {
    if (isKept && isOn === wasOff()) turn(!wasOff());
  };
  addEventListener("storage", agree);
  document.addEventListener("visibilitychange", look);
  addEventListener("pagehide", () => {
    hasLeft = true;
    look();
  });
  addEventListener("pageshow", () => {
    hasLeft = false;
    agree();
    look();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const live: Told = { get: () => sound.live, subscribe };
export const useSound = () => useSyncExternalStore(subscribe, () => sound.hearing, (): Hearing => "on");
