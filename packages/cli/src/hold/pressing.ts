// spec/call/hold.md, "Story: Wait on hold and get through a menu / Only phone keys are pressed, at most 12 at a time, and never a number that nobody wrote"
import type { Turn } from "./ears.ts";
import { keysInWords } from "./keys.ts";
import { Hold } from "./rules.ts";
import { MS_A_STEP } from "./sound.ts";
import { countWords, isShort, placeIn, whoSaid } from "./words.ts";

const SOON_AFTER_A_KEY_MS = 15_000;
const STEPS_BEFORE_A_VOICE = 10;
const MOST_WORDS_OF_SOMEBODY_ELSE = 3;
const MOST_WORDS_A_SECOND = 6;
const BEGINS_A_CHOICE = /^(?:for|to|if|or|and|press)\b/i;
const NO_MENU = { words: "", heardUntil: 0, untilStep: 0 };

function soundsLikeAMenu(words: string): boolean {
  return whoSaid(words) !== "person" && (!isShort(words, MOST_WORDS_OF_SOMEBODY_ELSE) || whoSaid(words) === "menu" || BEGINS_A_CHOICE.test(words.trim()));
}

export function createKeypad(options: {
  readonly press: (keys: string) => Promise<Hold.KeysWent>;
  readonly trouble: (cause: unknown) => void;
  readonly show: (line: string) => void;
  readonly now: () => number;
  readonly steps: () => number;
}) {
  const { now, steps } = options;
  let isPressing = false;
  let pressedAtMs = Number.NEGATIVE_INFINITY;
  let pressedAtStep = Number.NEGATIVE_INFINITY;
  let oldMenu = NO_MENU;
  const press = async (keys: string): Promise<void> => {
    isPressing = true;
    pressedAtStep = steps() - STEPS_BEFORE_A_VOICE;
    try {
      if (Hold.mayNameTheKeys(await options.press(keys))) options.show(keysInWords(keys));
    } catch (cause: unknown) {
      options.trouble(cause);
    } finally {
      isPressing = false;
      pressedAtMs = now();
    }
  };
  return {
    press: (keys: string, menu: string) => {
      oldMenu = { words: menu, heardUntil: 0, untilStep: steps() };
      void press(keys);
    },
    hasJustPressed: () => now() - pressedAtMs < SOON_AFTER_A_KEY_MS,
    isOfTheOldMenu: ({ words, fromStep, toStep }: Turn): boolean => {
      if (!soundsLikeAMenu(words)) return false;
      const place = placeIn(oldMenu.words, words);
      const secondsSinceTheKey = ((steps() - pressedAtStep) * MS_A_STEP) / 1000;
      const wasSaidSince = fromStep >= pressedAtStep && countWords(words) <= MOST_WORDS_OF_SOMEBODY_ELSE + secondsSinceTheKey * MOST_WORDS_A_SECOND;
      const goesOn = place !== undefined && place.from > oldMenu.heardUntil && (fromStep - oldMenu.untilStep) * MS_A_STEP < Hold.menuPauseMillis;
      if (Hold.mayPressAgain(wasSaidSince && !goesOn, false)) {
        oldMenu = NO_MENU;
        return false;
      }
      if (goesOn) oldMenu = { ...oldMenu, heardUntil: place.to, untilStep: toStep };
      return true;
    },
    mayPress: (): boolean => Hold.mayPressAgain(true, isPressing),
  };
}
