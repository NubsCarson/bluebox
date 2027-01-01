// spec/call/quick.md, "Story: Answer at once, and only when they are done"
import { Duration, Effect } from "effect";
import { callPrompt, openingAfter, type FirstWords } from "./first-words.ts";
import { onlyWords, promptAfter } from "./hold/attach.ts";
import { ONE_MOMENT, SAY_AGAIN, SORRY_GOODBYE, SOUND_RATE, THANKS_GOODBYE, answersNothing, type HostedCall } from "./hosted-call.ts";
import { saidTwice, type TalkTurn } from "./live-answers.ts";
import { afterBeingCutOff } from "./live-going-on.ts";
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

export interface LiveCallHost extends Pick<LiveTalkHost, "theySaid" | "weSaid" | "wordsAfterTrouble" | "answered" | "hangUp" | "tell"> {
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

function answerWith({ askAgent, first, hosted, task }: LiveCallHost): LiveTalkHost["think"] {
  const prompt = callPrompt(first, task);
  return async ({ heard, hello, history, brokenOff, isADraft, say, isDropped, signal }) => {
    const truth = theTruthFirst(first, { heard, hello }, say);
    const agent = await askAgent(heard, isADraft);
    if (isDropped()) return { endCall: false };
    if (agent !== undefined) {
      truth.say(onlyFittingText(first, heard, agent.spoken, SAY_AGAIN));
      return agent;
    }
    const told = `${promptAfter(prompt, truth.said, hello !== "")}${afterSayingItTwice(history, first.callerName)}${afterBeingCutOff(brokenOff, heard)}`;
    const turns: readonly TalkTurn[] = history.at(-1)?.role === "user" ? history : [...history, { role: "user", content: heard }];
    const { endCall } = await hosted.answer(told, turns.slice(-MOST_TURNS_FOR_THE_BRAIN), (sentence) => truth.say(onlyWords(sentence)), task, signal);
    truth.finish();
    return { endCall, mayBeQuiet: truth.said !== "" || answersNothing(turns) };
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
    fetchSound: (words, onSound, signal) => call.hosted.say(words, onSound, signal),
  });
  void keepTime(talk, call.isOver);
  return talk;
}
