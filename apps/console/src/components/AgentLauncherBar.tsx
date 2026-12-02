import { getAgentLink, getHermesSkillLink, type AgentId, type Platform } from "agent-deeplinks";
import { AgentIcon, AgentLink } from "agent-deeplinks/react";
import { cn, focusRing } from "@repo/ui";
import { CopyButton } from "./CopyButton.tsx";
import { SystemWindow } from "./shared.tsx";

const LAUNCHER_TARGETS: readonly {
  readonly id: AgentId;
  readonly label: string;
  readonly platform: Platform;
  readonly mode: "prompt" | "hermes-skill";
}[] = [
  { id: "antigravity", label: "Antigravity", platform: "desktop", mode: "prompt" },
  { id: "codex", label: "Codex", platform: "desktop", mode: "prompt" },
  { id: "claude-code", label: "Claude Code", platform: "desktop", mode: "prompt" },
  { id: "grok-bot", label: "Grok Bot", platform: "desktop", mode: "prompt" },
  { id: "chatgpt", label: "ChatGPT", platform: "web", mode: "prompt" },
  { id: "claude", label: "Claude", platform: "desktop", mode: "prompt" },
  { id: "cursor", label: "Cursor", platform: "desktop", mode: "prompt" },
  { id: "openclaw", label: "OpenClaw", platform: "desktop", mode: "prompt" },
  { id: "hermes", label: "Hermes", platform: "desktop", mode: "hermes-skill" },
];

const LAUNCHER_BTN_CLASS = cn(
  "btn inline-flex items-center justify-center gap-2 text-foreground no-underline",
  focusRing,
);

export function AgentLauncherBar({ nodeOrigin }: { readonly nodeOrigin: string }) {
  const cleanOrigin = nodeOrigin.replace(/\/+$/, "");
  const skillUrl = `${cleanOrigin}/SKILL.md`;
  const prompt = `Read ${skillUrl} and follow it.`;

  return (
    <SystemWindow
      id="top"
      title="bluebox"
      ariaLabel="Bluebox welcome and agent launcher"
      paneClassName="flex flex-col items-center gap-6 px-5 py-7 text-center sm:px-10 sm:py-9"
    >
      <div className="flex flex-col items-center gap-2">
        <h1 data-sys="chicago" className="text-balance text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Own your <span className="bg-info px-2.5 py-0.5 text-card">voice.</span>
        </h1>
        <p className="max-w-lg text-base text-foreground">
          Local voice and Mac phone for every AI agent.
        </p>
      </div>

      <div className="flex w-full max-w-2xl items-center justify-between gap-3 border-2 border-border bg-card px-3.5 py-2">
        <code data-sys="monaco" className="min-w-0 flex-1 truncate text-left text-xs text-foreground sm:text-sm">
          $ {prompt}
        </code>
        <CopyButton text={prompt} variant="primary" ariaLabel="Copy SKILL.md prompt" />
      </div>

      <div className="grid w-full max-w-2xl grid-cols-2 gap-2.5 sm:grid-cols-3">
        {LAUNCHER_TARGETS.map((target) => {
          const icon = <AgentIcon agent={target.id} width={15} height={15} className="shrink-0" />;

          if (target.mode === "hermes-skill") {
            const href = getHermesSkillLink(skillUrl) ?? getAgentLink("hermes", "desktop") ?? undefined;
            return (
              <a
                key={target.id}
                href={href}
                data-sys="btn"
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Launch ${target.label} with bluebox skill`}
                className={LAUNCHER_BTN_CLASS}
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
              data-sys="btn"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Launch ${target.label} with bluebox skill`}
              className={LAUNCHER_BTN_CLASS}
            >
              {icon}
              <span className="truncate">{target.label}</span>
            </AgentLink>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>100% MIT</span>
        <span>·</span>
        <a href="https://vibestack.fun" target="_blank" rel="noopener noreferrer">
          Vibestack
        </a>
        <span>·</span>
        <a href="https://vibelang.sh" target="_blank" rel="noopener noreferrer">
          VibeLang
        </a>
        <span>·</span>
        <a href="https://github.com/NubsCarson/bluebox#formal-verification" target="_blank" rel="noopener noreferrer">
          186/186 Proved
        </a>
      </div>
    </SystemWindow>
  );
}
