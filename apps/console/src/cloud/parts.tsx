import type { AccountView, OfferView } from "@bluebox/core";
import { Alert, Field, Input, cn, focusRing } from "@repo/ui";
import { useState, type ComponentProps, type ReactNode } from "react";
import { CopyButton } from "../components/CopyButton.tsx";
import { AppShell, SystemWindow } from "../components/shared.tsx";
import { hostedAddress, surroundings } from "../place.ts";
import { useResource, type Resource } from "../resource.ts";
import type { Reply } from "./client.ts";
import { fieldText } from "./forms.ts";
import { account, useWork } from "./state.ts";
import { parseDollars } from "./words.ts";

export function LinkButton({
  href,
  strong = false,
  children,
}: {
  readonly href: string;
  readonly strong?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <a
      href={href}
      data-sys="btn"
      className={cn("btn inline-block text-center text-foreground no-underline", strong && "btn-default", focusRing)}
    >
      {children}
    </a>
  );
}

export function PressButton({
  busy = false,
  strong = false,
  submit = false,
  answer,
  label,
  onPress,
  children,
  ...story
}: {
  readonly "data-story"?: string;
  readonly "data-quint"?: string;
  readonly busy?: boolean;
  readonly strong?: boolean;
  readonly submit?: boolean;
  readonly answer?: string;
  readonly label?: string;
  readonly onPress?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type={submit ? "submit" : "button"}
      name={answer === undefined ? undefined : "answer"}
      value={answer}
      aria-label={label}
      aria-busy={busy || undefined}
      {...story}
      disabled={busy}
      data-sys="btn"
      onClick={onPress}
      className={cn("btn", strong && "btn-default", focusRing)}
    >
      {children}
    </button>
  );
}

export function AskTwice({
  action,
  question,
  yes,
  busy,
  onYes,
}: {
  readonly action: ReactNode;
  readonly question: string;
  readonly yes: string;
  readonly busy: boolean;
  readonly onYes: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <PressButton label={question.replace(/\?.*$/s, "")} onPress={() => setAsking(true)}>
        {action}
      </PressButton>
    );
  }
  return (
    <div role="group" aria-label={question} className="flex w-full flex-col gap-3 border-2 border-border p-3">
      <p>{question}</p>
      <div className="flex flex-wrap gap-2">
        <PressButton
          busy={busy}
          onPress={() => {
            onYes();
            setAsking(false);
          }}
        >
          {yes}
        </PressButton>
        <button type="button" autoFocus data-sys="btn" onClick={() => setAsking(false)} className={cn("btn", focusRing)}>
          Keep it
        </button>
      </div>
    </div>
  );
}

export function Problem({ message }: { readonly message: string }) {
  return message === "" ? null : <Alert variant="destructive">{message}</Alert>;
}

export function AskForm({
  onAsk,
  ...props
}: Omit<ComponentProps<"form">, "action" | "onSubmit"> & { readonly onAsk: (fields: FormData, form: HTMLFormElement) => void }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(new FormData(event.currentTarget), event.currentTarget);
      }}
      {...props}
    />
  );
}

export function NameForm({
  label,
  button,
  hint,
  busy,
  onName,
}: {
  readonly label: string;
  readonly button: string;
  readonly hint: string;
  readonly busy: boolean;
  readonly onName: (name: string, form: HTMLFormElement) => void;
}) {
  return (
    <AskForm
      onAsk={(fields, form) => {
        const name = fieldText(fields, "name");
        if (name !== "") onName(name, form);
      }}
    >
      <Field label={label}>
        {(control) => (
          <div className="flex flex-wrap items-center gap-2">
            <Input {...control} name="name" required maxLength={60} placeholder={hint} autoComplete="off" className="min-w-0 flex-1 basis-44" />
            <PressButton submit busy={busy}>
              {button}
            </PressButton>
          </div>
        )}
      </Field>
    </AskForm>
  );
}

const NOT_AN_AMOUNT = "Write an amount in dollars, like 5 or 7.50.";

export function AmountForm<T>({
  label,
  set,
  show,
}: {
  readonly label: string;
  readonly set: (micros: number) => Promise<Reply<T>>;
  readonly show: (gives: T) => void;
}) {
  const work = useWork();
  return (
    <AskForm
      onAsk={(fields, form) => {
        const micros = parseDollars(fieldText(fields, "dollars"));
        work.attempt(async () => {
          if (micros === undefined) return NOT_AN_AMOUNT;
          const reply = await set(micros);
          if (!reply.ok) return reply.refusal.message;
          show(reply.gives);
          return "";
        }, form);
      }}
      className="flex flex-col gap-1.5"
    >
      <Field label={label}>
        {(control) => (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              {...control}
              name="dollars"
              required
              inputMode="decimal"
              autoComplete="off"
              invalid={work.problem === NOT_AN_AMOUNT}
              className="max-w-32"
            />
            <PressButton submit busy={work.busy}>
              Set the limit
            </PressButton>
          </div>
        )}
      </Field>
      <Problem message={work.problem} />
    </AskForm>
  );
}

export function Command({ name, text }: { readonly name: string; readonly text: string }) {
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <pre
        role="region"
        aria-label={name}
        tabIndex={0}
        data-sys="monaco"
        className="w-full overflow-x-auto border-2 border-border bg-card p-3"
      >
        <code>{text}</code>
      </pre>
      <CopyButton text={text} variant="subtle" ariaLabel={`Copy: ${name}`} />
    </div>
  );
}

export function ShownOnce({
  title,
  text,
  copyLabel,
  children,
}: {
  readonly title: string;
  readonly text: string;
  readonly copyLabel: string;
  readonly children: ReactNode;
}) {
  return (
    <div role="status" className="flex flex-col gap-2 border-2 border-info p-3">
      <p className="font-bold">{title}</p>
      <div className="flex items-center gap-2">
        <code data-sys="monaco" className="min-w-0 flex-1 break-all">
          {text}
        </code>
        <CopyButton text={text} variant="primary" ariaLabel={copyLabel} />
      </div>
      <p>{children}</p>
    </div>
  );
}

export function Page({ children }: { readonly children: ReactNode }) {
  const here = useResource(surroundings);
  const hosted = here.place === "HostedService";
  return (
    <AppShell
     
      statusSlot={
        <LinkButton href={hosted ? "/account" : "/console"}>{hosted ? "Account" : "Console"}</LinkButton>
      }
    >
      <main data-sys="words" className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-6 pb-16 sm:px-6">
        {children}
      </main>
    </AppShell>
  );
}

export function PageTitle({ children }: { readonly children: ReactNode }) {
  return (
    <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">
      {children}
    </h1>
  );
}

export function Note({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <SystemWindow title={title} paneClassName="flex flex-col items-start gap-4">
      {children}
    </SystemWindow>
  );
}

function Waiting() {
  return (
    <Note title="One moment">
      <p role="status">Loading…</p>
    </Note>
  );
}

export function HostedLink() {
  const address = hostedAddress();
  return address === undefined ? (
    <p>The hosted service is not open yet.</p>
  ) : (
    <LinkButton href={address} strong>
      Open the hosted service
    </LinkButton>
  );
}

export function HostedOnly({ children }: { readonly children: (offer: OfferView) => ReactNode }) {
  const here = useResource(surroundings);
  if (!here.settled) return <Waiting />;
  if (here.offer !== null) return children(here.offer);
  return here.place === "OwnComputer" ? (
    <Note title="Your own Bluebox">
      <PageTitle>There are no accounts here</PageTitle>
      <p>This Bluebox runs on your own computer. It needs no account and there is nothing to pay.</p>
      <LinkButton href="/console">Open the console</LinkButton>
    </Note>
  ) : (
    <Note title="Not here">
      <PageTitle>Accounts are on the hosted service</PageTitle>
      <p>We could not find the hosted service at this address.</p>
      <HostedLink />
      <PressButton onPress={surroundings.reload}>Try again</PressButton>
    </Note>
  );
}

export function Loaded<T>({
  from,
  next,
  children,
}: {
  readonly from: Resource<Reply<T> | null>;
  readonly next: string;
  readonly children: (gives: T) => ReactNode;
}) {
  const reply = useResource(from);
  if (reply === null) return <Waiting />;
  if (reply.ok) return children(reply.gives);
  if (reply.refusal.error === "SIGN_IN") {
    return (
      <Note title="Sign in">
        <PageTitle>Sign in first</PageTitle>
        <p>This page is only for the person it belongs to.</p>
        <LinkButton href={`/sign-in?next=${encodeURIComponent(next)}`} strong>
          Sign in
        </LinkButton>
      </Note>
    );
  }
  return (
    <Note title="That did not work">
      <Problem message={reply.refusal.message} />
      <PressButton onPress={from.reload}>Try again</PressButton>
    </Note>
  );
}

export function SignedIn({
  next,
  children,
}: {
  readonly next: string;
  readonly children: (person: AccountView, offer: OfferView) => ReactNode;
}) {
  return (
    <HostedOnly>
      {(offer) => (
        <Loaded from={account} next={next}>
          {(person) => children(person, offer)}
        </Loaded>
      )}
    </HostedOnly>
  );
}

export function SignInAgain({ what, next }: { readonly what: string; readonly next: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p>{what} needs a sign-in from the last hour.</p>
      <LinkButton href={`/sign-in?next=${next}`}>Sign in again</LinkButton>
    </div>
  );
}
