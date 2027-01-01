// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import { BLUEBOX_VERSION, CLOUD_ADDRESS } from "@bluebox/core";
import { INSTALL_LINE, START_LINE } from "../commands.ts";
import { AgentLauncherBar } from "../components/AgentLauncherBar.tsx";
import { Panel } from "../components/shared.tsx";
import { surroundings } from "../place.ts";
import { useResource } from "../resource.ts";
import { CodeExamples } from "./KeyHelp.tsx";
import { Command, Lead, LinkButton, Page, PageTitle } from "./parts.tsx";

const SOURCE = "https://github.com/NubsCarson/bluebox";

const CALL_SAFETY: readonly { readonly name: string; readonly means: string }[] = [
  { name: "You say so, it calls", means: "Go on the page, the command, or an AI app you connected once. Nothing else is asked, and no number has to be allowed first." },
  { name: "Stop", means: "Ends every call and everything still to come. The next call works at once." },
  { name: "Never called", means: "Emergency numbers, numbers that cost extra, and anybody who said never to call again." },
  { name: "Ask me before each call", means: "A switch for people who want it, off from the start. Then your Mac asks with Touch ID or your password." },
];

export default function DevelopersPage() {
  const here = useResource(surroundings);
  const own = here.settled && here.place === "OwnComputer";
  return (
    <Page at="/developers">
      <PageTitle>For developers</PageTitle>
      <Lead>Use your voice from your own code or your AI app, or run Bluebox on your own computer.</Lead>
      <nav aria-label="On this page" className="grid gap-3 sm:grid-cols-3">
        {own ? <LinkButton href="/console">Control Panel</LinkButton> : <LinkButton href="/keys">Get an API key</LinkButton>}
        <LinkButton href="#agents">Connect an AI app</LinkButton>
        <LinkButton href="/run">Run it yourself</LinkButton>
      </nav>

      {own ? null : (
        <Panel title="Your voice from your own code">
          <CodeExamples origin={here.place === "HostedService" ? window.location.origin : CLOUD_ADDRESS} />
        </Panel>
      )}

      <AgentLauncherBar nodeOrigin={window.location.origin} />

      <Panel title="On your own computer">
        <p>
          The open Bluebox runs on your own Mac or Linux computer, with no account. It speaks, listens and copies voices there, and on a Mac it can
          make phone calls for you.
        </p>
        <Command name="Install and start" text={`${INSTALL_LINE}\n${START_LINE}`} />
        <div>
          <LinkButton href="/run">All the steps</LinkButton>
        </div>
      </Panel>

      <Panel title="When it calls">
        <p>Only a Bluebox on your own Mac can call somebody. It says first that it is an AI.</p>
        <dl className="flex flex-col gap-3">
          {CALL_SAFETY.map(({ name, means }) => (
            <div key={name}>
              <dt className="font-semibold">{name}</dt>
              <dd className="text-muted-foreground">{means}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel title="Open source" ariaLabel="Open source">
        <p>Bluebox {BLUEBOX_VERSION}, MIT license. Its rules are written down and proved.</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            <a href={SOURCE} target="_blank" rel="noopener noreferrer">
              Source code on GitHub
            </a>
          </li>
          <li>
            <a href={`${SOURCE}#formal-verification`} target="_blank" rel="noopener noreferrer">
              What is proved
            </a>
          </li>
          <li>
            <a href="/SKILL.md" target="_blank" rel="noopener noreferrer">
              The guide for AI apps
            </a>
          </li>
          <li>
            <a href="/licenses.txt">Licenses and notices</a>
          </li>
          <li>
            Made with{" "}
            <a href="https://vibestack.fun" target="_blank" rel="noopener noreferrer">
              Vibestack
            </a>{" "}
            and{" "}
            <a href="https://vibelang.sh" target="_blank" rel="noopener noreferrer">
              VibeLang
            </a>
          </li>
        </ul>
      </Panel>
    </Page>
  );
}
