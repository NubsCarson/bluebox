import { Alert, Button, cn, focusRing } from "@repo/ui";
import { useState } from "react";
import { AgentLauncherBar } from "./components/AgentLauncherBar.tsx";
import { CallStagePanel } from "./components/CallStagePanel.tsx";
import { PairingPanel } from "./components/PairingPanel.tsx";
import { SafetyPanel } from "./components/SafetyPanel.tsx";
import { VoiceLabPanel } from "./components/VoiceLabPanel.tsx";
import { useConsole, useTheme } from "./useConsole.ts";
import type { ManagedRuntime } from "effect";
import type { ConsoleServices } from "./runtime.vibe";

type DeckTab = "safety" | "calls" | "voice" | "pairing";

function defaultOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    return window.location.origin;
  }
  return "http://127.0.0.1:4190";
}

function BlueboxMark({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 28 28" className={className}>
      <rect x="2" y="2" width="24" height="24" rx="5" fill="currentColor" />
      <circle cx="9.5" cy="9.5" r="1.8" className="fill-primary-foreground" />
      <circle cx="14" cy="9.5" r="1.8" className="fill-primary-foreground" />
      <circle cx="18.5" cy="9.5" r="1.8" className="fill-primary-foreground" />
      <circle cx="9.5" cy="14" r="1.8" className="fill-primary-foreground" />
      <circle cx="14" cy="14" r="1.8" className="fill-primary-foreground" />
      <circle cx="18.5" cy="14" r="1.8" className="fill-primary-foreground" />
      <rect x="8" y="18.2" width="12" height="2.4" rx="1.2" className="fill-primary-foreground" />
    </svg>
  );
}

export function App({
  runtime,
  nodeOrigin,
}: {
  readonly runtime?: ManagedRuntime.ManagedRuntime<ConsoleServices, never>;
  readonly nodeOrigin?: string;
}) {
  const { snapshot, connectionState, audition, actionError, actions } = useConsole(runtime);
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<DeckTab>("safety");

  const resolvedOrigin = snapshot.baseUrl ?? nodeOrigin ?? defaultOrigin();
  const activeVoiceCount = snapshot.voice.voices.filter((v) => v.active).length;
  const liveCallCount = snapshot.call.calls.filter((c) => c.status === "CallLive").length;
  const pendingPairCount = snapshot.pairing.sessions.filter((s) => s.status === "PairPending").length;
  const activeTokenCount = snapshot.pairing.tokens.filter((t) => t.status === "TokenActive").length;

  const tabs: readonly { readonly id: DeckTab; readonly label: string; readonly count: number }[] = [
    { id: "safety", label: "Safety & Allowlist", count: snapshot.policy.allowlist.length },
    { id: "calls", label: "Call Stage & Relay", count: liveCallCount },
    { id: "voice", label: "Local Voice Lab", count: activeVoiceCount },
    { id: "pairing", label: "Agent Pairing", count: pendingPairCount },
  ];

  return (
    <div data-bbx="stage" className="min-h-screen text-foreground">
      <div aria-hidden="true" data-bbx="grid" />

      <header className="sticky top-0 z-20 border-b border-border bg-card/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <a
              href="/"
              aria-label="bluebox Home"
              className={cn("inline-flex items-center gap-2.5 rounded-md", focusRing)}
            >
              <BlueboxMark className="size-7 shrink-0 text-primary" />
              <span className="font-mono text-sm font-semibold tracking-tight text-foreground">bluebox</span>
            </a>
            <span className="rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
              v{snapshot.version}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              aria-label="Console connection mode"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs",
                connectionState === "live"
                  ? "border-ok bg-ok/15 text-ok"
                  : "border-border bg-secondary text-secondary-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  connectionState === "live" ? "bg-ok" : "bg-muted-foreground",
                )}
              />
              {connectionState === "live" ? "Live Daemon" : "Local Airgap"}
            </span>

            <button
              type="button"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              data-bbx="press"
              onClick={toggleTheme}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-3 font-mono text-xs text-foreground hover:bg-secondary",
                focusRing,
              )}
            >
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>

            <button
              type="button"
              aria-pressed={snapshot.policy.killSwitch}
              data-bbx="press"
              onClick={() => {
                if (snapshot.policy.killSwitch) {
                  actions.clearKillSwitch();
                } else {
                  actions.engageKillSwitch();
                }
              }}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 font-mono text-xs font-semibold",
                focusRing,
                snapshot.policy.killSwitch
                  ? "border-destructive bg-destructive text-destructive-foreground"
                  : "border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive hover:text-destructive-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  snapshot.policy.killSwitch ? "bg-destructive-foreground" : "bg-destructive",
                )}
              />
              {snapshot.policy.killSwitch ? "Kill Switch: ON" : "Kill Switch"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 pt-5 pb-12 sm:px-6">
        <AgentLauncherBar nodeOrigin={resolvedOrigin} />

        <section aria-label="Human Airgap Control Deck" className="flex flex-col gap-3.5 border-t border-border pt-4">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3.5 py-2">
              <span className="font-mono text-xs text-muted-foreground">Posture</span>
              <span className="font-mono text-xs font-semibold text-foreground">{snapshot.policy.posture}</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3.5 py-2">
              <span className="font-mono text-xs text-muted-foreground">Audio Lease</span>
              <span className="font-mono text-xs font-semibold text-foreground">
                {snapshot.call.audioLeaseOwner !== "" ? snapshot.call.audioLeaseOwner : "Free"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3.5 py-2">
              <span className="font-mono text-xs text-muted-foreground">Voice Daemon</span>
              <span className="font-mono text-xs font-semibold text-foreground">
                {snapshot.voice.daemonStatus.replace("Daemon", "")}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3.5 py-2">
              <span className="font-mono text-xs text-muted-foreground">Agent Tokens</span>
              <span className="font-mono text-xs font-semibold text-foreground">{activeTokenCount} active</span>
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <nav aria-label="Airgap control panels" className="flex flex-wrap items-center gap-1.5">
              {tabs.map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  size="sm"
                  variant={activeTab === tab.id ? "primary" : "outline"}
                  aria-current={activeTab === tab.id ? "page" : undefined}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 ? (
                    <span className="rounded-sm bg-background/20 px-1.5 font-mono text-xs">{tab.count}</span>
                  ) : null}
                </Button>
              ))}
            </nav>

            {snapshot.dataDir ? (
              <span
                title={snapshot.dataDir}
                className="max-w-full min-w-0 truncate font-mono text-xs text-muted-foreground"
              >
                {snapshot.dataDir}
              </span>
            ) : null}
          </div>

          {actionError !== "" ? (
            <Alert variant="destructive">{actionError}</Alert>
          ) : snapshot.metadata.lastNotice !== "" ? (
            <Alert variant="info">{snapshot.metadata.lastNotice}</Alert>
          ) : null}

          {activeTab === "safety" ? <SafetyPanel snapshot={snapshot} actions={actions} /> : null}
          {activeTab === "calls" ? <CallStagePanel snapshot={snapshot} actions={actions} /> : null}
          {activeTab === "voice" ? (
            <VoiceLabPanel
              snapshot={snapshot}
              connectionState={connectionState}
              audition={audition}
              actions={actions}
            />
          ) : null}
          {activeTab === "pairing" ? (
            <PairingPanel snapshot={snapshot} nodeOrigin={resolvedOrigin} actions={actions} />
          ) : null}
        </section>
      </main>

      <footer className="border-t border-border px-4 py-4 text-center font-mono text-xs text-muted-foreground sm:px-6">
        bluebox · MIT License · Local Voice OS &amp; Agent Phone · Built on Vibestack &amp; VibeLang
      </footer>
    </div>
  );
}
