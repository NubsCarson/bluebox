// spec/console/index.md, "Story: Type words and hear them in my voice"
import { SOUND_RATE, fromPcm } from "./sound.ts";
import { createStore } from "./store.ts";

export interface Playing {
  readonly what: string | null;
  readonly failed: string | null;
}

const SILENT: Playing = { what: null, failed: null };
const HEAD_START_SECONDS = 0.12;

let silence: () => void = () => undefined;

export const speaker = createStore<Playing>(SILENT, () => {
  stopSound();
});

export function stopSound(): void {
  silence();
  silence = () => undefined;
  if (speaker.get() !== SILENT) speaker.show(SILENT);
}

function loudOnPhones(): void {
  if ("audioSession" in navigator) Object.assign(navigator.audioSession as object, { type: "playback" });
}

export async function playSound(what: string, address: string): Promise<boolean> {
  stopSound();
  loudOnPhones();
  const sound = new Audio(address);
  let mine = true;
  silence = () => {
    mine = false;
    sound.pause();
  };
  sound.onended = () => {
    if (mine) stopSound();
  };
  speaker.show({ what, failed: null });
  try {
    await sound.play();
    return true;
  } catch {
    if (mine) {
      stopSound();
      speaker.show({ what: null, failed: what });
    }
    return false;
  }
}

export interface LiveSound {
  readonly add: (bytes: Uint8Array) => void;
  readonly end: () => void;
}

export function playLive(what: string): LiveSound {
  stopSound();
  loudOnPhones();
  const context = new AudioContext({ sampleRate: SOUND_RATE });
  void context.resume();
  let mine = true;
  let waiting = 0;
  let ended = false;
  let nextAt = 0;
  let half = new Uint8Array(0);
  silence = () => {
    mine = false;
    void context.close();
  };
  const finish = () => {
    if (mine && ended && waiting === 0) stopSound();
  };
  return {
    add: (bytes) => {
      if (!mine) return;
      const whole = new Uint8Array(half.length + bytes.length);
      whole.set(half);
      whole.set(bytes, half.length);
      const even = whole.length - (whole.length % 2);
      half = whole.slice(even);
      if (even === 0) return;
      const samples = fromPcm(whole.subarray(0, even));
      const piece = context.createBuffer(1, samples.length, SOUND_RATE);
      piece.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = piece;
      source.connect(context.destination);
      nextAt = Math.max(nextAt, context.currentTime + (nextAt === 0 ? HEAD_START_SECONDS : 0));
      source.start(nextAt);
      nextAt += piece.duration;
      waiting += 1;
      source.onended = () => {
        waiting -= 1;
        finish();
      };
      if (speaker.get().what !== what) speaker.show({ what, failed: null });
    },
    end: () => {
      ended = true;
      finish();
    },
  };
}
