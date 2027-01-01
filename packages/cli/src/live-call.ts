// spec/call/quick.md, "Story: Answer at once, and only when they are done"
import { QuickRules } from "@bluebox/core";
import { Duration, Effect } from "effect";
import { callPrompt, openingAfter, type FirstWords } from "./first-words.ts";
import { onlyWords, promptAfter } from "./hold/attach.ts";
import { isRefusal } from "./hosted.ts";
import { ONE_MOMENT, SAY_AGAIN, SORRY_GOODBYE, SOUND_RATE, THANKS_GOODBYE, answersNothing, type HostedCall } from "./hosted-call.ts";
import { saidTwice, type LiveAsk, type TalkTurn } from "./live-answers.ts";
import { afterBeingCutOff } from "./live-going-on.ts";
import { endsWithAQuestion } from "./live-words.ts";
import { whoeverIsFirst } from "./live-second-try.ts";
import type { Mouth } from "./live-speaker.ts";
import { createLiveTalk, type LiveTalk, type LiveTalkHost, type ShortLines } from "./live-talk.ts";
import { onlyFittingText, theTruthFirst } from "./only-what-fits.ts";

const TICK_MS = 50;
const BYTES_A_MESSAGE = 9_600;
const MOST_TURNS_FOR_THE_BRAIN = 12;
const LIVE = "live-";

export const LINES_OF_A_TALK: ShortLines = {
  moment: ONE_MOMENT,
  stillThere: "Are you still there?",
  isItSettled: "Is that all set then?",
  goodbye: THANKS_GOODBYE,
  sayAgain: SAY_AGAIN,
  sorryGoodbye: SORRY_GOODBYE,
};

export interface AgentAnswer {
  readonly spoken: string;
  readonly endCall: boolean;
}

export interface LiveCallHost extends Pick<LiveTalkHost, "theySaid" | "weSaid" | "wordsAfterTrouble" | "answered" | "hangUp" | "tell" | "earsAreLate"> {
  readonly hosted: Pick<HostedCall, "answer" | "say">;
  readonly first: FirstWords;
  readonly task: string;
  readonly lineRate: number;
  readonly send: (message: Readonly<Record<string, unknown>>) => void;
  readonly isOver: () => boolean;
  readonly hasAnAgent: () => boolean;
  readonly askAgent: (heard: string, isADraft: boolean) => Promise<AgentAnswer | undefined>;
}

export function isLiveSpeech(id: string | undefined): boolean {
  return id?.startsWith(LIVE) === true;
}

export function mouthOverTheBridge(send: LiveCallHost["send"]): Mouth {
  let count = 0;
  return {
    announce: (text) => {
      count += 1;
      const id = `${LIVE}${String(count)}`;
      send({ type: "speak", id, text, rate: SOUND_RATE });
      return id;
    },
    sound: (id, pcm) => {
      for (let at = 0; at < pcm.byteLength; at += BYTES_A_MESSAGE) {
        send({ type: "sound", id, pcm: Buffer.from(pcm.subarray(at, at + BYTES_A_MESSAGE)).toString("base64") });
      }
    },
    end: (id) => send({ type: "said", id }),
    hush: () => send({ type: "hush" }),
  };
}

export function afterSayingItTwice(history: readonly TalkTurn[], who: string): string {
  const words = saidTwice(history, history.at(-1)?.content ?? "");
  if (words === "") return "";
  return `\nYou have said this twice now: "${words}" It does not help them, so do not say it again. Say that you will tell ${who === "" ? "the person you call for" : who}, thank them and say goodbye. [END_CALL]`;
}

// spec/call/quick.md, "Story: Answer at once, and only when they are done / A goodbye comes only after they settled it, and then Bluebox hangs up"
export function afterHalfASentence({ turn, heard }: Pick<LiveAsk, "turn" | "heard">): string {
  if (turn !== "TheyBrokeOff") return "";
  return `\nTheir last sentence stops in the middle, because the line lost the rest of it. You heard only: "${heard}" Ask only for the part that is missing, in one short question with the words you heard, such as "Sorry, from 9 to when?" Do not say it back as if it was all, and do not say goodbye.`;
}

async function after(ms: number, run: () => void): Promise<void> {
  await Effect.runPromise(Effect.sleep(Duration.millis(ms)));
  run();
}

function answerWith({ askAgent, first, hosted, task }: LiveCallHost): LiveTalkHost["think"] {
  const prompt = callPrompt(first, task);
  return async ({ heard, hello, history, brokenOff, turn, isADraft, say, isDropped, signal }) => {
    const truth = theTruthFirst(first, { heard, hello }, say);
    const agent = await askAgent(heard, isADraft);
    if (isDropped()) return { endCall: false };
    if (agent !== undefined) {
      truth.say(onlyFittingText(first, heard, agent.spoken, SAY_AGAIN));
      return agent;
    }
    const turns: readonly TalkTurn[] = history.at(-1)?.role === "user" ? history : [...history, { role: "user", content: heard }];
    const told = `${promptAfter(prompt, truth.said, hello !== "")}${afterSayingItTwice(history, first.callerName)}${afterHalfASentence({ turn, heard })}${afterBeingCutOff(brokenOff, heard)}`;
    const isTooLate = new AbortController();
    if (truth.said !== "") void after(QuickRules.questionComesAfterMillis, () => (truth.hasMore() ? undefined : isTooLate.abort()));
    try {
      const { endCall } = await whoeverIsFirst(
        (give: (sentence: string) => void, asked) => hosted.answer(told, turns.slice(-MOST_TURNS_FOR_THE_BRAIN), give, task, asked),
        (sentence) => (turn === "TheyBrokeOff" && !endsWithAQuestion(sentence) ? undefined : truth.say(onlyWords(sentence))),
        AbortSignal.any([signal, isTooLate.signal]),
        QuickRules.brainIsAskedAgainAfterMillis,
      );
      truth.finish();
      return { endCall, mayBeQuiet: truth.said !== "" || answersNothing(turns) };
    } catch (cause: unknown) {
      if (truth.said === "" || isRefusal(cause)) throw cause;
      truth.finish(true);
      return { endCall: false, mayBeQuiet: true };
    }
  };
}

export async function keepTime(talk: LiveTalk, isOver: () => boolean): Promise<void> {
  while (!talk.isOver() && !isOver()) {
    talk.tick();
    await Effect.runPromise(Effect.sleep(Duration.millis(TICK_MS)));
  }
  talk.close();
}

export function startLiveCall(call: LiveCallHost): LiveTalk {
  const talk = createLiveTalk({
    ...call,
    now: () => performance.now(),
    opening: { after: (heard) => openingAfter(call.first, heard), answersThem: call.first.asks },
    lines: LINES_OF_A_TALK,
    voiceRate: SOUND_RATE,
    makesDrafts: () => !call.hasAnAgent(),
    mouth: mouthOverTheBridge(call.send),
    think: answerWith(call),
    fetchSound: (words, onSound, signal) => whoeverIsFirst((give: (pcm: Uint8Array) => void, asked) => call.hosted.say(words, give, asked), onSound, signal, QuickRules.voiceIsAskedAgainAfterMillis),
  });
  void keepTime(talk, call.isOver);
  return talk;
}
