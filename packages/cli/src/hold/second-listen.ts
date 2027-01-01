// spec/call/hold.md, "Story: Wait on hold and get through a menu / A menu is heard to its end before a key is pressed"
import { missedChoices, missesAKey } from "./choices.ts";
import type { Turn, createEars } from "./ears.ts";
import { countWords, whoSaid } from "./words.ts";

const DID_NOT_WORK = "Some words of this menu were not heard, and hearing its sound once more did not work. Bluebox waits until the menu comes again.";

export interface HeardMenu {
  readonly words: string;
  readonly turns: readonly Turn[];
}

export function createSecondListen({ hearAgain, hasMissedWords }: Pick<ReturnType<typeof createEars>, "hearAgain" | "hasMissedWords">, log: (text: string) => void) {
  let isOn = false;
  let done: HeardMenu | undefined;

  const spanOf = ({ turns }: HeardMenu) => ({ fromStep: turns[0]?.fromStep ?? 0, toStep: turns.at(-1)?.toStep ?? 0 });
  const holesIn = (words: string) => missedChoices(words).length + (missesAKey(words) ? 1 : 0);
  const isBetter = (words: string, before: string) => whoSaid(words) === "menu" && (holesIn(words) < holesIn(before) || countWords(words) > countWords(before));

  return {
    isOn: () => isOn,
    isNeeded: (menu: HeardMenu): boolean => menu !== done && (holesIn(menu.words) > 0 || hasMissedWords(spanOf(menu))),
    to: async <Heard extends HeardMenu>(asked: Heard): Promise<{ readonly asked: Heard; readonly heard: Heard } | undefined> => {
      isOn = true;
      done = asked;
      try {
        const words = await hearAgain(spanOf(asked));
        if (!isBetter(words, asked.words)) return undefined;
        const heard = { ...asked, words };
        done = heard;
        return { asked, heard };
      } catch {
        log(DID_NOT_WORK);
        return undefined;
      } finally {
        isOn = false;
      }
    },
  };
}
