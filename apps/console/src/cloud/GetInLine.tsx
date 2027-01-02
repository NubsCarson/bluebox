// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / An address stands in line once, and only the owner lets somebody in while sign-ups are closed"
import { Input } from "@repo/ui";
import { useId, useState } from "react";
import { fieldText } from "./forms.ts";
import { AskForm, PressButton, Problem } from "./parts.tsx";
import { useWork } from "./state.ts";

const WHAT_WE_KEEP = "We keep your email address for this and nothing else. You get one mail when it is your turn. A link in it takes your address away again.";

export function GetInLine({ liquid = false }: { readonly liquid?: boolean }) {
  const [waits, setWaits] = useState("");
  const id = useId();
  const work = useWork();
  if (waits !== "") {
    return (
      <div role="status" data-lq={liquid ? "status-box" : undefined} className={liquid ? "flex flex-col gap-2" : "flex flex-col gap-2 rounded-lg bg-muted p-4"}>
        <p className="font-semibold">You are in line.</p>
        <p>
          When it is your turn, we write one mail to <span className="break-words">{waits}</span>. You changed your mind?{" "}
          <a href="/line#leave">Take my address away</a>
        </p>
      </div>
    );
  }
  return (
    <AskForm
      aria-label="Get in line"
      data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
      data-quint="getInLine"
      onAsk={(fields) => {
        const email = fieldText(fields, "email");
        work.run("POST /api/cloud/line", { asks: { email } }, () => setWaits(email));
      }}
      className={liquid ? "flex flex-col gap-3" : "flex flex-col gap-2"}
    >
      <label htmlFor={id} className="font-medium">
        Your email
      </label>
      {liquid ? (
        <>
          <Input id={id} name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" placeholder="Enter your email" />
          <PressButton submit strong size="lg" busy={work.busy}>
            Get in line
          </PressButton>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Input id={id} name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" className="min-w-0 flex-1 basis-44" />
          <PressButton submit strong busy={work.busy}>
            Get in line
          </PressButton>
        </div>
      )}
      <p className={liquid ? "text-center text-sm text-muted-foreground" : "text-sm text-muted-foreground"}>{WHAT_WE_KEEP}</p>
      <Problem message={work.problem} />
    </AskForm>
  );
}
