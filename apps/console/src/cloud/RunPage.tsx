// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import type { ReactNode } from "react";
import { CopyButton } from "../components/CopyButton.tsx";
import { SystemWindow } from "../components/shared.tsx";
import { Page, PageTitle } from "./parts.tsx";

const SCRIPT = "https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh";
const SCRIPT_TO_READ = "https://github.com/NubsCarson/bluebox/blob/main/scripts/install.sh";

function Command({ name, text }: { readonly name: string; readonly text: string }) {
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

function Way({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <SystemWindow title={title} ariaLabel={title} paneClassName="flex flex-col items-start gap-4 p-5 sm:p-7">
      {children}
    </SystemWindow>
  );
}

export default function RunPage() {
  return (
    <Page>
      <SystemWindow title="Run it yourself" ariaLabel="Run it yourself" paneClassName="flex flex-col gap-4 p-5 sm:p-7">
        <PageTitle>Run it yourself, for free</PageTitle>
        <p>You get all of Bluebox. It needs no account and does not call us. Pick one of these two.</p>
      </SystemWindow>

      <Way title="On your Mac or Linux computer">
        <p>Best on a Mac with an Apple chip. Paste this into a terminal:</p>
        <Command name="Install" text={`curl -fsSL ${SCRIPT} | sh`} />
        <p>
          It downloads what it needs, builds Bluebox and sets up the voices. It never asks for your password.{" "}
          <a href={SCRIPT_TO_READ} target="_blank" rel="noopener noreferrer">
            Read the script first
          </a>{" "}
          if you like.
        </p>
        <p>Then start it:</p>
        <Command name="Start" text="~/.local/bin/bluebox serve --spawn-voice" />
        <p>To update, run the first line again. To remove it, delete ~/.local/share/bluebox and ~/.local/bin/bluebox.</p>
      </Way>

      <Way title="In a container">
        <p>For Linux, or to try it without installing anything. You need Docker.</p>
        <Command name="Start the container" text={"git clone https://github.com/NubsCarson/bluebox\ncd bluebox\ndocker compose up -d"} />
        <p>The first start builds it and downloads the voices, so it takes a while.</p>
        <div>
          <h2 className="font-bold">What the container cannot do</h2>
          <ul className="list-disc pl-5">
            <li>Calls through your iPhone</li>
            <li>The voices and listening that need an Apple chip, and copying a voice</li>
            <li>Hear your microphone or play through your loudspeaker</li>
            <li>Look up your Mac contacts</li>
          </ul>
        </div>
        <p>Only your own computer can open it. Keep it that way: the console has no password.</p>
      </Way>

      <Way title="Then">
        <p>Open the console to see your voices, your safety settings and your calls:</p>
        <Command name="Console address" text="http://127.0.0.1:4290/console" />
        <p>And tell your agent:</p>
        <Command name="Words for your agent" text="Read http://127.0.0.1:4290/SKILL.md and follow it." />
        <p>It starts in the safe setting: practice calls only, no real phone rings. You change that yourself, in the console.</p>
      </Way>
    </Page>
  );
}
