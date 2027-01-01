// spec/call/hold.md, "Story: Wait on hold and get through a menu / Whoever talks while Bluebox speaks is heard from the first word"
import { createRing, type PieceBehindUs } from "./ears.ts";
import { Hold } from "./rules.ts";
import { MS_A_STEP } from "./sound.ts";
import { createLineWatch } from "./watch.ts";

export function createBehindUs(rate: number, onPiece: (piece: PieceBehindUs) => void) {
  const samplesAStep = (rate * MS_A_STEP) / 1000;
  const kept = createRing(rate * Hold.secondsOfSoundKept);
  let weBeganAt = 0;
  let wentIntoTheEarsUntil = 0;

  const watch = createLineWatch({
    piece: ({ fromStep, toStep, isMusic }) => {
      if (isMusic) return;
      const from = Math.max(fromStep, wentIntoTheEarsUntil);
      wentIntoTheEarsUntil = toStep;
      onPiece({
        sound: kept.between(from * samplesAStep, toStep * samplesAStep),
        stepsAgo: watch.steps() - toStep,
        loudness: watch.loudnessOf(from, toStep),
        isWhole: from >= weBeganAt,
      });
    },
    step: () => undefined,
  });

  const hear = (sound: Int16Array, forTheWatch: Int16Array) => {
    kept.add(sound);
    watch.push(forTheWatch);
  };

  return {
    watch,
    hear,
    weBegin: (unfinished: Int16Array, forTheWatch: Int16Array) => {
      watch.forget();
      hear(unfinished, forTheWatch);
      weBeganAt = watch.steps();
    },
    weAreDone: (): Int16Array => {
      const since = watch.forget();
      return since === undefined ? new Int16Array(0) : kept.between(Math.max(since, wentIntoTheEarsUntil) * samplesAStep, kept.written());
    },
  };
}
