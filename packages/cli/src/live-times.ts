// spec/call/quick.md, "Story: Answer at once, and only when they are done / Where the time before an answer went stands in the log of the call"
interface Times {
  readonly doneAt?: number;
  readonly askedAt?: number;
  readonly wordsAt?: number;
  readonly soundAt?: number;
}

export interface TurnTimes {
  readonly theyWait: () => void;
  readonly take: (what: string) => void;
  readonly inWords: (lineIsQuietMs: number) => string;
}

export function createTurnTimes(now: () => number): TurnTimes {
  let times: Times = {};
  let isWaitedFor = false;
  const marks: Readonly<Record<string, () => Times>> = {
    draft: () => ({ askedAt: now() }),
    "thrown-away": () => ({ ...(times.doneAt === undefined ? {} : { doneAt: times.doneAt }) }),
    done: () => ({ doneAt: now(), askedAt: now() }),
    "done-with-a-draft": () => ({ ...times, doneAt: now() }),
    "first-words": () => ({ wordsAt: now(), ...times }),
    "first-sound": () => (times.wordsAt === undefined ? times : { soundAt: now(), ...times }),
  };
  return {
    theyWait: () => {
      isWaitedFor = true;
    },
    take: (what) => {
      times = marks[what]?.() ?? times;
    },
    inWords: (lineIsQuietMs) => {
      if (!isWaitedFor) return "";
      isWaitedFor = false;
      const { doneAt, askedAt, wordsAt, soundAt } = times;
      const theirQuietMs = Number.isFinite(lineIsQuietMs) ? lineIsQuietMs : now() - (doneAt ?? now());
      const lastWordAt = now() - theirQuietMs;
      times = {};
      const parts = [
        doneAt === undefined ? "" : `their turn was over after ${String(Math.max(0, Math.round(doneAt - lastWordAt)))}`,
        askedAt === undefined || wordsAt === undefined ? "" : `the brain took ${String(Math.round(wordsAt - askedAt))}`,
        wordsAt === undefined || soundAt === undefined ? "" : `the voice ${String(Math.round(soundAt - wordsAt))}`,
      ].filter((part) => part !== "");
      return `First sound ${String(Math.round(theirQuietMs))} ms after their last word${parts.length === 0 ? "" : ` (${parts.join(", ")})`}`;
    },
  };
}
