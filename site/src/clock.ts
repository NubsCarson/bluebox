import { Effect, Exit } from "effect";
import { make, type Host } from "vibelang-runtime/experimental/Animations";

const { nextFrame } = make(globalThis as unknown as Host);

export type CallOff = () => void;

function when<A>(moment: Effect.Effect<A>, then: (it: A) => void): CallOff {
  const callOff = Effect.runCallback(moment, { onExit: (exit) => void (Exit.isSuccess(exit) && then(exit.value)) });
  return () => callOff();
}

export const after = (ms: number, then: () => void) => when(Effect.sleep(ms), then);
export const onFrame = (then: (now: number) => void) => when(nextFrame, then);
export function every(ms: number, then: () => void): CallOff {
  let callOff = after(ms, function again() {
    callOff = after(ms, again);
    then();
  });
  return () => callOff();
}

export const wait = (ms: number) => new Promise<void>((done) => void after(ms, done));
export const frame = () => new Promise<void>((done) => void onFrame(() => done()));

const IN_TIME_MS = 40;
const inTime = Effect.gen(function* () {
  let last = yield* nextFrame;
  for (;;) {
    const now = yield* nextFrame;
    if (now - last <= IN_TIME_MS) return;
    last = now;
  }
});
export const whenQuiet = (ms: number, patience: number, then: () => void) => when(Effect.andThen(Effect.sleep(ms), Effect.timeoutOption(inTime, patience)), then);
