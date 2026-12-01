import { getAgentLink, getHermesSkillLink, type AgentId, type Platform } from "agent-deeplinks";
import { AgentIcon, AgentLink } from "agent-deeplinks/react";
import { cn, focusRing } from "@repo/ui";
import { CopyButton } from "./CopyButton.tsx";

const LAUNCHER_TARGETS: readonly {
  readonly id: AgentId;
  readonly label: string;
  readonly platform: Platform;
  readonly mode: "prompt" | "hermes-skill";
  readonly monochromeDark?: boolean;
}[] = [
  { id: "antigravity", label: "Antigravity", platform: "desktop", mode: "prompt" },
  { id: "codex", label: "Codex", platform: "desktop", mode: "prompt", monochromeDark: true },
  { id: "claude-code", label: "Claude Code", platform: "desktop", mode: "prompt" },
  { id: "chatgpt", label: "ChatGPT", platform: "web", mode: "prompt", monochromeDark: true },
  { id: "claude", label: "Claude", platform: "desktop", mode: "prompt" },
  { id: "cursor", label: "Cursor", platform: "desktop", mode: "prompt", monochromeDark: true },
  { id: "openclaw", label: "OpenClaw", platform: "desktop", mode: "prompt" },
  { id: "hermes", label: "Hermes", platform: "desktop", mode: "hermes-skill", monochromeDark: true },
];

const LAUNCHER_LINK_CLASS = cn(
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-card-foreground shadow-sm hover:bg-accent",
  focusRing,
);

export function AgentLauncherBar({ nodeOrigin }: { readonly nodeOrigin: string }) {
  const cleanOrigin = nodeOrigin.replace(/\/+$/, "");
  const skillUrl = `${cleanOrigin}/SKILL.md`;
  const prompt = `Read ${skillUrl} and pair with Bluebox.`;
  const cartesiaEnv = `CARTESIA_BASE_URL=${cleanOrigin}`;

  return (
    <section aria-labelledby="bluebox-hero-heading" className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-0.5 text-foreground">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
            MIT · Local-First Voice OS
          </span>
          <span>186/186 Dafny proved</span>
          <a
            href="/SKILL.md"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline-offset-4 hover:underline"
          >
            /SKILL.md ↗
          </a>
        </div>
        <h1
          id="bluebox-hero-heading"
          className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
        >
          Local Cartesia-compatible Voice OS &amp; personal agent phone — agents connect in one click, you hold the
          airgap.
        </h1>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div
          data-bbx="skill-command"
          className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2 shadow-sm lg:col-span-7"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span aria-hidden="true" className="font-mono text-xs font-semibold text-primary">
              SKILL
            </span>
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{prompt}</code>
          </div>
          <CopyButton
            text={prompt}
            label="Copy prompt"
            ariaLabel="Copy SKILL.md prompt"
            variant="primary"
          />
        </div>

        <div
          data-bbx="cartesia-endpoint"
          className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2 shadow-sm lg:col-span-5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span aria-hidden="true" className="font-mono text-xs font-semibold text-ok">
              API
            </span>
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{cartesiaEnv}</code>
          </div>
          <CopyButton
            text={cartesiaEnv}
            label="Copy URL"
            ariaLabel="Copy CARTESIA_BASE_URL"
            variant="subtle"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {LAUNCHER_TARGETS.map((target) => {
          const icon = (
            <AgentIcon
              agent={target.id}
              width={16}
              height={16}
              className={cn("shrink-0", target.monochromeDark && "dark:invert")}
            />
          );

          if (target.mode === "hermes-skill") {
            const href = getHermesSkillLink(skillUrl) ?? getAgentLink("hermes", "desktop") ?? undefined;
            return (
              <a
                key={target.id}
                href={href}
                data-bbx="agent"
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${target.label} with bluebox skill`}
                className={LAUNCHER_LINK_CLASS}
              >
                {icon}
                <span className="truncate">{target.label}</span>
              </a>
            );
          }

          return (
            <AgentLink
              key={target.id}
              agent={target.id}
              platform={target.platform}
              options={{ prompt }}
              data-bbx="agent"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${target.label} with bluebox skill`}
              className={LAUNCHER_LINK_CLASS}
            >
              {icon}
              <span className="truncate">{target.label}</span>
            </AgentLink>
          );
        })}
      </div>
    </section>
  );
}
