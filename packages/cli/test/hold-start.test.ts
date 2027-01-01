import { expect, test } from "vitest";
import type { Listen } from "../src/hold/ears.ts";
import { createHoldKeeper } from "../src/hold/keeper.ts";
import { TALKERS, madeSpeech, quiet } from "./hold-sounds.ts";

const RATE = 8_000;
const PIECE_MS = 100;
const OPEN_AFTER_MS = 1_000;

function lineThatRangInSilence(listen?: Listen) {
  let clock = 0;
  const greeted: { readonly heard: string; readonly afterMs: number }[] = [];
  const nothing = () => undefined;
  const keeper = createHoldKeeper({
    now: () => clock,
    errand: "Ask for a table",
    holdMinutes: 0,
    openAfterMs: OPEN_AFTER_MS,
    rate: RATE,
    ...(listen === undefined ? {} : { listen }),
    isTrue: () => true,
    hear: () => Promise.resolve("Hello?"),
    think: () => Promise.resolve("[WAIT]"),
    greet: (heard) => greeted.push({ heard, afterMs: clock }),
    introduce: nothing,
    answer: nothing,
    theyStopped: nothing,
    heardNothing: nothing,
    log: nothing,
    say: nothing,
    sayGoodbye: nothing,
    press: () => Promise.resolve("AsSound"),
    show: nothing,
    recorded: nothing,
    finish: nothing,
    trouble: nothing,
  });
  const play = async (sound: Int16Array) => {
    const size = (RATE * PIECE_MS) / 1000;
    for (let at = 0; at < sound.length; at += size) {
      clock += PIECE_MS;
      keeper.sound(sound.slice(at, at + size));
      await Promise.resolve();
    }
  };
  return {
    greeted,
    play,
    pickUp: () => {
      clock = 0;
      keeper.pickedUp();
    },
  };
}

test('the silence before somebody picks up does not count, so their first hello is not talked over (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
  const hello = lineThatRangInSilence();
  await hello.play(quiet(3_000));
  hello.pickUp();
  await hello.play(quiet(700));
  expect(hello.greeted).toEqual([]);
  await hello.play(madeSpeech("Hello?", TALKERS.desk.made));
  await hello.play(quiet(2_500));
  expect(hello.greeted.map(({ heard }) => heard)).toEqual(["Hello?"]);

  const nobodyBegins = lineThatRangInSilence();
  await nobodyBegins.play(quiet(3_000));
  nobodyBegins.pickUp();
  await nobodyBegins.play(quiet(2_000));
  expect(nobodyBegins.greeted).toEqual([{ heard: "", afterMs: OPEN_AFTER_MS }]);
});

test('the live line is open before anybody picks up, and gets no sound until then (spec/call/hold.md, "Story: Wait on hold and get through a menu")', async () => {
  let lines = 0;
  let samples = 0;
  const line = lineThatRangInSilence(() => {
    lines += 1;
    return {
      play: (sound) => {
        samples += sound.length;
      },
      rest: () => undefined,
      close: () => undefined,
    };
  });
  await line.play(quiet(3_000));
  expect([lines, samples]).toEqual([1, 0]);
  line.pickUp();
  await line.play(madeSpeech("Hello?", TALKERS.desk.made));
  expect(lines).toBe(1);
  expect(samples).toBeGreaterThan(0);
});
