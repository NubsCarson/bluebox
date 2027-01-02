import { getAgentLink, type AgentId, type Platform } from "agent-deeplinks";
import antigravityIcon from "agent-deeplinks/icons/antigravity.svg";
import chatgptIcon from "agent-deeplinks/icons/chatgpt.svg";
import claudeCodeIcon from "agent-deeplinks/icons/claude-code.svg";
import claudeIcon from "agent-deeplinks/icons/claude.svg";
import codexIcon from "agent-deeplinks/icons/codex.svg";
import { Button } from "@repo/ui";
import { CopyButton } from "./CopyButton.tsx";
import { Panel } from "./shared.tsx";

const LAUNCHER_TARGETS: readonly {
  readonly id: AgentId;
  readonly label: string;
  readonly platform: Platform;
  readonly iconSrc: string;
  readonly inkOnly?: boolean;
}[] = [
  { id: "claude-code", label: "Claude Code", platform: "desktop", iconSrc: claudeCodeIcon },
  { id: "claude", label: "Claude", platform: "desktop", iconSrc: claudeIcon },
  { id: "codex", label: "Codex", platform: "desktop", iconSrc: codexIcon, inkOnly: true },
  { id: "chatgpt", label: "ChatGPT", platform: "web", iconSrc: chatgptIcon, inkOnly: true },
  { id: "antigravity", label: "Antigravity", platform: "desktop", iconSrc: antigravityIcon },
];

export function AgentLauncherBar({ nodeOrigin }: { readonly nodeOrigin: string }) {
  const cleanOrigin = nodeOrigin.replace(/\/+$/, "");
  const skillUrl = `${cleanOrigin}/SKILL.md`;
  const prompt = `Read ${skillUrl} and follow it.`;

  return (
    <Panel id="agents" title="Connect your AI app">
      <p>Give your AI app these words. It reads the guide and sets itself up with a Bluebox on your own computer.</p>
      <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted py-2 pr-2 pl-3.5">
        <code className="min-w-0 flex-1 basis-36 font-mono text-sm break-words">{prompt}</code>
        <CopyButton text={prompt} variant="primary" ariaLabel="Copy SKILL.md prompt" />
      </div>
      <p>Or open it with the words already typed:</p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2.5 sm:grid-cols-3">
        {LAUNCHER_TARGETS.map((target) => {
          const href = getAgentLink(target.id, target.platform, { prompt }) ?? undefined;
          if (href === undefined) return null;

          return (
            <Button key={target.id} asChild variant="outline" className="px-2.5">
              <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Launch ${target.label} with bluebox skill`}>
                <img src={target.iconSrc} alt="" width={16} height={16} decoding="async" data-bbx={target.inkOnly ? "ink-icon" : undefined} className="shrink-0" />
                <span>{target.label}</span>
              </a>
            </Button>
          );
        })}
      </div>
    </Panel>
  );
}
