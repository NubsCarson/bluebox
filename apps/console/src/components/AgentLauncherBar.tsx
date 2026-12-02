import { getAgentLink, getHermesSkillLink, type AgentId, type Platform } from "agent-deeplinks";
import { AgentIcon, AgentLink } from "agent-deeplinks/react";
import { cn, focusRing } from "@repo/ui";
import { CopyButton } from "./CopyButton.tsx";
import { MacWindow } from "./shared.tsx";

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

const PILL_LINK_CLASS = cn(
  "inline-flex items-center gap-1 rounded-sm border border-border bg-card px-2 py-0.5 font-mono text-xs font-bold text-foreground transition-colors hover:bg-foreground hover:text-background",
  focusRing,
);

const LAUNCHER_LINK_CLASS = cn(
  "inline-flex items-center justify-center gap-2 rounded-sm bg-card px-3 py-2 font-mono text-xs font-bold text-foreground",
  focusRing,
);

export function AgentLauncherBar({ nodeOrigin }: { readonly nodeOrigin: string }) {
  const cleanOrigin = nodeOrigin.replace(/\/+$/, "");
  const skillUrl = `${cleanOrigin}/SKILL.md`;
  const prompt = `Read ${skillUrl} and follow it.`;

  return (
    <MacWindow
      id="top"
      title="Bluebox HD — Voice OS & Agent Phone"
      ariaLabel="Bluebox welcome and agent launcher"
      infoStrip={
        <>
          <span>8 agents supported · 127.0.0.1:4290 · 100% local loopback</span>
          <span>1971 Wozniak MF · 1984 System 6</span>
        </>
      }
      bodyClassName="flex flex-col items-center gap-6 px-4 py-7 text-center sm:px-8 sm:py-9"
    >
      <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-xs text-muted-foreground">
        <span className="rounded-sm border border-border bg-secondary px-2 py-0.5 font-bold text-foreground">
          100% MIT
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span>Built on</span>
          <a
            href="https://vibestack.fun"
            target="_blank"
            rel="noopener noreferrer"
            data-bbx="press"
            className={PILL_LINK_CLASS}
          >
            <span>Vibestack</span>
            <span aria-hidden="true">↗</span>
          </a>
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span>Written in</span>
          <a
            href="https://vibelang.sh"
            target="_blank"
            rel="noopener noreferrer"
            data-bbx="press"
            className={PILL_LINK_CLASS}
          >
            <span>VibeLang</span>
            <span aria-hidden="true">↗</span>
          </a>
        </span>
        <a
          href="https://github.com/NubsCarson/bluebox#formal-verification"
          target="_blank"
          rel="noopener noreferrer"
          data-bbx="press"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-sm border border-border bg-info px-2.5 py-0.5 font-mono text-xs font-bold text-primary-foreground transition-opacity hover:opacity-90",
            focusRing,
          )}
        >
          <span aria-hidden="true" className="size-1.5 rounded-full bg-primary-foreground" />
          <span>186/186 Proved</span>
        </a>
      </div>

      <h1 className="text-balance text-4xl font-extrabold tracking-tight text-foreground sm:text-6xl">
        Own your{" "}
        <span className="inline-block rounded-sm border-2 border-border bg-info px-3.5 py-0.5 text-primary-foreground shadow-sm">
          voice.
        </span>
      </h1>

      <p className="max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
        One link gives every AI agent sub-60ms local speech, transcription, and your personal Mac phone line.
      </p>

      <div className="flex w-full max-w-2xl flex-col items-center gap-2">
        <div
          data-bbx="command"
          className="flex w-full items-center justify-between gap-3 rounded-sm bg-background px-3.5 py-2.5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span aria-hidden="true" className="font-mono text-xs font-bold text-info">
              $
            </span>
            <code className="min-w-0 flex-1 truncate text-left font-mono text-xs text-foreground sm:text-sm">
              {prompt}
            </code>
          </div>
          <CopyButton text={prompt} variant="primary" ariaLabel="Copy SKILL.md prompt" />
        </div>
        <p className="font-mono text-xs text-muted-foreground">
          Drop-in Cartesia API at 127.0.0.1:4290 · zero cloud bills, zero typing required.
        </p>
      </div>

      <div className="grid w-full max-w-2xl grid-cols-2 gap-2.5 sm:grid-cols-4">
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
                aria-label={`Launch ${target.label} with bluebox skill`}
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
              aria-label={`Launch ${target.label} with bluebox skill`}
              className={LAUNCHER_LINK_CLASS}
            >
              {icon}
              <span className="truncate">{target.label}</span>
            </AgentLink>
          );
        })}
      </div>
    </MacWindow>
  );
}
