// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { CLOUD_LIMITS, type AccountView } from "@bluebox/core";
import { Field, Input } from "@repo/ui";
import { useState } from "react";
import { SystemWindow } from "../components/shared.tsx";
import type { PageProps } from "../pages.ts";
import { callCloud, type Reply } from "./client.ts";
import { fieldText } from "./forms.ts";
import { leaveTo, nextPage } from "./leave.ts";
import { AskForm, HostedOnly, Page, PageTitle, PressButton, Problem } from "./parts.tsx";
import { RobotCheck } from "./RobotCheck.tsx";
import { passkeysWork, signInWithPasskey } from "./passkeys.ts";
import { useWork } from "./state.ts";

const WRONG_CODE = "That code did not work. Look at it again, or ask for a new one.";

interface Sent {
  readonly email: string;
  readonly codeId: string;
}

export default function SignInPage({ address }: PageProps) {
  const [sent, setSent] = useState<Sent | null>(null);
  const [robotCheck, setRobotCheck] = useState("");
  const [asked, setAsked] = useState(0);
  const work = useWork();
  const next = nextPage(address.searchParams.get("next"));

  const enter = (reply: Reply<AccountView>) => (reply.ok ? leaveTo(next) : reply.refusal.message);
  const sendCode = (email: string) =>
    work.attempt(async () => {
      const reply = await callCloud("POST /api/cloud/codes", { asks: { email, robotCheck } });
      setAsked((before) => before + 1);
      if (!reply.ok) return reply.refusal.message;
      setSent({ email, codeId: reply.gives.codeId });
      return "";
    });

  return (
    <Page>
      <HostedOnly>
        {(offer) => (
          <SystemWindow title="Sign in" ariaLabel="Sign in" paneClassName="flex flex-col gap-5 p-5 sm:p-7">
            <PageTitle>{offer.signupsOpen ? "Sign in or open an account" : "Sign in"}</PageTitle>
            {offer.signupsOpen ? (
              <p>We send you a code by email. If you are new, the code opens your account. No password.</p>
            ) : (
              <p>New accounts are closed for now. If you already have one, we send you a code by email.</p>
            )}

            {sent === null ? (
              <AskForm
                aria-label="Get a code"
                data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
                data-quint="askCode"
                onAsk={(fields) => sendCode(fieldText(fields, "email"))}
                className="flex flex-col gap-2"
              >
                <Field label="Your email">
                  {(control) => <Input {...control} name="email" type="email" required maxLength={254} autoComplete="email" />}
                </Field>
                <div>
                  <PressButton submit strong busy={work.busy}>
                    Send code
                  </PressButton>
                </div>
              </AskForm>
            ) : (
              <AskForm
                key={sent.codeId}
                aria-label="Enter the code"
                data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
                data-quint="tryCode"
                onAsk={(fields) => {
                  const code = fieldText(fields, "code");
                  work.attempt(async () => {
                    const reply = await callCloud("POST /api/cloud/sessions", { asks: { codeId: sent.codeId, code } });
                    return !reply.ok && reply.refusal.error === "NOT_ALLOWED" ? WRONG_CODE : enter(reply);
                  });
                }}
                className="flex flex-col gap-2"
              >
                <p role="status">
                  If {sent.email} can sign in, a code is on its way. It works once, for{" "}
                  {String(CLOUD_LIMITS.signInCodeSeconds / 60)} minutes.
                </p>
                <Field label="Code from the email">
                  {(control) => (
                    <Input
                      {...control}
                      name="code"
                      required
                      autoFocus
                      autoComplete="one-time-code"
                      autoCapitalize="characters"
                      spellCheck={false}
                      pattern="\s*(?:[A-Za-z2-9][\s\-]*){8}"
                      title="Eight letters and digits"
                      invalid={work.problem === WRONG_CODE}
                      className="max-w-48"
                    />
                  )}
                </Field>
                <div className="flex flex-wrap gap-2">
                  <PressButton submit strong busy={work.busy}>
                    Sign in
                  </PressButton>
                  <PressButton busy={work.busy} onPress={() => sendCode(sent.email)}>
                    Send a new code
                  </PressButton>
                  <PressButton onPress={() => setSent(null)}>Use another email</PressButton>
                </div>
              </AskForm>
            )}

            {offer.robotCheck === null ? null : <RobotCheck key={asked} siteKey={offer.robotCheck} onAnswer={setRobotCheck} />}

            <Problem message={work.problem} />

            {passkeysWork() ? (
              <div className="flex flex-col items-start gap-2 border-t-2 border-border pt-4">
                <p>Already added a passkey?</p>
                <PressButton busy={work.busy} onPress={() => work.attempt(async () => enter(await signInWithPasskey()))}>
                  Sign in with a passkey
                </PressButton>
              </div>
            ) : null}

            <p className="text-muted-foreground">
              Read the <a href="/terms">terms</a> and <a href="/privacy">what we keep about you</a>. Both are drafts.
            </p>
          </SystemWindow>
        )}
      </HostedOnly>
    </Page>
  );
}
