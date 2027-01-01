// spec/call/quick.md, "Story: Answer at once, and only when they are done"
import { QuickRules, toErrorMessage } from "@bluebox/core";
import { asksForItAgain, onlyTheRest, type BrokenOff } from "./live-going-on.ts";
import { makeSpeech, type Speech } from "./live-speaker.ts";
import { endsWithAQuestion, hasWords, isAlike, isTheSameQuestion, saysBye, whatTheySaid, withoutGoodbye, type TheirTurn } from "./live-words.ts";

export interface TalkTurn {
  readonly role: "user" | "assistant";
  readonly content: string;
}

export interface LiveAsk {
  readonly heard: string;
  readonly hello: string;
  readonly history: readonly TalkTurn[];
  readonly brokenOff: BrokenOff | undefined;
  readonly isADraft: boolean;
  readonly say: (sentence: string) => void;
  readonly isDropped: () => boolean;
  readonly signal: AbortSignal;
}

export interface Answer {
  readonly turn: TheirTurn;
  readonly heard: readonly string[];
  readonly brokenOff: BrokenOff | undefined;
  readonly brain: AbortController;
  readonly said: string[];
  speeches: Speech<Answer>[];
  guess: string | undefined;
  isMade: boolean;
  isDropped: boolean;
  leftOutAGoodbye: boolean;
  endCall: boolean;
}

export interface Thought {
  readonly endCall: boolean;
  readonly mayBeQuiet?: boolean;
}

export interface AnswerHost {
  readonly lines: Readonly<Record<"goodbye" | "isItSettled" | "sayAgain", string>>;
  readonly think: (ask: LiveAsk) => Promise<Thought>;
  readonly tell: (what: string, detail: string) => void;
  readonly onSentence: (mine: Answer, speech: Speech<Answer>) => void;
  readonly onMade: (mine: Answer) => void;
  readonly onFailed: (mine: Answer, cause: unknown) => void;
}

export interface AnswerMaker {
  readonly begin: (ask: Pick<LiveAsk, "hello" | "history" | "brokenOff">, unanswered: readonly string[], guess: string | undefined) => Answer;
  readonly excuse: (words: string) => Answer;
  readonly finish: (mine: Answer, thought: Thought) => void;
}

export function saidTwice(history: readonly TalkTurn[], theySay: string): string {
  const [last, before] = history.filter(({ role }) => role === "assistant").map(({ content }) => content).reverse();
  const theyAskedBefore = history.findLast(({ role, content }, at) => role === "user" && !(at === history.length - 1 && content.endsWith(theySay)))?.content;
  const isTheSameAgain = last !== undefined && before !== undefined && isAlike(last, before) && theyAskedBefore !== undefined && isTheSameQuestion(theyAskedBefore, theySay);
  return isTheSameAgain ? last : "";
}

export function theirTurn(words: string, history: readonly TalkTurn[]): TheirTurn {
  return QuickRules.askedAgain(whatTheySaid(words), saidTwice(history, words) !== "");
}

export function forget(gone: Answer): void {
  gone.isDropped = true;
  gone.brain.abort();
  for (const speech of gone.speeches) speech.voice.abort();
}

export function createAnswerMaker(host: AnswerHost): AnswerMaker {
  const { lines } = host;

  const make = (heard: readonly string[], history: readonly TalkTurn[], guess: string | undefined, brokenOff?: BrokenOff): Answer => ({
    turn: theirTurn(heard.at(-1) ?? "", history),
    heard,
    brokenOff,
    brain: new AbortController(),
    said: [],
    speeches: [],
    guess,
    isMade: false,
    isDropped: false,
    leftOutAGoodbye: false,
    endCall: false,
  });

  const add = (mine: Answer, words: string) => {
    const speech = makeSpeech("answer", words, mine);
    mine.speeches.push(speech);
    host.onSentence(mine, speech);
  };

  // spec/call/quick.md, "Story: Answer at once, and only when they are done / A goodbye comes only after they settled it, and then Bluebox hangs up"
  const addSentence = (mine: Answer, sentence: string) => {
    if (mine.isDropped) return;
    const words = QuickRules.settlesIt(mine.turn) ? sentence : withoutGoodbye(sentence);
    mine.leftOutAGoodbye ||= words !== sentence;
    const isTheAnswerToAQuestion = mine.speeches.length === 0 && (mine.turn === "TheyAsk" || mine.turn === "TheyAskInVain");
    const next = mine.brokenOff === undefined ? words : onlyTheRest(mine.brokenOff, isTheAnswerToAQuestion || asksForItAgain(mine.heard.join(" ")), words);
    if (hasWords(next) && !mine.speeches.some((earlier) => isAlike(earlier.words, next))) add(mine, next);
  };

  const finish = (mine: Answer, { endCall: wantsToEnd, mayBeQuiet = false }: Thought) => {
    if (mine.isDropped) return;
    const whole = mine.speeches.map(({ words }) => words).join(" ");
    mine.endCall = QuickRules.hangsUp(mine.turn, wantsToEnd || saysBye(whole), endsWithAQuestion(whole));
    if (mine.endCall && !saysBye(whole)) add(mine, lines.goodbye);
    if (mine.speeches.length === 0 && !mayBeQuiet) add(mine, mine.leftOutAGoodbye ? lines.isItSettled : mine.brokenOff?.rest || lines.sayAgain);
    mine.isMade = true;
    host.onMade(mine);
  };

  return {
    finish,
    begin: ({ hello, history, brokenOff }, unanswered, guess) => {
      const heard = [...unanswered, ...(guess === undefined ? [] : [guess])];
      const mine = make(heard, history, guess, brokenOff);
      const made = host.think({
        heard: heard.join(" "),
        hello,
        history,
        brokenOff,
        isADraft: guess !== undefined,
        say: (sentence) => addSentence(mine, sentence),
        isDropped: () => mine.isDropped,
        signal: mine.brain.signal,
      });
      made.then(
        (thought) => finish(mine, thought),
        (cause: unknown) => {
          if (mine.isDropped) return;
          host.tell("brain-failed", toErrorMessage(cause));
          host.onFailed(mine, cause);
        },
      );
      return mine;
    },
    excuse: (words) => {
      const mine = make([], [], undefined);
      mine.speeches.push(makeSpeech("answer", words, mine));
      mine.isMade = true;
      return mine;
    },
  };
}
