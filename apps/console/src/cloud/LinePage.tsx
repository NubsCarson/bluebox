// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / An address stands in line once, and only the owner lets somebody in while sign-ups are closed"
import { Button, Input } from "@repo/ui";
import { useState } from "react";
import type { PageProps } from "../pages.ts";
import { takesNewPeople } from "../place.ts";
import { fieldText } from "./forms.ts";
import { GetInLine } from "./GetInLine.tsx";
import "./liquid-auth.css";
import { LiquidAuthCard } from "./LiquidAuthFrame.tsx";
import { AskForm, HostedOnly, Page, PressButton, Problem } from "./parts.tsx";
import { useWork } from "./state.ts";

const LEAVES = /^#leave(?:=([A-Za-z0-9_-]{16,200}))?$/;

function AskForTheLink() {
  const [asked, setAsked] = useState("");
  const work = useWork();
  if (asked !== "") {
    return (
      <p role="status" data-lq="status-box" className="text-sm">
        If <span className="font-medium break-words">{asked}</span> is in line, a mail with a link is on its way. Look in the spam folder too.
      </p>
    );
  }
  return (
    <AskForm
      aria-label="Get the link that takes my address away"
      onAsk={(fields) => {
        const email = fieldText(fields, "email");
        work.run("POST /api/cloud/line/link", { asks: { email } }, () => setAsked(email));
      }}
      className="flex flex-col gap-3"
    >
      <label htmlFor="leave-email" className="font-medium">
        The address that is in line
      </label>
      <Input
        id="leave-email"
        name="email"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
        inputMode="email"
        placeholder="Enter your email"
      />
      <PressButton submit strong size="lg" busy={work.busy}>
        Send me the link
      </PressButton>
      <p className="text-sm text-muted-foreground">Only somebody who can read your mail can take your address away.</p>
      <Problem message={work.problem} />
    </AskForm>
  );
}

function Leave({ token }: { readonly token: string }) {
  const [isGone, setIsGone] = useState(false);
  const work = useWork();
  if (isGone) {
    return (
      <LiquidAuthCard ariaLabel="Your address is gone" signal="Line cleared" heading="Your address is gone">
        <p role="status" data-lq="status-box" className="text-sm">
          We forgot it. You get no mail from us.
        </p>
        <p data-lq="subcopy" className="text-center">
          Nobody can put it in line again. When everybody can sign up, you can still open an account with it.
        </p>
        <Button asChild size="lg" variant="outline" data-lq="pill-frost" className="w-full">
          <a href="/">Back to the start</a>
        </Button>
      </LiquidAuthCard>
    );
  }
  return (
    <LiquidAuthCard ariaLabel="Take my address away" signal="Leave the queue" heading="Take my address away">
      {token === "" ? null : (
        <>
          <p data-lq="subcopy" className="text-center">Then you are no longer in line, and we forget your address.</p>
          <div
            data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
            data-quint="leaveLine"
            className="flex flex-col"
          >
            <PressButton strong size="lg" busy={work.busy} onPress={() => work.run("POST /api/cloud/line/leave", { asks: { token } }, () => setIsGone(true))}>
              Take my address away
            </PressButton>
          </div>
          <Problem message={work.problem} />
        </>
      )}
      {token === "" || work.problem !== "" ? <AskForTheLink /> : null}
    </LiquidAuthCard>
  );
}

export default function LinePage({ address }: PageProps) {
  const [isLeaving, token = ""] = LEAVES.exec(address.hash) ?? [];
  return (
    <Page at="/line" liquid>
      <HostedOnly>
        {(offer) =>
          isLeaving !== undefined ? (
            <Leave token={token} />
          ) : takesNewPeople({ offer }) && offer.mailGoesTo === "Everybody" ? (
            <LiquidAuthCard ariaLabel="No line" signal="Line open · Pick right up" heading="There is no line">
              <p data-lq="subcopy" className="text-center">Bluebox is open. You can start right now.</p>
              <Button asChild size="lg" variant="primary" data-lq="pill-primary" className="w-full">
                <a href="/sign-in">Open my account</a>
              </Button>
            </LiquidAuthCard>
          ) : (
            <LiquidAuthCard
              ariaLabel="Get in line"
              signal="Queue open · Zero hold music"
              heading="Get in line"
              display="We let people in a few at a time."
            >
              <p data-lq="subcopy" className="text-center">No hold music while you wait.</p>
              <GetInLine liquid />
            </LiquidAuthCard>
          )
        }
      </HostedOnly>
    </Page>
  );
}
