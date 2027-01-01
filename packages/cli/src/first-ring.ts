// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / An iPhone that the Mac cannot reach is named, and never counts as somebody who did not pick up"
import { createLineReader, type LineEvent } from "./hold/line-sound.ts";
import { LINE_RATE, MS_A_STEP } from "./hold/sound.ts";
import { createLineWatch } from "./hold/watch.ts";

const STEPS_OF_A_REAL_VOICE = 1000 / MS_A_STEP;
const STEPS_OF_A_SOUND = 600 / MS_A_STEP;
const nothing = () => undefined;

export interface FirstRing {
  readonly take: (event: LineEvent) => void;
  readonly canHear: () => boolean;
  readonly wasHeard: () => boolean;
  readonly wasSilent: () => boolean;
  readonly onlyRang: () => boolean;
}

export function listenForTheFirstRing(onHeard: () => void): FirstRing {
  const watch = createLineWatch({ piece: nothing, step: nothing });
  let canHear = false;
  let hasRung = false;
  let hasMore = false;
  let hasSound = false;
  let hasListened = false;
  let quietAt = 0;
  let sounding = 0;
  const read = createLineReader((sound) => {
    const before = watch.steps();
    watch.push(sound);
    const heard = watch.heard();
    if (watch.silentMs() === 0) sounding += watch.steps() - before;
    if (heard !== "voice") quietAt = watch.steps();
    hasRung ||= heard === "ringing";
    hasMore ||= heard === "music" || heard === "gone" || watch.steps() - quietAt >= STEPS_OF_A_REAL_VOICE;
    if (hasSound || (!hasRung && !hasMore && sounding < STEPS_OF_A_SOUND)) return;
    hasSound = true;
    onHeard();
  }, LINE_RATE);
  return {
    take: (event) => {
      canHear ||= event.type === "ready";
      hasListened ||= event.type === "line";
      if (!hasMore) read(event);
    },
    canHear: () => canHear,
    wasHeard: () => hasSound,
    wasSilent: () => hasListened && !hasSound,
    onlyRang: () => hasRung && !hasMore,
  };
}
