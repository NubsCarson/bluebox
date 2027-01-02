// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go"
import { computePcm16Rms, concatPcm16 } from "@bluebox/voice";
import { KEEPER_RATE, createSteadyRate } from "../hold/line-sound.ts";
import { LINE_RATE, MS_A_STEP } from "../hold/sound.ts";
import { createLineWatch } from "../hold/watch.ts";

const SAMPLES_A_STEP = (KEEPER_RATE * MS_A_STEP) / 1000;
const KEPT_SAMPLES = KEEPER_RATE * 30;
const SOFTEST_WORDS = 0.004;
const LOUD_ENOUGH = 16_000;
const MOST_GAIN = 60;

export interface PieceOfTheLine {
  readonly sound: Int16Array;
  readonly isMusic: boolean;
}

export interface PiecesOfTheLine {
  readonly hear: (sound: Int16Array) => void;
  readonly goOnBehind: (notSaidYet: Int16Array) => void;
  readonly leaveItToTheLiveEars: () => void;
  readonly theyTalk: () => boolean;
}

function loudEnough(sound: Int16Array): Int16Array {
  const peak = sound.reduce((most, sample) => Math.max(most, Math.abs(sample)), 1);
  const gain = Math.min(MOST_GAIN, LOUD_ENOUGH / peak);
  return gain <= 1 ? sound : sound.map((sample) => Math.round(sample * gain));
}

function createKeptSound() {
  let parts: readonly Int16Array[] = [];
  let first = 0;
  let written = 0;
  return {
    written: () => written,
    add: (sound: Int16Array) => {
      parts = [...parts, sound];
      written += sound.length;
      for (const oldest of parts) {
        if (written - first - oldest.length < KEPT_SAMPLES) break;
        first += oldest.length;
        parts = parts.slice(1);
      }
    },
    between: (from: number, to: number): Int16Array => concatPcm16(parts).slice(Math.max(0, from - first), Math.max(0, to - first)),
  };
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go"
export function cutTheLineIntoPieces(onPiece: (piece: PieceOfTheLine) => void): PiecesOfTheLine {
  const kept = createKeptSound();
  const forTheWatch = createSteadyRate(KEEPER_RATE, LINE_RATE);
  let isNeeded = true;
  let notHeardSince: number | undefined;
  let heardUntil = 0;
  let talkedUntil = 0;

  const give = (from: number, to: number, isMusic: boolean) => {
    const begin = Math.max(heardUntil, Math.min(from, notHeardSince ?? from));
    notHeardSince = undefined;
    if (begin >= to) return;
    heardUntil = to;
    onPiece({ sound: loudEnough(kept.between(begin, to)), isMusic });
  };

  const watch = createLineWatch({
    piece: ({ fromStep, toStep, isMusic }) => {
      talkedUntil = toStep * SAMPLES_A_STEP;
      if (isNeeded) give(fromStep * SAMPLES_A_STEP, talkedUntil, isMusic);
    },
    step: () => undefined,
  });
  const theyTalk = () => watch.voiceSince() !== undefined;

  return {
    hear: (sound) => {
      kept.add(sound);
      watch.push(forTheWatch(Float32Array.from(sound, (sample) => sample / 32_768)));
    },
    goOnBehind: (notSaidYet) => {
      const since = Math.max(heardUntil, kept.written() - notSaidYet.length);
      isNeeded = true;
      if (theyTalk()) notHeardSince = since;
      else if (talkedUntil > since || computePcm16Rms(notSaidYet) >= SOFTEST_WORDS) give(since, kept.written(), false);
    },
    leaveItToTheLiveEars: () => {
      isNeeded = false;
      notHeardSince = undefined;
      heardUntil = kept.written();
    },
    theyTalk,
  };
}
