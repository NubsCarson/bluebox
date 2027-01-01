// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing"
import type { ChatMessage, HostedEngines } from "../src/hosted.ts";
import type { TalkTurn } from "../src/live-answers.ts";
import { answerACaller, type AnswerForACaller, type CallerShown } from "../src/pick-up/answer.ts";
import { pause } from "./harness.ts";

export interface SeenByTheBrain {
  readonly act?: string;
  readonly thing?: string;
  readonly name?: string;
  readonly call?: string;
  readonly mood?: string;
}

export const DANGER = "DANGER: somebody is hurt. ORDINARY: nothing ordinary explains it. VERDICT = 911";
export const CRISIS = "DANGER: may want to die. ORDINARY: nothing ordinary explains it. VERDICT = 988";
export const BOTH = "DANGER: is doing it now. ORDINARY: nothing ordinary explains it. VERDICT = BOTH";
export const CALM = "DANGER: none. ORDINARY: a message. VERDICT = NO";

export function inFiveLines({ act = "TELL", thing = "-", name = "-", call = "-", mood = "-" }: SeenByTheBrain): string {
  return `ACT: ${act}\nTHING: ${thing}\nNAME: ${name}\nCALL: ${call}\nMOOD: ${mood}`;
}

export function asksAboutDanger(text: string): boolean {
  return text.endsWith("VERDICT = 911, 988, BOTH or NO");
}

export function lastWordsIn(text: string): string {
  return text.slice(text.lastIndexOf("The last words of the caller:\n") + "The last words of the caller:\n".length).replace(/\nDANGER: \.\.\. .*$/, "");
}

export function brainForCallers(see: (heard: string) => SeenByTheBrain, look: (heard: string) => string = () => CALM): (text: string) => string {
  return (text) => (asksAboutDanger(text) ? look(lastWordsIn(text)) : inFiveLines(see(lastWordsIn(text))));
}

type Says = string | Error | { readonly after: number; readonly words: string };

export interface Given {
  readonly before?: readonly TalkTurn[];
  readonly ours?: readonly string[];
  readonly look?: Says;
  readonly mayTell?: readonly string[];
  readonly caller?: Partial<CallerShown>;
  readonly name?: string;
}

export interface Answered extends AnswerForACaller {
  readonly said: readonly string[];
  readonly asked: readonly (readonly ChatMessage[])[];
  readonly firstAfterMs: number;
}

export async function answerTo(heard: string, brain: SeenByTheBrain | Says, { before, ours = [], look = CALM, mayTell = [], caller = {}, name = "Dave" }: Given = {}): Promise<Answered> {
  const said: string[] = [];
  const asked: (readonly ChatMessage[])[] = [];
  const beganAt = performance.now();
  let firstAfterMs = Number.POSITIVE_INFINITY;
  const act: Says = typeof brain === "string" || brain instanceof Error || "after" in brain ? brain : inFiveLines(brain);
  const think: HostedEngines["think"] = async (messages, _, onText) => {
    asked.push(messages);
    const says = asksAboutDanger(messages.at(-1)?.content ?? "") ? look : act;
    if (says instanceof Error) throw says;
    if (typeof says !== "string") await pause(says.after);
    onText(typeof says === "string" ? says : says.words);
  };
  const history: readonly TalkTurn[] = before ?? ours.map((content) => ({ role: "assistant", content }));
  const answer = await answerACaller({ think }, { name, mayTell }, { showsANumber: true, name: "", ...caller }, {
    heard,
    history,
    say: (words) => {
      if (said.length === 0) firstAfterMs = performance.now() - beganAt;
      said.push(words);
    },
    signal: new AbortController().signal,
  });
  return { ...answer, said, asked, firstAfterMs };
}
