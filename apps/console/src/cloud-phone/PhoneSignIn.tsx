// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/free.md, "Story: Try one real call before I pay"
import { CLOUD_WORDS_VERSION } from "@bluebox/core";
import { Alert, Button, Checkbox, Input } from "@repo/ui";
import { useId, useState, useTransition } from "react";
import { Tick } from "../calls/parts.tsx";
import {
  formatPhoneDisplay,
  provisionDedicatedBlueboxNumber,
  startPhoneSignIn,
  verifyPhoneSignIn,
  type AccountPhoneNumber,
  type PhoneAuthStartResult,
  type PhoneAuthVerifyResult,
} from "./client.ts";

export interface PhoneSignInProps {
  readonly agentPairCode?: string;
  readonly onSignedIn: (verified: PhoneAuthVerifyResult, dedicated?: AccountPhoneNumber) => void;
}

export function PhoneSignIn({ agentPairCode, onSignedIn }: PhoneSignInProps) {
  const phoneId = useId();
  const codeId = useId();
  const yesId = useId();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<PhoneAuthStartResult | null>(null);
  const [asksForTheYes, setAsksForTheYes] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [verified, setVerified] = useState<PhoneAuthVerifyResult | null>(null);
  const [dedicated, setDedicated] = useState<AccountPhoneNumber | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, startTransition] = useTransition();

  const submitPhone = () => {
    const trimmed = phone.trim();
    if (trimmed === "") {
      setProblem("Enter your US mobile number to get a 6-digit code.");
      return;
    }
    setProblem("");
    startTransition(async () => {
      const reply = await startPhoneSignIn(trimmed, agentPairCode);
      if (!reply.ok) {
        setProblem(reply.refusal.message);
        return;
      }
      setChallenge(reply.gives);
      setCode("");
    });
  };

  const submitCode = () => {
    if (challenge === null) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setProblem("Enter the 6-digit code from your text message.");
      return;
    }
    if (asksForTheYes && !ticked) {
      setProblem("Tick the line first. Without it we cannot open an account.");
      return;
    }
    setProblem("");
    startTransition(async () => {
      const reply = await verifyPhoneSignIn(challenge.challengeId, digits, ticked ? CLOUD_WORDS_VERSION : undefined);
      if (!reply.ok && reply.refusal.error === "MUST_AGREE" && !asksForTheYes) {
        setAsksForTheYes(true);
        return;
      }
      if (!reply.ok) {
        setProblem(reply.refusal.message);
        return;
      }
      setVerified(reply.gives);
    });
  };

  const addDedicatedNumber = () => {
    setProblem("");
    startTransition(async () => {
      const reply = await provisionDedicatedBlueboxNumber({});
      if (!reply.ok) {
        setProblem(reply.refusal.message);
        return;
      }
      setDedicated(reply.gives.number);
    });
  };

  if (verified !== null) {
    return (
      <section aria-label="Phone verified" className="flex flex-col gap-5 rounded-xl border border-border bg-card p-6 shadow-md">
        <div className="flex items-start gap-3 rounded-xl border border-ok/40 bg-muted p-4">
          <Tick className="mt-0.5 size-5 text-ok" />
          <div className="flex flex-col gap-1">
            <p className="text-base font-semibold text-foreground">Phone number verified</p>
            <p className="text-sm text-muted-foreground">
              Signed in as {formatPhoneDisplay(verified.verifiedCallerId)}. Cloud calls require an active $9.99/mo plan (US numbers only, 1 call at a time).
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-foreground">Add a dedicated Bluebox number?</p>
            <span className="text-sm font-semibold text-info">$1.15/mo on Twilio</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Required for outbound calls on Twilio (unless verified in Twilio Outgoing Caller IDs) and for answering inbound calls, 1 call at a time.
          </p>
          {dedicated === null ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              loading={busy}
              onClick={addDedicatedNumber}
              className="w-full"
            >
              Get dedicated Bluebox number ($1.15/mo on Twilio)
            </Button>
          ) : (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-ok/40 bg-card px-3 py-2 text-sm text-foreground">
              <Tick className="text-ok" />
              <span>Dedicated Bluebox number ready: {formatPhoneDisplay(dedicated.e164)}</span>
            </div>
          )}
        </div>

        {problem === "" ? null : <Alert variant="destructive">{problem}</Alert>}

        <Button
          type="button"
          variant="primary"
          size="lg"
          disabled={busy}
          onClick={() => onSignedIn(verified, dedicated ?? undefined)}
          className="min-h-14 w-full text-lg font-semibold"
        >
          Open Cloud Phone
        </Button>
      </section>
    );
  }

  return (
    <section aria-label="Sign in with your phone" className="flex flex-col gap-5 rounded-xl border border-border bg-card p-6 shadow-md">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Sign in with your phone</h1>
        <p className="text-sm text-muted-foreground">
          Enter a US mobile number to get a 6-digit SMS code. No passwords, no audio recording.
        </p>
      </div>

      {challenge === null ? (
        <form
          aria-label="Send SMS sign-in code"
          onSubmit={(event) => {
            event.preventDefault();
            submitPhone();
          }}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor={phoneId} className="text-sm font-semibold text-foreground">
              US mobile number
            </label>
            <Input
              id={phoneId}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="(415) 555-0199"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="min-h-12 text-lg"
            />
          </div>
          {problem === "" ? null : <Alert variant="destructive">{problem}</Alert>}
          <Button type="submit" variant="primary" size="lg" loading={busy} className="min-h-14 w-full text-lg font-semibold">
            {busy ? "Sending code…" : "Send code"}
          </Button>
        </form>
      ) : (
        <form
          aria-label="Verify SMS code"
          onSubmit={(event) => {
            event.preventDefault();
            submitCode();
          }}
          className="flex flex-col gap-4"
        >
          <p role="status" className="text-sm text-muted-foreground">
            We sent a 6-digit code to <span className="font-semibold text-foreground">{challenge.phoneMasked}</span>.
          </p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={codeId} className="text-sm font-semibold text-foreground">
              6-digit code
            </label>
            <Input
              id={codeId}
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="min-h-12 text-center font-mono text-2xl tracking-widest"
            />
          </div>
          {asksForTheYes ? (
            <div className="flex items-start gap-3 text-sm text-foreground">
              <Checkbox id={yesId} checked={ticked} onCheckedChange={(checked) => setTicked(checked === true)} className="mt-0.5" />
              <label htmlFor={yesId}>
                I am 18 or older and I agree to the <a href="/terms" target="_blank" rel="noreferrer">terms</a> and the{" "}
                <a href="/privacy" target="_blank" rel="noreferrer">privacy page</a>.
              </label>
            </div>
          ) : null}
          {problem === "" ? null : <Alert variant="destructive">{problem}</Alert>}
          <Button type="submit" variant="primary" size="lg" loading={busy} className="min-h-14 w-full text-lg font-semibold">
            {busy ? "Verifying…" : "Verify and sign in"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="md"
            disabled={busy}
            onClick={() => {
              setChallenge(null);
              setCode("");
              setProblem("");
            }}
          >
            Use a different number
          </Button>
        </form>
      )}

      <div className="border-t border-border pt-4 text-center">
        <a href="/sign-in" className="text-sm text-info underline underline-offset-4">
          I already have an account with my email
        </a>
      </div>
    </section>
  );
}
