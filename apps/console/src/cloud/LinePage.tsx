// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / An address stands in line once, and only the owner lets somebody in while sign-ups are closed"
import { useState, type ReactNode } from "react";
import type { PageProps } from "../pages.ts";
import { takesNewPeople } from "../place.ts";
import { fieldText } from "./forms.ts";
import { GetInLine } from "./GetInLine.tsx";
import { GiantEmail } from "./GiantEmail.tsx";
import { AskForm, HostedOnly, LinkButton, PressButton, Problem } from "./parts.tsx";
import { Handset, PhoneStage } from "./PhoneStage.tsx";
import { useWork } from "./state.ts";

const LEAVES = /^#leave(?:=([A-Za-z0-9_-]{16,200}))?$/;

function Said({ title, offHook = false, children, press }: { readonly title: string; readonly offHook?: boolean; readonly children: ReactNode; readonly press?: ReactNode }) {
  return (
    <section data-ph="step" aria-label={title}>
      <div data-ph="middle">
        <h1 data-ph="big">
          {title}
          <Handset offHook={offHook} />
        </h1>
      </div>
      <div data-ph="foot">
        <div data-ph="small">{children}</div>
        {press === undefined ? null : <div data-ph="key">{press}</div>}
      </div>
    </section>
  );
}

function AskForTheLink() {
  const [asked, setAsked] = useState("");
  const work = useWork();
  if (asked !== "") {
    return (
      <Said title="Check your mail.">
        <p role="status">
          If <span className="break-words">{asked}</span> is in line, a mail with a link is on its way. Look in the spam folder too.
        </p>
      </Said>
    );
  }
  return (
    <AskForm
      aria-label="Get the link that takes my address away"
      data-ph="step"
      onAsk={(fields) => {
        const email = fieldText(fields, "email");
        work.run("POST /api/cloud/line/link", { asks: { email } }, () => setAsked(email));
      }}
    >
      <div data-ph="middle">
        <h1 data-ph="big">Take my address away</h1>
        <GiantEmail id="leave-email" label="The address that is in line" />
      </div>
      <div data-ph="foot">
        <div data-ph="small">
          <Problem message={work.problem} />
          <p>Type the address that is in line. Only somebody who can read your mail can take it away.</p>
        </div>
        <div data-ph="key">
          <PressButton submit strong size="lg" busy={work.busy}>
            Send me the link
          </PressButton>
        </div>
      </div>
    </AskForm>
  );
}

function Leave({ token }: { readonly token: string }) {
  const [isGone, setIsGone] = useState(false);
  const work = useWork();
  if (isGone) {
    return (
      <Said
        title="Your address is gone"
        offHook
        press={
          <LinkButton href="/" strong size="lg">
            Back to the start
          </LinkButton>
        }
      >
        <p role="status">We forgot it. You get no mail from us.</p>
        <p>Nobody can put it in line again. When everybody can sign up, you can still open an account with it.</p>
      </Said>
    );
  }
  if (token === "" || work.problem !== "") {
    return (
      <>
        <Problem message={work.problem} />
        <AskForTheLink />
      </>
    );
  }
  return (
    <div data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"' data-quint="leaveLine" className="contents">
      <Said
        title="Hang up on us?"
        press={
          <PressButton strong size="lg" busy={work.busy} onPress={() => work.run("POST /api/cloud/line/leave", { asks: { token } }, () => setIsGone(true))}>
            Take my address away
          </PressButton>
        }
      >
        <p>Then you are no longer in line, and we forget your address.</p>
      </Said>
    </div>
  );
}

export default function LinePage({ address }: PageProps) {
  const [isLeaving, token = ""] = LEAVES.exec(address.hash) ?? [];
  return (
    <PhoneStage room={isLeaving === undefined ? "blue" : "black"} way={["/sign-in", "Sign in"]}>
      <HostedOnly>
        {(offer) =>
          isLeaving !== undefined ? (
            <Leave token={token} />
          ) : takesNewPeople({ offer }) && offer.mailGoesTo === "Everybody" ? (
            <Said
              title="There is no line"
              press={
                <LinkButton href="/sign-in" strong size="lg">
                  Open my account
                </LinkButton>
              }
            >
              <p>Bluebox is open. You can start right now.</p>
            </Said>
          ) : (
            <>
              <h1 className="sr-only">Get in line</h1>
              <GetInLine stage />
            </>
          )
        }
      </HostedOnly>
    </PhoneStage>
  );
}
