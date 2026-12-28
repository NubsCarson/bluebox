// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import type { ReactNode } from "react";
import { CONSOLE_LINE, INSTALL_LINE, START_LINE } from "../commands.ts";
import { SystemWindow } from "../components/shared.tsx";
import { Command, Page, PageTitle } from "./parts.tsx";

const SCRIPT_TO_READ = "https://github.com/NubsCarson/bluebox/blob/main/scripts/install.sh";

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
        <p>Best on a Mac with an Apple chip. Real calls need a Mac. On Linux you get voices and practice calls.</p>
        <p>Paste this into a terminal:</p>
        <Command name="Install" text={INSTALL_LINE} />
        <p>
          It downloads what it needs, builds Bluebox and sets up the voices. That takes about 4 GB. It never asks for your
          password.{" "}
          <a href={SCRIPT_TO_READ} target="_blank" rel="noopener noreferrer">
            Read the script first
          </a>{" "}
          if you like.
        </p>
        <p>Then start it:</p>
        <Command name="Start" text={START_LINE} />
        <p>In a second terminal, open the Control Panel to see your voices, your safety settings and your calls:</p>
        <Command name="Open the Control Panel" text={CONSOLE_LINE} />
        <p>To update, run the first line again. Then stop Bluebox and start it again.</p>
        <p>
          To remove it, delete ~/.local/share/bluebox and ~/.local/bin/bluebox. Your calls, settings and the voices are in
          ~/.bluebox. Delete that too if you want to keep nothing. The voice models are in ~/.cache/kokoro-onnx and
          ~/.cache/huggingface. Other programs may use the second one.
        </p>
      </Way>

      <Way title="In a container">
        <p>For Linux, or to try it without installing anything. You get voices and practice calls. You need Docker.</p>
        <Command name="Start the container" text={"git clone https://github.com/NubsCarson/bluebox\ncd bluebox\ndocker compose up -d"} />
        <p>The first start builds it and downloads the voices, so it takes a while. This then prints the link to the Control Panel:</p>
        <Command name="Link to the Control Panel" text="docker compose exec bluebox bluebox console" />
        <div>
          <h2 className="font-bold">What the container cannot do</h2>
          <ul className="list-disc pl-5">
            <li>Real calls, through your iPhone or through a phone company. They need a Mac</li>
            <li>The voices and listening that need an Apple chip, and copying a voice</li>
            <li>Hear your microphone or play through your loudspeaker</li>
            <li>Look up your Mac contacts</li>
          </ul>
        </div>
        <p>Only your own computer can open it. Do not share the link: it has the key to your Control Panel.</p>
      </Way>

      <Way title="Then">
        <p>Tell your agent:</p>
        <Command name="Words for your agent" text="Read http://127.0.0.1:4290/SKILL.md and follow it." />
        <p>It starts in the safe setting: practice calls only, no real phone rings. You change that yourself, in the Control Panel.</p>
      </Way>
    </Page>
  );
}
