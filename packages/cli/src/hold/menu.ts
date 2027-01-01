// spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { keyThatPlaysItAgain, missedChoices } from "./choices.ts";
import { AN_OFFER_IS_TAKEN, NOT_HEARD_WHAT_FOR, NOT_NAMED, NOT_THE_TRUTH, NO_MENU, ONLY_PLAYS_IT_AGAIN, TOO_LONG_FOR_A_MACHINE, UNKNOWN_NAME, UNKNOWN_NUMBER, isShortEnoughForAMachine, keysNamed, readMenuAnswer, saysAnUnknownNumber, takesAnOffer, whyNotPressed } from "./keys.ts";
import { saysANameNobodyWrote } from "./names.ts";
import { menuPrompt } from "./prompts.ts";
import { Hold } from "./rules.ts";
import { tellsToStay } from "./words.ts";

const ASKS_FOR_ONE_MENU = 3;
const TRIES = 2;
const MOST_PRESSED_TOLD = 6;
const TODAY = new Intl.DateTimeFormat("en-US", { dateStyle: "full" });

export type MenuStep =
  | { readonly kind: "person" }
  | { readonly kind: "wait" }
  | { readonly kind: "say"; readonly words: string }
  | { readonly kind: "press"; readonly keys: string };

export interface Asked {
  readonly said: string;
  readonly before?: string;
  readonly mayBeAMenu: boolean;
  readonly isOver: boolean;
}

export function createMenuDesk(options: {
  readonly errand: string;
  readonly isTrue: (words: string) => boolean;
  readonly think: (prompt: string, said: string) => Promise<string>;
}) {
  const { errand } = options;
  const answered = new Map<string, number>();
  let pressed: readonly { readonly keys: string; readonly said: string }[] = [];
  let asks = 0;
  let timesPlayedAgain = 0;

  const look = (said: string) => ({ said, named: [...keysNamed(said)], missed: missedChoices(said), again: keyThatPlaysItAgain(said) });

  const mayChoose = (key: string, { missed, again }: ReturnType<typeof look>, nothingElseFits: boolean): boolean =>
    Hold.keyMayBeChosen(!missed.includes(key), key === again, missed.length > 0, nothingElseFits, timesPlayedAgain);

  const read = (text: string, menu: ReturnType<typeof look>, mayBeAMenu: boolean, nothingElseFits: boolean): MenuStep | { readonly kind: "not-allowed"; readonly why: string } => {
    const { said, named, missed } = menu;
    const answer = readMenuAnswer(text);
    if (!mayBeAMenu && (answer.kind === "keys" || answer.kind === "words")) return { kind: "not-allowed", why: NO_MENU };
    if (answer.kind === "keys") {
      if (takesAnOffer(answer.keys, said)) return { kind: "not-allowed", why: AN_OFFER_IS_TAKEN };
      if (!mayChoose(answer.keys, menu, nothingElseFits)) return { kind: "not-allowed", why: missed.includes(answer.keys) ? NOT_HEARD_WHAT_FOR : ONLY_PLAYS_IT_AGAIN };
      const why = whyNotPressed(answer.keys, { waits: true, errand, said });
      return why === "" ? { kind: "press", keys: answer.keys } : { kind: "not-allowed", why };
    }
    if (answer.kind === "person" && named.length > 0) return { kind: "wait" };
    if (answer.kind !== "words") return answer;
    const { words } = answer;
    if (!isShortEnoughForAMachine(words)) return { kind: "not-allowed", why: TOO_LONG_FOR_A_MACHINE };
    if (!options.isTrue(words)) return { kind: "not-allowed", why: NOT_THE_TRUTH };
    if (saysANameNobodyWrote(words, errand, said)) return { kind: "not-allowed", why: UNKNOWN_NAME };
    return saysAnUnknownNumber(words, errand, said) ? { kind: "not-allowed", why: UNKNOWN_NUMBER } : { kind: "say", words };
  };

  return {
    isWornOut: (said: string) => (answered.get(said) ?? 0) >= ASKS_FOR_ONE_MENU,
    ask: async ({ said, before = "", mayBeAMenu, isOver }: Asked): Promise<MenuStep> => {
      answered.set(said, (answered.get(said) ?? 0) + 1);
      const whole = `${before} ${said}`.trim();
      const menu = look(whole);
      const { named, missed, again } = menu;
      let why = "";
      for (let tries = 0; tries < TRIES; tries += 1) {
        asks += 1;
        const step = read(await options.think(menuPrompt({ errand, today: TODAY.format(), pressed, why, mayBeAMenu, isOver, named, missed }), whole), menu, mayBeAMenu, isOver && why === ONLY_PLAYS_IT_AGAIN);
        const isOnlyTheKeyThatIsLeft = why === NOT_NAMED && named.length === 1 && step.kind === "press";
        if (isOnlyTheKeyThatIsLeft) return { kind: "wait" };
        if (step.kind === "wait") break;
        if (step.kind !== "not-allowed") return step;
        ({ why } = step);
      }
      const mayPlayItAgain = isOver && missed.length > 0 && !tellsToStay(said) && again !== undefined && mayChoose(again, menu, false);
      return mayPlayItAgain ? { kind: "press", keys: again } : { kind: "wait" };
    },
    neverAgain: (said: string) => answered.set(said, ASKS_FOR_ONE_MENU),
    wasPressed: (keys: string, said: string) => {
      if (keyThatPlaysItAgain(said) === keys) timesPlayedAgain += 1;
      pressed = [...pressed, { keys, said }].slice(-MOST_PRESSED_TOLD);
    },
    asks: () => asks,
  };
}
