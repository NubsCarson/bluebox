// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / An address stands in line once, and only the owner lets somebody in while sign-ups are closed"
import { Input } from "@repo/ui";
import { useId, useState } from "react";
import { fieldText } from "./forms.ts";
import { GiantEmail } from "./GiantEmail.tsx";
import { AskForm, PressButton, Problem } from "./parts.tsx";
import { Handset } from "./PhoneStage.tsx";
import { useWork } from "./state.ts";

const WHAT_WE_KEEP = "We keep your email address for this and nothing else. You get one mail when it is your turn. A link in it takes your address away again.";

export function GetInLine({ stage = false }: { readonly stage?: boolean }) {
  const [waits, setWaits] = useState("");
  const id = useId();
  const work = useWork();
  const inLine = (
    <p>
      When it is your turn, we write one mail to <span className="break-words">{waits}</span>. You changed your mind? <a href="/line#leave">Take my address away</a>
    </p>
  );
  if (waits !== "") {
    return stage ? (
      <div data-ph="step" role="status">
        <div data-ph="middle">
          <p data-ph="big">
            You are in line.
            <Handset />
          </p>
        </div>
        <div data-ph="foot">
          <div data-ph="small">{inLine}</div>
        </div>
      </div>
    ) : (
      <div role="status" className="flex flex-col gap-2 rounded-lg bg-muted p-4">
        <p className="font-semibold">You are in line.</p>
        {inLine}
      </div>
    );
  }
  const join = (
    <PressButton submit strong size={stage ? "lg" : "md"} busy={work.busy}>
      Get in line
    </PressButton>
  );
  const problem = <Problem message={work.problem} />;
  return (
    <AskForm
      aria-label="Get in line"
      data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
      data-quint="getInLine"
      onAsk={(fields) => {
        const email = fieldText(fields, "email");
        work.run("POST /api/cloud/line", { asks: { email } }, () => setWaits(email));
      }}
      data-ph={stage ? "step" : undefined}
      className={stage ? undefined : "flex flex-col gap-2"}
    >
      {stage ? (
        <>
          <div data-ph="middle">
            <p data-ph="big" aria-hidden="true">
              Get in line.
              <Handset rings={work.busy} />
            </p>
            <GiantEmail id={id} label="Your email" />
          </div>
          <div data-ph="foot">
            <div data-ph="small">
              {problem}
              <p>We let people in a few at a time. No hold music while you wait.</p>
              <p>{WHAT_WE_KEEP}</p>
            </div>
            <div data-ph="key">{join}</div>
          </div>
        </>
      ) : (
        <>
          <label htmlFor={id} className="font-medium">
            Your email
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id={id} name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" className="min-w-0 flex-1 basis-44" />
            {join}
          </div>
          <p className="text-sm text-muted-foreground">{WHAT_WE_KEEP}</p>
          {problem}
        </>
      )}
    </AskForm>
  );
}
