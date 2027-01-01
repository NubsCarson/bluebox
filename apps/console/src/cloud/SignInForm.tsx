// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { CLOUD_LIMITS, type AccountView, type OfferView } from "@bluebox/core";
import { Input } from "@repo/ui";
import { useState } from "react";
import { callCloud, type Reply } from "./client.ts";
import { fieldText } from "./forms.ts";
import { PressButton, Problem } from "./parts.tsx";
import { passkeysWork, signInWithPasskey } from "./passkeys.ts";
import { useWork } from "./state.ts";

const WRONG_CODE = "That code did not work. Look at it again, or ask for a new one.";

interface Sent {
  readonly email: string;
  readonly codeId: string;
}

export function SignInForm({ offer, onIn }: { readonly offer: OfferView; readonly onIn: (person: AccountView) => string }) {
  const [sent, setSent] = useState<Sent | null>(null);
  const work = useWork();
  const enter = (reply: Reply<AccountView>) => (reply.ok ? onIn(reply.gives) : reply.refusal.message);
  const sendCode = (email: string) => work.run("POST /api/cloud/codes", { asks: { email } }, ({ codeId }) => setSent({ email, codeId }));

  return (
    <div className="flex flex-col gap-5">
      {sent === null ? (
        <form
          aria-label="Get a code"
          data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
          data-quint="askCode"
          action={(fields) => sendCode(fieldText(fields, "email"))}
          className="flex flex-col gap-3"
        >
          <label htmlFor="email" className="font-medium">
            Your email
          </label>
          <Input id="email" name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" />
          <p className="text-muted-foreground">
            {offer.signupsOpen
              ? "No password. We send you a code to type in. If you are new, the code opens your account."
              : "New accounts are closed for now. If you already have one, we send you a code by email."}
          </p>
          <PressButton submit strong size="lg" busy={work.busy}>
            Send code
          </PressButton>
        </form>
      ) : (
        <form
          aria-label="Enter the code"
          data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
          data-quint="tryCode"
          action={(fields) => {
            const code = fieldText(fields, "code");
            work.attempt(async () => {
              const reply = await callCloud("POST /api/cloud/sessions", { asks: { codeId: sent.codeId, code } });
              return !reply.ok && reply.refusal.error === "NOT_ALLOWED" ? WRONG_CODE : enter(reply);
            });
          }}
          className="flex flex-col gap-3"
        >
          <p role="status">
            If <span className="font-medium break-words">{sent.email}</span> can sign in, a code is on its way. It works once, for{" "}
            {String(CLOUD_LIMITS.signInCodeSeconds / 60)} minutes. Look in the spam folder too.
          </p>
          <label htmlFor="code" className="font-medium">
            Code from the email
          </label>
          <Input
            id="code"
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            pattern="\s*(?:[A-Za-z2-9][\s\-]*){8}"
            title="Eight letters and digits"
            placeholder="ABCD-2345"
            className="font-mono tracking-widest"
          />
          <PressButton submit strong size="lg" busy={work.busy}>
            Sign in
          </PressButton>
          <div className="flex flex-wrap gap-2">
            <PressButton quiet size="sm" off={work.busy} onPress={() => sendCode(sent.email)}>
              Send a new code
            </PressButton>
            <PressButton quiet size="sm" onPress={() => setSent(null)}>
              Use another email
            </PressButton>
          </div>
        </form>
      )}

      <Problem message={work.problem} />

      {passkeysWork() && sent === null ? (
        <div className="flex flex-col gap-2 border-t border-border pt-5">
          <PressButton off={work.busy} onPress={() => work.attempt(async () => enter(await signInWithPasskey()))}>
            Use my face or fingerprint
          </PressButton>
          <p className="text-center text-sm text-muted-foreground">Only if you switched this on in your account before.</p>
        </div>
      ) : null}

      <p className="text-sm text-muted-foreground">
        Read the <a href="/terms">terms</a> and <a href="/privacy">what we keep about you</a>. Both are drafts.
      </p>
    </div>
  );
}
