// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/free.md, "Story: Try one real call before I pay"
import { Alert, Button, Input } from "@repo/ui";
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
  readonly onPreview?: () => void;
}

export function PhoneSignIn({ agentPairCode, onSignedIn, onPreview }: PhoneSignInProps) {
  const phoneId = useId();
  const codeId = useId();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<PhoneAuthStartResult | null>(null);
  const [verified, setVerified] = useState<PhoneAuthVerifyResult | null>(null);
  const [dedicated, setDedicated] = useState<AccountPhoneNumber | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, startTransition] = useTransition();

  const submitPhone = () => {
    const trimmed = phone.trim();
    if (trimmed === "") {
      setProblem("Enter your mobile number to get a 6-digit code.");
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
    setProblem("");
    startTransition(async () => {
      const reply = await verifyPhoneSignIn(challenge.challengeId, digits);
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
      const reply = await provisionDedicatedBlueboxNumber({ carrier: "telnyx" });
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
            <p className="text-base font-semibold text-foreground">Your number is verified for Caller ID ✓</p>
            <p className="text-sm text-muted-foreground">
              Outbound calls show {formatPhoneDisplay(verified.verifiedCallerId)}.
              {verified.freeCallEligible ? " Your 1 free call is ready." : ""}
            </p>
          </div>
        </div>

        {verified.agentPaired ? (
          <Alert variant="info">Agent pairing approved in your browser. Your paired agent can now claim its key.</Alert>
        ) : null}

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-foreground">Answer missed calls in parallel?</p>
            <span className="text-sm font-semibold text-info">$1/mo</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Add an optional dedicated Bluebox number so 10+ inbound callers can be answered at once with a clean carrier score.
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
              Get dedicated $1/mo Bluebox number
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
          One 6-digit SMS code signs you in and verifies your personal Caller ID automatically. No passwords, no audio recording.
        </p>
      </div>

      {agentPairCode === undefined || agentPairCode === "" ? null : (
        <Alert variant="info">Confirming phone sign-in in your browser for a paired agent request.</Alert>
      )}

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
              Mobile number (US or Canada)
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

      {onPreview === undefined ? null : (
        <div className="border-t border-border pt-4">
          <Button type="button" variant="outline" size="md" onClick={onPreview} className="w-full">
            Preview multi-call Cloud Phone
          </Button>
        </div>
      )}
    </section>
  );
}
