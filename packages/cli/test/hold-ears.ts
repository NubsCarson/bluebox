import type { Listen, LiveHeard } from "../src/hold/ears.ts";

const SAMPLES_A_STEP = 160;
const STARTS_AFTER = 22;
const DRAFT_AFTER = 5;
const ENDS_AFTER = 10;
const MISSES_NOTHING = 15;
const GOES_ON_AFTER = 10;

interface Part {
  readonly words: string;
  readonly fromStep: number;
  readonly toStep: number;
}

interface Sentence extends Part {
  readonly part: Part;
}

function sentencesOf(part: Part): readonly Sentence[] {
  const texts = part.words.split(/(?<=[.?!])\s+/);
  const letters = texts.reduce((sum, text) => sum + text.length, 0);
  let at = 0;
  return texts.map((words) => {
    const stepAt = (letter: number) => Math.round(part.fromStep + ((part.toStep - part.fromStep) * letter) / letters);
    const fromStep = stepAt(at);
    at += words.length;
    return { words, part, fromStep, toStep: stepAt(at) };
  });
}

export function createPretendEars(line: {
  readonly step: () => number;
  readonly parts: () => readonly Part[];
  readonly change: ((words: string) => string) | undefined;
  readonly endTurns: boolean;
  readonly lateSteps: number;
  readonly wordsLateSteps: number;
  readonly lateLastWord: string | undefined;
  readonly lastWordLateSteps: number;
}) {
  const known = new Map<Part, readonly Sentence[]>();
  const played = new Set<number>();
  const cutAt = new Map<Sentence, { readonly words: number; readonly step: number }>();
  const heard: string[] = [];
  let tell: ((heard: LiveHeard) => void) | undefined;
  let isOpen = false;
  let words: readonly string[] = [];
  let since = 0;
  let restsAt = Number.POSITIVE_INFINITY;
  let lastWord: { readonly atStep: number; readonly words: string } | undefined;
  let lines = 0;

  const withoutTheLastWord = (text: string): string => {
    const { lateLastWord: late } = line;
    if (late === undefined || !text.endsWith(` ${late}`)) return text;
    lastWord = { atStep: line.step() + line.lastWordLateSteps, words: late };
    return text.slice(0, -late.length).trim();
  };

  const endTheTurn = () => {
    if (!isOpen) return;
    isOpen = false;
    const said = words.join(" ");
    words = [];
    try {
      const text = withoutTheLastWord(line.change?.(said) ?? said);
      heard.push(text);
      tell?.(text === "" ? { kind: "nothing" } : { kind: "said", words: text });
    } catch (cause: unknown) {
      tell?.({ kind: "gone", cause });
    }
  };

  const heardOf = (sentence: Sentence): string => {
    const { words: text, fromStep, toStep } = sentence;
    const steps = Array.from({ length: toStep - fromStep }, (_, i) => fromStep + i);
    const first = steps.findIndex((step) => played.has(step));
    if (first < 0) return "";
    const tokens = text.split(" ");
    const missed = first <= MISSES_NOTHING ? 0 : Math.ceil((first / steps.length) * tokens.length);
    return tokens.slice(Math.max(missed, cutAt.get(sentence)?.words ?? 0)).join(" ");
  };

  const cutTheTurn = () => {
    const now = line.step() - line.lateSteps - line.wordsLateSteps;
    for (const sentence of [...known.values()].flat()) {
      const { fromStep, toStep } = sentence;
      if (!isOpen || now <= fromStep || now >= toStep + DRAFT_AFTER) continue;
      const tokens = heardOf(sentence).split(" ");
      const soFar = Math.floor(((now - fromStep) / (toStep - fromStep)) * tokens.length);
      words = [...words, ...tokens.slice(0, soFar)];
      cutAt.set(sentence, { words: (cutAt.get(sentence)?.words ?? 0) + soFar, step: now });
    }
    endTheTurn();
  };

  const listen: Listen = (onHeard) => {
    tell = onHeard;
    lines += 1;
    return {
      play: (sound) => {
        const now = line.step();
        for (let back = Math.round(sound.length / SAMPLES_A_STEP) - 1; back >= 0; back -= 1) played.add(now - back);
      },
      rest: () => {
        const lateSteps = line.lateSteps + line.wordsLateSteps;
        if (lateSteps === 0) cutTheTurn();
        else restsAt = line.step() + lateSteps;
      },
      close: () => {
        tell = undefined;
      },
    };
  };

  return {
    listen,
    heard,
    lines: () => lines,
    breakOff: (cause: Error = new Error("The line broke off.")) => {
      isOpen = false;
      words = [];
      tell?.({ kind: "gone", cause });
      tell = undefined;
    },
    hear: () => {
      if (line.step() >= restsAt) {
        restsAt = Number.POSITIVE_INFINITY;
        cutTheTurn();
      }
      if (lastWord !== undefined && line.step() >= lastWord.atStep) {
        const { words: text } = lastWord;
        lastWord = undefined;
        tell?.({ kind: "began" });
        tell?.({ kind: "said", words: text });
      }
      const now = line.step() - line.lateSteps;
      if (!played.has(now)) return;
      for (const part of line.parts()) if (part.words !== "" && !known.has(part)) known.set(part, sentencesOf(part));
      const sentences = [...known.values()].flat();
      for (const sentence of sentences) {
        const { fromStep, toStep } = sentence;
        const cut = cutAt.get(sentence);
        const startsAt = cut === undefined ? fromStep + STARTS_AFTER : cut.step + GOES_ON_AFTER;
        if (now === Math.min(startsAt, toStep + DRAFT_AFTER) && !isOpen && heardOf(sentence) !== "") {
          isOpen = true;
          since = now;
          tell?.({ kind: "began" });
        }
      }
      const written = now - line.wordsLateSteps;
      for (const sentence of sentences) {
        const { toStep } = sentence;
        if (written === toStep + DRAFT_AFTER) {
          const text = heardOf(sentence);
          if (text === "") continue;
          words = [...words, text];
          if (line.endTurns) tell?.({ kind: "draft", words: words.join(" ") });
        }
        const isAnotherTalking = sentences.some((other) => (other.part !== sentence.part || line.wordsLateSteps > 0) && other !== sentence && other.fromStep <= now && written < other.toStep);
        if (written === toStep + ENDS_AFTER && line.endTurns && !isAnotherTalking && since < now) endTheTurn();
      }
    },
  };
}
