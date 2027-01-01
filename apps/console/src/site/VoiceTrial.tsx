// spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"
import { CLOUD_VOICE_SCRIPT, type DemoAnswerView } from "@bluebox/core";
import { cn } from "@repo/ui";
import { Fragment, useRef, useState, useTransition, type ReactNode } from "react";
import { sayInDemo, startDemo } from "../cloud/client.ts";
import { count } from "./analytics.ts";
import { startTake, type Take } from "./mic.ts";
import { BUTTON, Bubble, FILLED } from "./Shell.tsx";

interface Trial {
  readonly id: string;
  readonly over: boolean;
  readonly secondsLeft: number;
  readonly turns: readonly DemoAnswerView[];
}

const LABEL = "text-sm font-semibold tracking-wide text-muted-foreground uppercase";
const PRESS = cn(BUTTON, FILLED, "self-start px-7 py-3.5 text-lg disabled:opacity-60");

export function VoiceTrial({ signUp }: { readonly signUp: ReactNode }) {
  const takeRef = useRef<Take | null>(null);
  const [busy, start] = useTransition();
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState("");
  const [trial, setTrial] = useState<Trial | null>(null);
  const last = trial?.turns.at(-1);

  const press = async (): Promise<void> => {
    setProblem("");
    if (takeRef.current === null) {
      try {
        takeRef.current = await startTake();
        setListening(true);
      } catch {
        setProblem("Bluebox cannot hear you. Allow the microphone, then press again.");
      }
      return;
    }
    const clip = await takeRef.current.stop();
    takeRef.current = null;
    setListening(false);
    if (trial === null) {
      const made = await startDemo(clip);
      if (!made.ok) {
        setProblem(made.refusal.message);
        return;
      }
      count("clone_trial_start");
      setTrial({ id: made.gives.id, over: false, secondsLeft: made.gives.secondsLeft, turns: [] });
      return;
    }
    const answer = await sayInDemo(trial.id, clip);
    if (answer.ok) {
      setTrial({ ...trial, over: answer.gives.secondsLeft <= 0, secondsLeft: answer.gives.secondsLeft, turns: [...trial.turns, answer.gives] });
    } else if (answer.refusal.error === "DEMO_OVER") {
      count("clone_trial_over");
      setTrial({ ...trial, over: true, secondsLeft: 0 });
    } else {
      setProblem(answer.refusal.message);
    }
  };

  return (
    <section aria-label="Try your own voice" className="flex flex-col gap-4 rounded-xl border border-border bg-card/70 p-5 shadow-lg backdrop-blur sm:p-7">
      {trial === null ? (
        <>
          <span className={LABEL}>Read this aloud</span>
          <p className="text-2xl leading-snug font-semibold text-balance">“{CLOUD_VOICE_SCRIPT}”</p>
          <p className="text-muted-foreground">Read only these words, as you would say them on the phone.</p>
        </>
      ) : (
        <>
          <span className={LABEL}>{trial.over ? "That was your voice" : "Now talk to yourself"}</span>
          <div role="log" aria-label="You and your copy" className="flex flex-col gap-2">
            {trial.turns.map((turn, at) => (
              <Fragment key={`${String(at)}-${turn.heard}`}>
                <Bubble mine small>
                  {turn.heard}
                </Bubble>
                <Bubble small>{turn.said}</Bubble>
              </Fragment>
            ))}
          </div>
          {last === undefined ? null : (
            <audio key={trial.turns.length} autoPlay controls aria-label="Your copy speaking" src={`data:audio/wav;base64,${last.sound}`} className="h-10 w-full" />
          )}
        </>
      )}
      {trial?.over === true ? (
        <>
          <p className="text-lg text-pretty">Sign up to keep your voice and make real calls with it. Your first 15 minutes are free.</p>
          {signUp}
        </>
      ) : trial === null ? (
        <button
          type="button"
          data-story='spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"'
          data-quint="mayStartDemo"
          disabled={busy}
          onClick={() => start(press)}
          className={PRESS}
        >
          {busy ? "One moment…" : listening ? "Stop and copy my voice" : "Record"}
        </button>
      ) : (
        <button
          type="button"
          data-story='spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"'
          data-quint="mayAnswerInDemo"
          disabled={busy}
          onClick={() => start(press)}
          className={PRESS}
        >
          {busy ? "One moment…" : listening ? "Send" : "Talk"}
        </button>
      )}
      {problem === "" ? null : (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {trial === null
          ? "Two minutes, free, no account. The copy is deleted afterwards."
          : trial.over
            ? "The trial copy of your voice is deleted."
            : `About ${String(trial.secondsLeft)} seconds left.`}
      </p>
    </section>
  );
}
