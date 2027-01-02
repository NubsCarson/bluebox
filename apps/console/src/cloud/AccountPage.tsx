// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/money.md, "Story: Pay first, then use"
import { type AccountView, type OfferView, type WalletView } from "@bluebox/core";
import { aboutCallMinutes } from "../calls/minutes.ts";
import { Panel } from "../components/shared.tsx";
import { forgetWhatIsKeptHere } from "../keep.ts";
import { useResource } from "../resource.ts";
import { callCloud } from "./client.ts";
import { LittleLeft } from "./KeepGoing.tsx";
import { leaveTo } from "./leave.ts";
import { AskTwice, Lead, LinkButton, Loaded, NameForm, Page, PageTitle, PressButton, Problem, Side, SignedIn, SignInAgain } from "./parts.tsx";
import { addPasskey, passkeysWork } from "./passkeys.ts";
import { showAccount, useWork, wallet } from "./state.ts";
import { WalletNotices } from "./WalletNotices.tsx";
import { ITEM_NAMES, asSentence, chargeWords, dayWords, dollars, momentWords, priceOf, wholeCents } from "./words.ts";

function leaveForGood(): void {
  forgetWhatIsKeptHere();
  leaveTo("/");
}

function PlanWindow({ money, offer }: { readonly money: WalletView; readonly offer: OfferView }) {
  const work = useWork();
  const { item, paidUntil, ending, open } = money.plan;
  return (
    <section aria-label="Money" data-story='spec/cloud/money.md, "Story: Pay first, then use"'>
      <Panel title="Your plan" ariaLabel="Plan">
        {item === null || !open ? (
          <p className="text-lg">You have no plan.</p>
        ) : (
          <div>
            <p className="text-lg font-medium">
              {ITEM_NAMES[item]}, {priceOf(item)}
            </p>
            <p className="text-muted-foreground">{ending ? `Cancelled. It works until ${dayWords(paidUntil)}.` : `Next payment ${dayWords(paidUntil)}.`}</p>
          </div>
        )}
        <dl className="flex flex-col gap-1 rounded-lg bg-muted p-4">
          <dt className="text-muted-foreground">Left to use</dt>
          <dd>
            <span className="block text-2xl font-semibold tracking-tight">{money.left > 0 ? asSentence(aboutCallMinutes(money.left)) : "Nothing"}</span>
            <span className="text-muted-foreground">
              That is <span>{dollars(money.left)}</span>. Today you used <span>{dollars(money.usedToday)}</span>.
            </span>
          </dd>
        </dl>
        {money.held > 0 ? <p>{dollars(money.held)} is set aside for work that is running now.</p> : null}
        <WalletNotices money={money} offer={offer} />
        <LittleLeft money={money}>
          <a href="/plans#more">Add more</a>
        </LittleLeft>
        <div className="flex flex-wrap gap-2">
          {open && item !== null ? (
            <PressButton
              busy={work.busy}
              onPress={() =>
                work.attempt(async () => {
                  const reply = await callCloud("POST /api/cloud/portal", {});
                  return reply.ok ? leaveTo(reply.gives.url) : reply.refusal.message;
                })
              }
            >
              Change card or cancel
            </PressButton>
          ) : null}
          <LinkButton href="/plans" strong={!open}>
            {open ? "Get more minutes" : "See the price"}
          </LinkButton>
          <LinkButton href="/billing">Limits and billing</LinkButton>
        </div>
        <Problem message={work.problem} />
      </Panel>
    </section>
  );
}

function PaymentsWindow() {
  const reply = useResource(wallet);
  if (reply?.ok !== true) return null;
  const charges = reply.gives.lines.flatMap((line) => {
    const words = chargeWords(line);
    return words === undefined ? [] : [{ at: line.at, ...words }];
  });
  return (
    <Panel title="Payments">
      {charges.length === 0 ? <p>No money has come in or gone out yet.</p> : null}
      <ul>
        {charges.map(({ at, what, amount }, index) => (
          <li
            // eslint-disable-next-line @eslint-react/no-array-index-key -- wallet lines carry no id and are only shown
            key={index}
            className="flex flex-wrap justify-between gap-x-4 border-t border-border py-2 first:border-t-0"
          >
            <span>
              {what}
              <span className="block text-muted-foreground">{momentWords(at)}</span>
            </span>
            <span>{amount}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function SignInWindow({ person }: { readonly person: AccountView }) {
  const work = useWork();
  return (
    <section aria-label="You" data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'>
      <Panel title="Signing in">
        <div>
          <p className="break-words">Signed in as {person.email}</p>
          {person.agreed === null ? null : (
            <p className="text-sm text-muted-foreground">
              On {dayWords(person.agreed.at)} you said that you are 18 or older and agree to the <a href="/terms">terms</a> and the{" "}
              <a href="/privacy">privacy page</a>, version {String(person.agreed.version)}.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <PressButton busy={work.busy} onPress={() => work.run("DELETE /api/cloud/sessions", {}, leaveForGood)}>
            Sign out
          </PressButton>
          <PressButton off={work.busy} onPress={() => work.run("DELETE /api/cloud/sessions/all", {}, leaveForGood)}>
            Sign out on every device
          </PressButton>
          <LinkButton href="/oauth/consents">Connected AI apps</LinkButton>
        </div>
        <div className="flex flex-col gap-3 border-t border-border pt-5">
          <h3 className="text-lg font-semibold">Sign in faster with your face or fingerprint</h3>
          <p className="text-muted-foreground">Then you need no code from your email. This is also called a passkey.</p>
          <ul>
            {person.passkeys.map((passkey) => (
              <li key={passkey.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3">
                <span>
                  {passkey.name}
                  <span className="block text-muted-foreground">added {dayWords(passkey.createdAt)}</span>
                </span>
                <AskTwice
                  action="Remove"
                  question={`Remove the passkey ${passkey.name}? It no longer signs you in.`}
                  yes="Yes, remove it"
                  busy={work.busy}
                  onYes={() => work.run("DELETE /api/cloud/passkeys/:id", { params: { id: passkey.id } }, showAccount)}
                />
              </li>
            ))}
          </ul>
          {!passkeysWork() ? null : !person.mayAddKeys ? (
            <SignInAgain what="A new passkey" next="/account" />
          ) : (
            <NameForm
              label="Name of this device"
              button="Switch it on"
              hint="My phone"
              busy={work.busy}
              onName={(name, form) =>
                work.attempt(async () => {
                  const reply = await addPasskey(person, name);
                  if (!reply.ok) return reply.refusal.message;
                  showAccount(reply.gives);
                  return "";
                }, form)
              }
            />
          )}
        </div>
        <Problem message={work.problem} />
      </Panel>
    </section>
  );
}

// spec/cloud/money.md, "Story: Pay first, then use / Who leaves in the first week reads that unused money comes back"
function MoneyBack({ left, until, help, email }: { readonly left: string; readonly until: number; readonly help: string | null; readonly email: string }) {
  const letter = new URLSearchParams({ subject: "Money back", body: `I want to leave Bluebox. Please give me back the ${left} that I did not use. My account is ${email}.` }).toString().replaceAll("+", "%20");
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg bg-muted p-4">
      <p>
        You have not used {left} yet, and you get that back until {dayWords(until)}, because your first payment is less than 7 days old. Write to us for it first, and delete the account when it is there.
      </p>
      {help === null ? null : (
        <LinkButton href={`mailto:${help}?${letter}`} strong>
          Ask for my {left} back
        </LinkButton>
      )}
    </div>
  );
}

function LeaveWindow({ email, help }: { readonly email: string; readonly help: string | null }) {
  const work = useWork();
  const reply = useResource(wallet);
  const money = reply?.ok === true ? reply.gives : null;
  const left = wholeCents(money?.left ?? 0);
  const hasMoney = left !== wholeCents(0) && !left.startsWith("-");
  const back = hasMoney && money !== null ? money.moneyBackUntil : null;
  const lost = [
    ...(money?.plan.open === true ? [" Your plan ends at once."] : []),
    ...(hasMoney ? [back === null ? ` You still have ${left} to spend. It goes with the account.` : ` You still have ${left} to spend, and you get it back. Write to us for it before you do this.`] : []),
  ].join("");
  return (
    <Panel title="Leave Bluebox">
      <p className="text-muted-foreground">This deletes your voices, your keys and your account.</p>
      {back === null ? null : <MoneyBack left={left} until={back} help={help} email={email} />}
      <div>
        <AskTwice
          action="Delete account"
          question={`Delete account and everything in it? Your voices, links and keys stop at once. This cannot be undone.${lost}`}
          yes="Yes, delete it"
          busy={work.busy}
          onYes={() => work.run("DELETE /api/cloud/account", {}, leaveForGood)}
        />
      </div>
      <Problem message={work.problem} />
    </Panel>
  );
}

export default function AccountPage() {
  return (
    <Page at="/account">
      <SignedIn next="/account">
        {(person, offer) => (
          <>
            <Side>
              <PageTitle>Your account</PageTitle>
              <Lead>{person.email}</Lead>
            </Side>
            <Loaded from={wallet} next="/account">
              {(money) => <PlanWindow money={money} offer={offer} />}
            </Loaded>
            <PaymentsWindow />
            <SignInWindow person={person} />
            <Panel title="For developers">
              <p className="text-muted-foreground">Keys for the Bluebox program on your Mac, and links that let online agents reach it.</p>
              <div className="flex flex-wrap gap-2">
                <LinkButton href="/keys">Keys and links</LinkButton>
                {person.owner ? <LinkButton href="/desk">Owner page</LinkButton> : null}
              </div>
            </Panel>
            <LeaveWindow email={person.email} help={offer.supportEmail} />
          </>
        )}
      </SignedIn>
    </Page>
  );
}
