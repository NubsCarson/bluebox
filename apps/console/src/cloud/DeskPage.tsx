// spec/cloud/desk.md, "Story: Stop everything with one switch"
import type { DeskSwitch, DeskView } from "@bluebox/core";
import { Alert, Input } from "@repo/ui";
import { useState } from "react";
import { Panel } from "../components/shared.tsx";
import { callCloud } from "./client.ts";
import { fieldText } from "./forms.ts";
import { AmountForm, Loaded, Page, PageTitle, PressButton, Problem, SignedIn } from "./parts.tsx";
import { desk, showDesk, useWork } from "./state.ts";
import { dollars, momentWords } from "./words.ts";

const DOORS: readonly { readonly name: Exclude<DeskSwitch, "stopped">; readonly what: string; readonly means: string }[] = [
  { name: "signupsOpen", what: "Sign-ups", means: "New people can open an account" },
  { name: "linksOpen", what: "Links", means: "Links carry requests, and Link plans can be sold" },
  { name: "speakingOpen", what: "Speaking", means: "People can copy their voice, type and buy plans" },
  { name: "listeningOpen", what: "Listening", means: "Keys can turn sound into text" },
];

function SwitchesWindow({ view }: { readonly view: DeskView }) {
  const work = useWork();
  const flip = (name: DeskSwitch, on: boolean) =>
    work.run("POST /api/cloud/desk/switch", { asks: { name, on } }, showDesk);
  return (
    <Panel title="Switches">
      {view.stopped ? <Alert variant="warn">Everything is stopped. No customer can start new work.</Alert> : null}
      {view.testPayments ? (
        <Alert variant="info">Payments are tests. Only you can buy, and sign-ups stay closed until Stripe&apos;s live key is in.</Alert>
      ) : null}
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
              <span className="font-semibold">{what}</span>: {view[name] ? "open" : "closed"}
              <span className="block text-muted-foreground">{means}</span>
            </span>
            <PressButton busy={work.busy} onPress={() => flip(name, !view[name])}>
              {view[name] ? "Close" : "Open"} {what.toLowerCase()}
            </PressButton>
          </li>
        ))}
      </ul>
      <Problem message={work.problem} />
    </Panel>
  );
}

// spec/cloud/watch.md, "Story: Know when something is wrong without looking"
function HealthWindow({ health }: { readonly health: DeskView["health"] }) {
  const facts: readonly (readonly [string, string])[] = [
    ["Last look at itself", health.lookedAt === 0 ? "not yet" : momentWords(health.lookedAt)],
    ["Last backup", health.backupAt === 0 ? "none yet" : momentWords(health.backupAt)],
    ...health.parts.map(({ name, worked, failed }): readonly [string, string] => [
      `${name}, last 24 hours`,
      `${worked.toLocaleString("en-US")} worked, ${failed.toLocaleString("en-US")} failed`,
    ]),
  ];
  return (
    <div data-story='spec/cloud/watch.md, "Story: Know when something is wrong without looking"'>
      <Panel title="How it runs">
        {health.awake ? null : (
          <Alert variant="warn">
            The service has not looked at itself for a while. In the first five minutes after publishing that is normal. Later it means that its timer
            stands still.
          </Alert>
        )}
        <dl className="flex flex-col gap-1">
          {facts.map(([what, words]) => (
            <div key={what} className="flex flex-wrap justify-between gap-x-4">
              <dt>{what}</dt>
              <dd>{words}</dd>
            </div>
          ))}
        </dl>
        {health.missing.length === 0 ? null : (
          <div>
            <p>Not set up yet:</p>
            <ul aria-label="Still missing">
              {health.missing.map(({ door, names }) => (
                <li key={door} className="break-words border-t border-border py-2">
                  <span className="font-semibold">{door}</span>: {names.join(", ")}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>
    </div>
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
    <Panel title="All customers">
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
    </Panel>
  );
}

function HoldWindow({ view }: { readonly view: DeskView }) {
  const [done, setDone] = useState("");
  const work = useWork();
  const hold = (email: string, frozen: boolean) => {
    setDone("");
    work.run("POST /api/cloud/desk/freeze", { asks: { email, frozen } }, (gives) => {
      setDone(frozen ? `${email} is on hold now.` : `${email} is not on hold now.`);
      showDesk(gives);
    });
  };
  return (
    <Panel title="Accounts on hold">
      <p>Putting an account on hold refuses its next job. It keeps its money.</p>
      <form aria-label="Hold one account" action={(fields) => hold(fieldText(fields, "email"), true)} className="flex flex-col gap-1.5">
        <label htmlFor="hold-email">Email of the account</label>
        <div className="flex flex-wrap items-center gap-2">
          <Input id="hold-email" name="email" type="email" required autoComplete="off" className="min-w-0 flex-1 basis-44" />
          <PressButton submit busy={work.busy}>
            Put on hold
          </PressButton>
        </div>
      </form>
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
    </Panel>
  );
}

function AttentionWindow({ view }: { readonly view: DeskView }) {
  const work = useWork();
  return (
    <Panel title="Needs you">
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
    </Panel>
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
                <HealthWindow health={view.health} />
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
