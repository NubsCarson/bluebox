// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/core/link.md, "Story: Reach my own Bluebox from an online agent"; spec/cloud/money.md, "Story: Pay first, then use"
import { CLOUD_ADDRESS, CLOUD_LIMITS, type AccountView, type KeyView, type LinkView, type ProjectView, type WalletView } from "@bluebox/core";
import { useState } from "react";
import { CopyButton } from "../components/CopyButton.tsx";
import { SystemWindow } from "../components/shared.tsx";
import { useResource } from "../resource.ts";
import { leaveTo } from "./leave.ts";
import { AskTwice, LinkButton, Loaded, NameForm, Page, PageTitle, PressButton, Problem, ShownOnce, SignedIn } from "./parts.tsx";
import { addPasskey, passkeysWork } from "./passkeys.ts";
import { showAccount, showWallet, useWork, wallet } from "./state.ts";
import { WalletNotices } from "./WalletNotices.tsx";
import { PERMISSION_WORDS, chargeWords, counted, dayWords, dollars, momentWords, usedWords } from "./words.ts";

const LINK_STATUS: Readonly<Record<LinkView["status"], string>> = {
  LinkOnline: "Connected",
  LinkOffline: "Your computer is not connected",
  LinkRemoved: "Removed",
};

function MoneyWindow({ money }: { readonly money: WalletView }) {
  const work = useWork();
  return (
    <section aria-label="Money" data-story='spec/cloud/money.md, "Story: Pay first, then use"'>
      <SystemWindow title="Money" paneClassName="flex flex-col items-start gap-4 p-5 sm:p-7">
        <dl className="grid w-full grid-cols-2 gap-4">
          <div>
            <dt>Left to spend</dt>
            <dd data-sys="chicago" className="text-3xl font-bold">
              {dollars(money.left)}
            </dd>
          </div>
          <div>
            <dt>Used today</dt>
            <dd data-sys="chicago" className="text-xl">
              {dollars(money.usedToday)} of {dollars(money.dayLimitToday)}
            </dd>
          </div>
        </dl>
        {money.held > 0 ? <p>{dollars(money.held)} is set aside for work that is running now.</p> : null}
        <WalletNotices money={money} />
        <div className="flex flex-wrap gap-2">
          <PressButton
            busy={work.busy}
            onPress={() => work.run("POST /api/cloud/wallet/stopped", { asks: { stopped: !money.stopped } }, showWallet)}
          >
            {money.stopped ? "Allow work again" : "Stop all work"}
          </PressButton>
          <LinkButton href="/billing">Billing</LinkButton>
        </div>
        <Problem message={work.problem} />
      </SystemWindow>
    </section>
  );
}

function KeyRow({ apiKey }: { readonly apiKey: KeyView }) {
  const work = useWork();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3">
      <span className="min-w-0">
        <span className="block font-bold break-words">{apiKey.name}</span>
        <span className="block text-muted-foreground">
          ends in {apiKey.lastFour}, {usedWords(apiKey.usedAt)}
        </span>
      </span>
      <AskTwice
        action="Remove"
        question={`Remove the key ${apiKey.name}? It stops working at once and cannot come back.`}
        yes="Yes, remove it"
        busy={work.busy}
        onYes={() => work.run("DELETE /api/cloud/keys/:id", { params: { id: apiKey.id } }, showAccount)}
      />
      <Problem message={work.problem} />
    </li>
  );
}

function ConnectSteps({ code }: { readonly code: string }) {
  const { origin } = window.location;
  const command = `bluebox connect ${code}${origin === CLOUD_ADDRESS ? "" : ` --cloud ${origin}`}`;
  return (
    <ShownOnce title="Run this on your own computer" text={command} copyLabel="Copy the connect command">
      It works once, for {String(CLOUD_LIMITS.connectCodeSeconds / 60)} minutes. Bluebox must be running there.
    </ShownOnce>
  );
}

function LinkRow({ link, freshCode }: { readonly link: LinkView; readonly freshCode: string | undefined }) {
  const [code, setCode] = useState<string>();
  const work = useWork();
  const shownCode = code ?? freshCode;
  return (
    <li className="flex flex-col gap-3 border-t border-border py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-bold break-words">{link.name}</span>
        <span className={link.status === "LinkOnline" ? "text-ok" : "text-muted-foreground"}>
          {link.claimed ? LINK_STATUS[link.status] : "Waiting for your computer"}
        </span>
      </div>

      {link.claimed ? (
        <>
          <div className="flex items-center gap-2">
            <code data-sys="monaco" className="min-w-0 flex-1 break-all">
              {link.address}
            </code>
            <CopyButton text={link.address} variant="subtle" ariaLabel={`Copy the address of ${link.name}`} />
          </div>
          <p>Give this address to your online agent. You approve each agent before it can do anything.</p>
          <p className="text-muted-foreground">
            This month: {counted(link.requestsThisMonth, "request")}, {counted(link.minutesThisMonth, "minute")} in use.
          </p>
          <p className="text-muted-foreground">
            Allowed: {link.allowed.length === 0 ? "nothing" : link.allowed.map((each) => PERMISSION_WORDS[each].toLowerCase()).join("; ")}.
            You change this on your own computer.
          </p>
          <div>
            <h4 className="font-bold">Agents</h4>
            {link.agents.length === 0 ? <p className="text-muted-foreground">No agent is approved yet.</p> : null}
            <ul aria-label={`Agents of ${link.name}`}>
              {link.agents.map((agent) => (
                <li key={agent.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block break-words">{agent.name}</span>
                    <span className="block text-muted-foreground">
                      approved {dayWords(agent.approvedAt)}, {usedWords(agent.usedAt)}
                    </span>
                  </span>
                  <AskTwice
                    action="Remove"
                    question={`Remove the agent ${agent.name}? It loses access at once.`}
                    yes="Yes, remove it"
                    busy={work.busy}
                    onYes={() =>
                      work.run(
                        "DELETE /api/cloud/links/:id/agents/:agent",
                        { params: { id: link.id, agent: agent.id } },
                        showAccount,
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}

      {shownCode === undefined ? null : <ConnectSteps code={shownCode} />}

      <div className="flex flex-wrap gap-2">
        <PressButton
          busy={work.busy}
          onPress={() => work.run("POST /api/cloud/links/:id/code", { params: { id: link.id } }, (gives) => setCode(gives.code))}
        >
          {link.claimed ? "Connect another computer" : "New connect command"}
        </PressButton>
        <AskTwice
          action="Remove the link"
          question={`Remove the link ${link.name}? Its address and every agent on it stop at once.`}
          yes="Yes, remove it"
          busy={work.busy}
          onYes={() => work.run("DELETE /api/cloud/links/:id", { params: { id: link.id } }, showAccount)}
        />
      </div>
      <Problem message={work.problem} />
    </li>
  );
}

function ProjectWindow({ project }: { readonly project: ProjectView }) {
  const [newKey, setNewKey] = useState<string>();
  const [newLink, setNewLink] = useState<{ readonly id: string | undefined; readonly code: string }>();
  const keyWork = useWork();
  const linkWork = useWork();
  return (
    <SystemWindow title={project.name} ariaLabel={`Project ${project.name}`} paneClassName="flex flex-col gap-8 p-5 sm:p-7">
      <section
        aria-label={`Links in ${project.name}`}
        data-story='spec/core/link.md, "Story: Reach my own Bluebox from an online agent"'
        className="flex flex-col gap-3"
      >
        <h3 data-sys="chicago" className="text-xl font-bold">
          Links
        </h3>
        <p>A link lets online agents use the Bluebox on your own computer. Your computer must be awake.</p>
        <ul>
          {project.links.map((link) => (
            <LinkRow key={link.id} link={link} freshCode={newLink?.id === link.id ? newLink.code : undefined} />
          ))}
        </ul>
        <NameForm
          label="Name of the computer"
          button="Make a link"
          hint="Desk Mac"
          busy={linkWork.busy}
          onName={(name) =>
            linkWork.run("POST /api/cloud/projects/:id/links", { params: { id: project.id }, asks: { name } }, (gives) => {
              const before = new Set(project.links.map(({ id }) => id));
              const made = gives.account.projects.flatMap(({ links }) => links).find(({ id }) => !before.has(id));
              setNewLink({ id: made?.id, code: gives.code });
              showAccount(gives.account);
            })
          }
        />
        <Problem message={linkWork.problem} />
      </section>

      <section
        aria-label={`Keys in ${project.name}`}
        data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
        className="flex flex-col gap-3"
      >
        <h3 data-sys="chicago" className="text-xl font-bold">
          Keys
        </h3>
        <p>A key lets your own programs use hosted speech and the links in this project. Keep it secret.</p>
        {newKey === undefined ? null : (
          <ShownOnce title="Your new key" text={newKey} copyLabel="Copy the new key">
            Copy it now. We keep only a fingerprint of it, so we cannot show it again.
          </ShownOnce>
        )}
        <ul>
          {project.keys.map((apiKey) => (
            <KeyRow key={apiKey.id} apiKey={apiKey} />
          ))}
        </ul>
        <NameForm
          label="Name of the key"
          button="Make a key"
          hint="Laptop"
          busy={keyWork.busy}
          onName={(name) =>
            keyWork.run("POST /api/cloud/projects/:id/keys", { params: { id: project.id }, asks: { name } }, (gives) => {
              setNewKey(gives.key);
              showAccount(gives.account);
            })
          }
        />
        <Problem message={keyWork.problem} />
      </section>
    </SystemWindow>
  );
}

function ChargesWindow() {
  const reply = useResource(wallet);
  if (reply?.ok !== true) return null;
  const charges = reply.gives.lines.flatMap((line) => {
    const words = chargeWords(line);
    return words === undefined ? [] : [{ at: line.at, ...words }];
  });
  return (
    <SystemWindow title="Charges" ariaLabel="Charges" paneClassName="p-5 sm:p-7">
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
    </SystemWindow>
  );
}

function YouWindow({ person }: { readonly person: AccountView }) {
  const work = useWork();
  const money = useResource(wallet);
  const lost = [
    ...(money?.ok === true && money.gives.plan.open ? [" Your plan ends at once."] : []),
    ...(money?.ok === true && money.gives.left > 0
      ? [` You still have ${dollars(money.gives.left)} to spend. It goes with the account.`]
      : []),
  ].join("");
  return (
    <section aria-label="You" data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'>
      <SystemWindow title="You" paneClassName="flex flex-col gap-4 p-5 sm:p-7">
        <p className="break-words">Signed in as {person.email}</p>
        <div className="flex flex-col gap-2">
          <h3 data-sys="chicago" className="text-xl font-bold">
            Passkeys
          </h3>
          <p>A passkey signs you in with your fingerprint, face or device code. No email needed.</p>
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
          {passkeysWork() ? (
            <NameForm
              label="Name of the passkey"
              button="Add a passkey"
              hint="This laptop"
              busy={work.busy}
              onName={(name) =>
                work.attempt(async () => {
                  const reply = await addPasskey(person, name);
                  if (!reply.ok) return reply.refusal.message;
                  showAccount(reply.gives);
                  return "";
                })
              }
            />
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 border-t-2 border-border pt-4">
          <PressButton busy={work.busy} onPress={() => work.run("DELETE /api/cloud/sessions", {}, () => leaveTo("/"))}>
            Sign out
          </PressButton>
          {person.owner ? <LinkButton href="/desk">Owner page</LinkButton> : null}
          <AskTwice
            action="Delete account"
            question={`Delete account and everything in it? Links and keys stop at once. This cannot be undone.${lost}`}
            yes="Yes, delete it"
            busy={work.busy}
            onYes={() => work.run("DELETE /api/cloud/account", {}, () => leaveTo("/"))}
          />
        </div>
        <Problem message={work.problem} />
      </SystemWindow>
    </section>
  );
}

function NewProjectWindow() {
  const work = useWork();
  return (
    <SystemWindow title="New project" ariaLabel="New project" paneClassName="flex flex-col gap-3 p-5 sm:p-7">
      <p>Projects keep keys and links apart. All of them share one balance.</p>
      <NameForm
        label="Name of the project"
        button="Make a project"
        hint="Reception"
        busy={work.busy}
        onName={(name) => work.run("POST /api/cloud/projects", { asks: { name } }, showAccount)}
      />
      <Problem message={work.problem} />
    </SystemWindow>
  );
}

export default function AccountPage() {
  return (
    <Page>
      <SignedIn next="/account">
        {(person) => (
          <>
            <PageTitle>Your account</PageTitle>
            <Loaded from={wallet} next="/account">
              {(money) => <MoneyWindow money={money} />}
            </Loaded>
            {person.projects.map((project) => (
              <ProjectWindow key={project.id} project={project} />
            ))}
            <NewProjectWindow />
            <ChargesWindow />
            <YouWindow person={person} />
          </>
        )}
      </SignedIn>
    </Page>
  );
}
