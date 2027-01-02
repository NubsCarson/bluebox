// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { CLOUD_LIMITS, CLOUD_WORDS_VERSION, isRecord, type AccountView, type MailGoesTo, type OfferView } from "@bluebox/core";
import { Alert, Checkbox, Input } from "@repo/ui";
import { useState } from "react";
import { keepHere, keptHere } from "../keep.ts";
import { takesNewPeople } from "../place.ts";
import { callCloud, type Reply } from "./client.ts";
import { fieldText } from "./forms.ts";
import { GiantEmail } from "./GiantEmail.tsx";
import { AskForm, LinkButton, NewTabLink, PressButton, Problem } from "./parts.tsx";
import { Handset } from "./PhoneStage.tsx";
import { passkeysWork, signInWithPasskey } from "./passkeys.ts";
import { useWork } from "./state.ts";
import { newDayWords } from "./words.ts";

const WRONG_CODE = "That code did not work. Look at it again, or ask for a new one.";

interface Sent {
  readonly email: string;
  readonly codeId: string;
}

function keepSent(sent: Sent | null): void {
  keepHere("tab closes", "code", sent === null ? null : JSON.stringify({ ...sent, until: Date.now() + CLOUD_LIMITS.signInCodeSeconds * 1000 }));
}

function sentBefore(): Sent | null {
  try {
    const kept = JSON.parse(keptHere("tab closes", "code") ?? "null") as unknown;
    if (!isRecord(kept)) return null;
    const { email, codeId, until } = kept;
    return typeof email === "string" && typeof codeId === "string" && typeof until === "number" && until > Date.now() ? { email, codeId } : null;
  } catch {
    return null;
  }
}

type WayIn = (agreed?: number) => Promise<Reply<AccountView>>;

// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / An account opens only after one yes to being 18 and to the terms"
function OneYes({ busy, stage, onYes, onNo }: { readonly busy: boolean; readonly stage: boolean; readonly onYes: () => void; readonly onNo: () => void }) {
  const [ticked, setTicked] = useState(false);
  const [forgot, setForgot] = useState(false);
  const tick = (
    <Checkbox id="agree" checked={ticked} invalid={forgot && !ticked} onCheckedChange={(checked) => setTicked(checked === true)} className={stage ? undefined : "mt-0.5"} />
  );
  const sentence = <label htmlFor="agree">I am 18 or older and I agree to the terms and the privacy page.</label>;
  const where = (
    <p className={stage ? undefined : "text-sm text-muted-foreground"}>
      Read them here: <NewTabLink href="/terms">terms</NewTabLink>, <NewTabLink href="/privacy">privacy page</NewTabLink>. We note the day of your yes. We ask again
      only when the words change.
    </p>
  );
  const missing = <Problem message={forgot && !ticked ? "Tick the line first. Without it we cannot open an account." : ""} />;
  const goOn = (
    <PressButton submit strong size="lg" busy={busy}>
      Go on
    </PressButton>
  );
  const notNow = (
    <PressButton quiet size="lg" off={busy} onPress={onNo}>
      Not now
    </PressButton>
  );
  return (
    <form
      aria-label="One last thing"
      data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
      data-quint="tryCode"
      action={() => (ticked ? onYes() : setForgot(true))}
      className={stage ? undefined : "flex flex-col gap-4"}
    >
      {stage ? (
        <>
          <div data-ph="middle">
            <p data-ph="big">One last thing</p>
            <div data-ph="yes">
              {tick}
              {sentence}
            </div>
            {missing}
          </div>
          <div data-ph="foot">
            <div data-ph="small">
              {where}
              <div data-ph="ways">{notNow}</div>
            </div>
            <div data-ph="key">{goOn}</div>
          </div>
        </>
      ) : (
        <>
          <p className="text-lg font-medium">One last thing</p>
          <div className="flex items-start gap-3">
            {tick}
            {sentence}
          </div>
          {where}
          {missing}
          <div className="flex flex-wrap gap-2">
            {goOn}
            {notNow}
          </div>
        </>
      )}
    </form>
  );
}

function NewHere() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p>New here? Get in line, and we write to you when it is your turn.</p>
      <LinkButton href="/line">Get in line</LinkButton>
    </div>
  );
}

// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / When no more sign-in mails go out, the page says so and shows the line"
function NoMailToday({ goesTo }: { readonly goesTo: MailGoesTo }) {
  if (goesTo === "Everybody") return null;
  return (
    <div className="flex flex-col gap-4">
      <Alert variant="info">
        {goesTo === "Nobody"
          ? "Our mails do not go out right now, so no code would reach you. If you switched on your face or fingerprint, you can still sign in with it. Otherwise try again later."
          : `So many new people came today that we send no more codes to new addresses until ${newDayWords()} your time. If you already have an account, your code still comes.`}
      </Alert>
      <NewHere />
    </div>
  );
}

const CODE_KEYS = [0, 1, 2, 3, 4, 5, 6, 7];

function CodeKeys({ value }: { readonly value: string }) {
  const typed = value.replace(/[^A-Za-z0-9]/g, "");
  return CODE_KEYS.map((key) => (
    <i key={key} aria-hidden="true" data-full={typed.length > key ? "" : undefined} data-next={typed.length === key ? "" : undefined}>
      {typed.charAt(key)}
    </i>
  ));
}

export function SignInForm({
  offer,
  onIn,
  stage = false,
}: {
  readonly offer: OfferView;
  readonly onIn: (person: AccountView) => string;
  readonly stage?: boolean;
}) {
  const [sent, setSent] = useState(sentBefore);
  const [codeDraft, setCodeDraft] = useState("");
  const [goesTo, setGoesTo] = useState(offer.mailGoesTo);
  const [waiting, setWaiting] = useState<{ readonly comeIn: WayIn } | null>(null);
  const work = useWork();
  const note = (next: Sent | null) => {
    keepSent(next);
    setSent(next);
    setCodeDraft("");
  };
  const enter = async (comeIn: WayIn, agreed?: number) => {
    const reply = await comeIn(agreed);
    if (!reply.ok && reply.refusal.error === "MUST_AGREE" && agreed === undefined) {
      setWaiting({ comeIn });
      return "";
    }
    if (!reply.ok) {
      setWaiting(null);
      return reply.refusal.message;
    }
    keepSent(null);
    return onIn(reply.gives);
  };
  const sendCode = (email: string) =>
    work.run("POST /api/cloud/codes", { asks: { email } }, ({ codeId, mailGoesTo }) => {
      setGoesTo(mailGoesTo);
      note({ email, codeId });
    });

  const tryCode = (codeId: string, code: string) =>
    work.attempt(() =>
      enter(async (agreed) => {
        const reply = await callCloud("POST /api/cloud/sessions", { asks: { codeId, code, ...(agreed === undefined ? {} : { agreed }) } });
        return !reply.ok && reply.refusal.error === "NOT_ALLOWED" ? { ok: false, refusal: { ...reply.refusal, message: WRONG_CODE } } : reply;
      }),
    );
  const isClosed = goesTo === "Everybody" && !offer.signupsOpen;
  const mayUsePasskey = passkeysWork() && sent === null;
  const problem = <Problem message={work.problem} />;
  const step = waiting !== null ? "yes" : sent === null ? "email" : "code";

  const yes =
    waiting === null ? null : (
      <OneYes busy={work.busy} stage={stage} onYes={() => work.attempt(() => enter(waiting.comeIn, CLOUD_WORDS_VERSION))} onNo={() => setWaiting(null)} />
    );
  const aboutCodes = offer.signupsOpen
    ? `No password. We send you a code to type in.${takesNewPeople({ offer }) ? " If you are new, the code opens your account." : ""}`
    : "New accounts are closed for now. If you already have one, or we let you in, we send you a code by email.";
  const sendIt = (
    <PressButton submit strong size="lg" busy={work.busy}>
      Send code
    </PressButton>
  );
  const passkey = (
    <PressButton off={work.busy} onPress={() => work.attempt(() => enter(signInWithPasskey))}>
      Use my face or fingerprint
    </PressButton>
  );
  const codeField = (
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
      value={codeDraft}
      onChange={(event) => setCodeDraft(event.currentTarget.value)}
      className={stage ? undefined : "font-mono tracking-widest"}
    />
  );
  const onItsWay =
    sent === null ? null : (
      <p role="status">
        If <span className="font-medium break-words">{sent.email}</span> can sign in, a code is on its way. It works once, for {String(CLOUD_LIMITS.signInCodeSeconds / 60)}{" "}
        minutes. Look in the spam folder too.
        {offer.signupsOpen ? "" : " New accounts are closed for now, so an email address without an account gets no code, except when we let it in."}
      </p>
    );
  const signIn = (
    <PressButton submit strong size="lg" busy={work.busy}>
      Sign in
    </PressButton>
  );
  const again =
    sent === null ? null : (
      <>
        <PressButton quiet size="sm" off={work.busy} onPress={() => sendCode(sent.email)}>
          Send a new code
        </PressButton>
        <PressButton quiet size="sm" onPress={() => note(null)}>
          Use another email
        </PressButton>
      </>
    );
  const words = (
    <>
      Read the <NewTabLink href="/terms">terms</NewTabLink> and <NewTabLink href="/privacy">what we keep about you</NewTabLink>.
    </>
  );

  if (stage) {
    return (
      <div data-ph="step" data-step={step}>
        {yes ??
          (sent === null ? (
            <AskForm
              aria-label="Get a code"
              data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
              data-quint="askCode"
              onAsk={(fields) => sendCode(fieldText(fields, "email"))}
            >
              <div data-ph="middle">
                <p data-ph="big" aria-hidden="true">
                  Who&apos;s calling?
                  <Handset rings={work.busy} />
                </p>
                <GiantEmail id="email" label="Your email" />
              </div>
              <div data-ph="foot">
                <div data-ph="small">
                  {problem}
                  <NoMailToday goesTo={goesTo} />
                  <p>{aboutCodes}</p>
                  {isClosed ? (
                    <p>
                      New here? <a href="/line">Get in line</a>, and we write to you when it is your turn.
                    </p>
                  ) : null}
                  {mayUsePasskey ? (
                    <p>
                      Been here before? {passkey}
                    </p>
                  ) : null}
                  <p>{words}</p>
                </div>
                <div data-ph="key">{sendIt}</div>
              </div>
            </AskForm>
          ) : (
            <AskForm
              key={sent.codeId}
              aria-label="Enter the code"
              data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
              data-quint="tryCode"
              onAsk={(fields) => tryCode(sent.codeId, fieldText(fields, "code"))}
            >
              <div data-ph="middle">
                <p data-ph="big" aria-hidden="true">
                  Check your mail.
                  <Handset rings />
                </p>
                <label htmlFor="code" className="sr-only">
                  Code from the email
                </label>
                <div data-ph="code">
                  <CodeKeys value={codeDraft} />
                  {codeField}
                </div>
              </div>
              <div data-ph="foot">
                <div data-ph="small">
                  {problem}
                  <NoMailToday goesTo={goesTo} />
                  {onItsWay}
                  <div data-ph="ways">{again}</div>
                </div>
                <div data-ph="key">{signIn}</div>
              </div>
            </AskForm>
          ))}
        {waiting === null ? null : problem}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {yes ??
        (sent === null ? (
          <AskForm
            aria-label="Get a code"
            data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
            data-quint="askCode"
            onAsk={(fields) => sendCode(fieldText(fields, "email"))}
            className="flex flex-col gap-3"
          >
            <label htmlFor="email" className="font-medium">
              Your email
            </label>
            <Input id="email" name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" />
            <p className="text-muted-foreground">{aboutCodes}</p>
            {sendIt}
          </AskForm>
        ) : (
          <AskForm
            key={sent.codeId}
            aria-label="Enter the code"
            data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
            data-quint="tryCode"
            onAsk={(fields) => tryCode(sent.codeId, fieldText(fields, "code"))}
            className="flex flex-col gap-3"
          >
            {onItsWay}
            <label htmlFor="code" className="font-medium">
              Code from the email
            </label>
            {codeField}
            {signIn}
            <div className="flex flex-wrap justify-center gap-2">{again}</div>
          </AskForm>
        ))}

      {problem}
      {waiting !== null ? null : (
        <>
          <NoMailToday goesTo={goesTo} />
          {isClosed ? (
            <div className="border-t border-border pt-5">
              <NewHere />
            </div>
          ) : null}
          {mayUsePasskey ? (
            <div className="flex flex-col gap-2 border-t border-border pt-5">
              {passkey}
              <p className="text-center text-sm text-muted-foreground">Only if you switched this on in your account before.</p>
            </div>
          ) : null}
          <p className="text-sm text-muted-foreground">{words}</p>
        </>
      )}
    </div>
  );
}
