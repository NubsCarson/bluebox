// spec/call/hold.md, "Story: Wait on hold and get through a menu / Every new person hears first for whom Bluebox calls, and it is not repeated while they talk"
import type { createListener } from "./listener.ts";
import { Hold } from "./rules.ts";
import { countWords, saysSomethingNew } from "./words.ts";

const STEPS_THE_EARS_ARE_BEHIND = 50;

export function createLastWords({ watch, hasANewVoiceSince }: ReturnType<typeof createListener>) {
  let before = { words: "", atStep: 0 };
  let talkedBehindUs = false;
  const isANewVoice = () => before.words === "" || talkedBehindUs || hasANewVoiceSince(before.atStep - STEPS_THE_EARS_ARE_BEHIND);
  const isALateOne = (words: string) => Hold.isALateLastWord(isANewVoice(), countWords(words), saysSomethingNew(words, before.words));
  return {
    note: (words: string) => {
      before = { words, atStep: watch.steps() };
      talkedBehindUs = false;
    },
    talkedBehindUs: () => {
      talkedBehindUs = true;
    },
    isALateOne,
    isOld: (words: string | undefined): boolean => (words === undefined ? !isANewVoice() : isALateOne(words)),
  };
}
