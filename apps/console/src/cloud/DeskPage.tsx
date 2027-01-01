// spec/cloud/desk.md, "Story: Stop everything with one switch"
import { Plans, type DeskSwitch, type DeskView } from "@bluebox/core";
import { Alert, Field, Input } from "@repo/ui";
import { useState } from "react";
import { SystemWindow } from "../components/shared.tsx";
import { callCloud } from "./client.ts";
import { fieldText } from "./forms.ts";
import { AmountForm, AskForm, Loaded, Page, PageTitle, PressButton, Problem, SignedIn } from "./parts.tsx";
import { desk, showDesk, useWork } from "./state.ts";
import { dollars, momentWords } from "./words.ts";

const MILLION_READ = dollars(Plans.tokenChargeMicros("TokensRead", 1_000_000));
const MILLION_WRITTEN = dollars(Plans.tokenChargeMicros("TokensWritten", 1_000_000));

const DOORS: readonly { readonly name: Exclude<DeskSwitch, "stopped">; readonly what: string; readonly means: string }[] = [
  { name: "signupsOpen", what: "Sign-ups", means: "New people can open an account. While calls are open too, visitors can try a copy of their own voice" },
  { name: "linksOpen", what: "Links", means: "Links carry requests, and Link plans can be sold" },
  { name: "speakingOpen", what: "Speaking", means: "Hosted speech turns text into sound" },
  { name: "listeningOpen", what: "Listening", means: "Hosted speech turns sound into text" },
  { name: "callsOpen", what: "Calls", means: "Bluebox makes phone calls for customers, and voices can be copied" },
  {
    name: "thinkingOpen",
    what: "Thinking",
    means: `The hosted language model answers customers' programs, for ${MILLION_READ} a million tokens read and ${MILLION_WRITTEN} a million written`,
  },
];

function SwitchesWindow({ view }: { readonly view: DeskView }) {
  const work = useWork();
  const missing = (name: DeskSwitch) => view.missing.find((door) => door.name === name)?.parts.join(", ") ?? "";
  const flip = (name: DeskSwitch, on: boolean) =>
    work.run("POST /api/cloud/desk/switch", { asks: { name, on } }, showDesk);
  return (
    <SystemWindow title="Switches" ariaLabel="Switches" paneClassName="flex flex-col gap-4 p-5 sm:p-7">
      {view.stopped ? <Alert variant="warn">Everything is stopped. No customer can start new work.</Alert> : null}
      {view.testPayments ? (
        <Alert variant="info">Payments are tests. Only you can buy, and sign-ups stay closed until Stripe&apos;s live key is in.</Alert>
      ) : null}
      {view.robotCheckReady ? null : (
        <Alert variant="info">
          Sign-ups stay closed until the robot check is set up. Put in the two keys of Cloudflare Turnstile: TURNSTILE_SITE_KEY and
          TURNSTILE_SECRET_KEY.
        </Alert>
      )}
      {view.supportEmail === null ? (
        <Alert variant="info">Customers see no address to write to. Set CLOUD_SUPPORT_EMAIL before you open sign-ups.</Alert>
      ) : null}
      <div>
        <PressButton strong busy={work.busy} onPress={() => flip("stopped", !view.stopped)}>
          {view.stopped ? "Let work go on" : "Stop everything"}
        </PressButton>
      </div>
      <ul>
        {DOORS.map(({ name, what, means }) => (
          <li key={name} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3">
            <span>
              <span className="font-bold">{what}</span>: {view[name] ? (missing(name) === "" ? "open" : "open, but it does not work") : "closed"}
              <span className="block text-muted-foreground">{means}</span>
              {missing(name) === "" ? null : <span className="block break-words">Missing: {missing(name)}</span>}
            </span>
            {name === "signupsOpen" ? (
              <PressButton data-story='spec/cloud/desk.md, "Story: Stop everything with one switch"' data-quint="setSignups" busy={work.busy} onPress={() => flip(name, !view[name])}>
                {view[name] ? "Close" : "Open"} {what.toLowerCase()}
              </PressButton>
            ) : view[name] ? (
              <PressButton data-story='spec/cloud/desk.md, "Story: Stop everything with one switch"' data-quint="closeService" busy={work.busy} onPress={() => flip(name, false)}>
                Close {what.toLowerCase()}
              </PressButton>
            ) : (
              <PressButton data-story='spec/cloud/desk.md, "Story: Stop everything with one switch"' data-quint="openService" busy={work.busy} onPress={() => flip(name, true)}>
                Open {what.toLowerCase()}
              </PressButton>
            )}
          </li>
        ))}
      </ul>
      <Problem message={work.problem} />
    </SystemWindow>
  );
}

function MoneyWindow({ view }: { readonly view: DeskView }) {
  const facts: readonly (readonly [string, string])[] = [
    ["Used today by everybody, with failed jobs", `${dollars(view.dayTotal)} of ${dollars(view.dayLimit)}`],
    ["Accounts", String(view.accounts)],
    ["Paid in", dollars(view.paidIn)],
    ["Taken back out", dollars(view.takenOut)],
    ["Used", dollars(view.used)],
  ];
  return (
    <SystemWindow title="All customers" ariaLabel="All customers" paneClassName="flex flex-col gap-4 p-5 sm:p-7">
      <dl className="flex flex-col gap-1">
        {facts.map(([what, amount]) => (
          <div key={what} className="flex flex-wrap justify-between gap-x-4">
            <dt>{what}</dt>
            <dd>{amount}</dd>
          </div>
        ))}
      </dl>
      <AmountForm
        label="New daily limit for everybody, in dollars"
        set={(micros) => callCloud("POST /api/cloud/desk/day-limit", { asks: { micros } })}
        show={showDesk}
      />
    </SystemWindow>
  );
}

function HoldWindow({ view }: { readonly view: DeskView }) {
  const [done, setDone] = useState("");
  const work = useWork();
  const hold = (email: string, frozen: boolean, form?: HTMLFormElement) => {
    setDone("");
    work.run("POST /api/cloud/desk/freeze", { asks: { email, frozen } }, (gives) => {
      setDone(frozen ? `${email} is on hold now.` : `${email} is not on hold now.`);
      showDesk(gives);
    }, form);
  };
  return (
    <SystemWindow title="Accounts on hold" ariaLabel="Accounts on hold" paneClassName="flex flex-col gap-3 p-5 sm:p-7">
      <p>Putting an account on hold refuses its next job. It keeps its money.</p>
      <AskForm aria-label="Hold one account" onAsk={(fields, form) => hold(fieldText(fields, "email"), true, form)}>
        <Field label="Email of the account">
          {(control) => (
            <div className="flex flex-wrap items-center gap-2">
              <Input {...control} name="email" type="email" required maxLength={254} autoComplete="off" className="min-w-0 flex-1 basis-44" />
              <PressButton submit busy={work.busy}>
                Put on hold
              </PressButton>
            </div>
          )}
        </Field>
      </AskForm>
      {done === "" ? null : (
        <p role="status" className="break-words">
          {done}
        </p>
      )}
      <Problem message={work.problem} />
      {view.held.length === 0 ? <p>No account is on hold.</p> : null}
      <ul aria-label="On hold">
        {view.held.map(({ email }) => (
          <li key={email} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3">
            <span className="min-w-0 break-words">{email}</span>
            <PressButton label={`Take ${email} off hold`} busy={work.busy} onPress={() => hold(email, false)}>
              Take off hold
            </PressButton>
          </li>
        ))}
      </ul>
    </SystemWindow>
  );
}

function AttentionWindow({ view }: { readonly view: DeskView }) {
  const work = useWork();
  return (
    <SystemWindow title="Needs you" ariaLabel="Needs you" paneClassName="p-5 sm:p-7">
      {view.attention.length === 0 ? <p>Nothing needs you.</p> : null}
      <ul>
        {view.attention.map(({ id, at, what, doneByHand }) => (
          <li
            key={id}
            className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3 first:border-t-0"
          >
            <span className="min-w-0 flex-1 basis-60 break-words">
              {what}
              <span className="block text-muted-foreground">
                {momentWords(at)}
                {doneByHand ? "" : ". This note goes away by itself when it is solved."}
              </span>
            </span>
            {doneByHand ? (
              <PressButton
                label={`I took care of it: ${what}`}
                busy={work.busy}
                onPress={() => work.run("POST /api/cloud/desk/done", { asks: { id } }, showDesk)}
              >
                I took care of it
              </PressButton>
            ) : null}
          </li>
        ))}
      </ul>
      <Problem message={work.problem} />
    </SystemWindow>
  );
}

export default function DeskPage() {
  return (
    <Page>
      <SignedIn next="/desk">
        {() => (
          <Loaded from={desk} next="/desk">
            {(view) => (
              <section
                aria-label="Owner page"
                data-story='spec/cloud/desk.md, "Story: Stop everything with one switch"'
                className="flex flex-col gap-6"
              >
                <PageTitle>Owner page</PageTitle>
                <SwitchesWindow view={view} />
                <AttentionWindow view={view} />
                <MoneyWindow view={view} />
                <HoldWindow view={view} />
              </section>
            )}
          </Loaded>
        )}
      </SignedIn>
    </Page>
  );
}
