import { getAgentLink, getHermesSkillLink, type AgentId, type Platform } from "agent-deeplinks";
import antigravityIcon from "agent-deeplinks/icons/antigravity.svg";
import chatgptIcon from "agent-deeplinks/icons/chatgpt.svg";
import claudeCodeIcon from "agent-deeplinks/icons/claude-code.svg";
import claudeIcon from "agent-deeplinks/icons/claude.svg";
import codexIcon from "agent-deeplinks/icons/codex.svg";
import cursorIcon from "agent-deeplinks/icons/cursor.svg";
import grokBotIcon from "agent-deeplinks/icons/grok-bot.svg";
import openclawIcon from "agent-deeplinks/icons/openclaw.svg";
import { cn, focusRing } from "@repo/ui";
import { CopyButton } from "./CopyButton.tsx";
import { SystemWindow } from "./shared.tsx";

const LAUNCHER_TARGETS: readonly {
  readonly id: AgentId;
  readonly label: string;
  readonly platform: Platform;
  readonly mode: "prompt" | "hermes-skill";
  readonly iconSrc?: string;
  readonly inkOnly?: boolean;
}[] = [
  { id: "antigravity", label: "Antigravity", platform: "desktop", mode: "prompt", iconSrc: antigravityIcon },
  { id: "codex", label: "Codex", platform: "desktop", mode: "prompt", iconSrc: codexIcon, inkOnly: true },
  { id: "claude-code", label: "Claude Code", platform: "desktop", mode: "prompt", iconSrc: claudeCodeIcon },
  { id: "grok-bot", label: "Grok Bot", platform: "desktop", mode: "prompt", iconSrc: grokBotIcon, inkOnly: true },
  { id: "chatgpt", label: "ChatGPT", platform: "web", mode: "prompt", iconSrc: chatgptIcon, inkOnly: true },
  { id: "claude", label: "Claude", platform: "desktop", mode: "prompt", iconSrc: claudeIcon },
  { id: "cursor", label: "Cursor", platform: "desktop", mode: "prompt", iconSrc: cursorIcon, inkOnly: true },
  { id: "openclaw", label: "OpenClaw", platform: "desktop", mode: "prompt", iconSrc: openclawIcon },
  { id: "hermes", label: "Hermes", platform: "desktop", mode: "hermes-skill" },
];

const LAUNCHER_BTN_CLASS = cn(
  "btn inline-flex items-center justify-center gap-2 text-foreground no-underline",
  focusRing,
);

function HermesMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.75 shrink-0">
      <path
        d="M8 2v12M5 4.5C6.2 3.3 9.8 3.3 11 4.5M3.5 6.5c1.6-.9 3-.6 4.5.3 1.5-.9 2.9-1.2 4.5-.3M5.5 10c1-.8 4-.8 5 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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
          const href =
            target.mode === "hermes-skill"
              ? (getHermesSkillLink(skillUrl) ?? getAgentLink("hermes", "desktop") ?? undefined)
              : (getAgentLink(target.id, target.platform, { prompt }) ?? undefined);

          if (href === undefined) return null;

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
              {target.iconSrc !== undefined ? (
                <img src={target.iconSrc} alt="" width={15} height={15} decoding="async" className={cn("shrink-0", target.inkOnly && "dark:invert")} />
              ) : (
                <HermesMark />
              )}
              <span className="truncate">{target.label}</span>
            </a>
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
          Rules proved in Dafny
        </a>
      </div>
    </SystemWindow>
  );
}
