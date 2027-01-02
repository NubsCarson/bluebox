// spec/console/calls.md, "Story: Call somebody from my own phone / Go is the yes: the page shows whom it calls, waits a few seconds with a button to stop, and calls"
import { Textarea } from "@repo/ui";
import { useId } from "react";
import { Problem } from "../cloud/parts.tsx";
import { FREE_CALL_LENGTH } from "../cloud/words.ts";
import type { Home } from "./home-api.ts";
import { goOn, writeLine, writeLines, type HomeNow } from "./home.ts";
import { LastAnswers } from "./LastAnswers.tsx";
import { BigPress } from "./parts.tsx";
import { SavedWishes } from "./Saved.tsx";
import { isAboutTheIPhone, partThatChanges } from "./words.ts";

const EXAMPLES = ["A table for 4, Friday at 7", "Move my appointment to next week", "Ask what they want for dinner"] as const;
const FIELD =
  "h-auto min-h-0 resize-none overflow-hidden rounded-none border-0 bg-transparent p-0 leading-[1.05] break-words focus-visible:ring-0";

function goToTheLineThatIsNext(form: HTMLFormElement | null): void {
  const [who, what] = form?.querySelectorAll("textarea") ?? [];
  if (form === null || who === undefined || what === undefined) return;
  window.scrollTo({ top: 0 });
  const part = form.dataset.marks === "true" ? partThatChanges(what.value) : null;
  const wrong = form.dataset.wrong === "who" ? who : form.dataset.wrong === "what" ? what : undefined;
  const next = wrong ?? (who.value === "" && part === null ? who : what);
  next.focus({ preventScroll: true });
  if (part !== null && next === what) what.setSelectionRange(...part);
}

function Line({ name, hint, example, value, onWrite }: { readonly name: "Who" | "What"; readonly hint?: string; readonly example: string; readonly value: string; readonly onWrite: (words: string) => void }) {
  const nameId = useId();
  const hintId = useId();
  return (
    <label data-bbx="asked" className="group cursor-text">
      <span id={nameId} data-bbx="asks">
        {name}
      </span>
      <span
        data-text={value === "" ? example : value}
        className="grid *:[grid-area:1/1] after:invisible after:leading-[1.05] after:break-words after:whitespace-pre-wrap after:[grid-area:1/1] after:content-[attr(data-text)_'_'] "
      >
        <Textarea
          value={value}
          aria-labelledby={nameId}
          aria-describedby={hint === undefined ? undefined : hintId}
          rows={1}
          enterKeyHint={name === "Who" ? "next" : "enter"}
          autoComplete="off"
          placeholder={example}
          onChange={(event) => onWrite(event.target.value)}
          onKeyDown={(event) => {
            if (name === "What" || event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.closest("form")?.querySelectorAll("textarea")[1]?.focus();
          }}
          className={FIELD}
        />
      </span>
      {hint === undefined ? null : (
        <span id={hintId} data-bbx="hint">
          {hint}
        </span>
      )}
    </label>
  );
}

function TheTwoLines({ now, isNew }: { readonly now: HomeNow; readonly isNew: boolean }) {
  const { lines, pressed, isAsking, problem } = now;
  const busy = isAsking || pressed;
  return (
    <form
      ref={goToTheLineThatIsNext}
      data-marks={now.marksWhatChanges}
      data-wrong={now.wrongLine}
      aria-label="A new call"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) goOn();
      }}
      data-bbx="wish" className="flex flex-col gap-5"
    >
      <div>
        <Line name="Who" hint="A number, a name, or a place and its town." example="Luigi's in Brentwood" value={lines.who} onWrite={(who) => writeLine({ who })} />
        <Line name="What" example={EXAMPLES[0]} value={lines.what} onWrite={(what) => writeLine({ what })} />
      </div>
      <Problem message={problem} />
      {isAboutTheIPhone(problem) ? (
        <p className="text-lg">
          <a href="/call/help">What to try</a>
        </p>
      ) : null}
      <BigPress kind="blue" type="submit" loading={busy}>
        {busy ? "One moment…" : "Go"}
      </BigPress>
      {isNew ? <p className="text-lg text-pretty">Go calls them. You see who it is first, and you can stop it.</p> : null}
      {now.account?.freeCall === "ItIsThere" ? <p className="text-lg text-pretty">Your first call is free. {FREE_CALL_LENGTH}</p> : null}
    </form>
  );
}

function Examples({ who }: { readonly who: string }) {
  return (
    <section aria-label="Examples" className="flex flex-col gap-3">
      <p>Not sure? Tap one.</p>
      <div className="flex flex-wrap gap-2.5">
        {EXAMPLES.map((what) => (
          <BigPress key={what} kind="plain" className="min-h-12 w-auto rounded-full px-5 text-left text-lg font-medium" onClick={() => writeLines({ who, what })}>
            {what}
          </BigPress>
        ))}
      </div>
    </section>
  );
}

export function AskCall({ home, now }: { readonly home: Home; readonly now: HomeNow }) {
  const isNew = now.saved.length === 0 && home.errands.length === 0;
  return (
    <>
      <h1 tabIndex={-1} data-bbx="quiet" className="outline-none">
        Who should Bluebox call, and what for?
      </h1>
      <TheTwoLines key={now.marked} now={now} isNew={isNew} />
      {isNew && now.lines.what === "" ? <Examples who={now.lines.who} /> : null}
      <SavedWishes saved={now.saved} />
      <LastAnswers home={home} />
    </>
  );
}
