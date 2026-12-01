import { Alert, Card, cn, focusRing } from "@repo/ui";
import { useState } from "react";
import { CallStagePanel } from "./components/CallStagePanel.tsx";
import { PairingPanel } from "./components/PairingPanel.tsx";
import { SafetyPanel } from "./components/SafetyPanel.tsx";
import { AppShell } from "./components/shared.tsx";
import { VoiceLabPanel } from "./components/VoiceLabPanel.tsx";
import { useConsole } from "./useConsole.ts";
import type { ManagedRuntime } from "effect";
import type { ConsoleServices } from "./runtime.vibe";

type DeckTab = "safety" | "calls" | "voice" | "pairing";

const POSTURE_DOT: Readonly<Record<"LocalSafe" | "Supervised" | "LiveAutonomous", string>> = {
  LocalSafe: "bg-ok",
  Supervised: "bg-warn",
  LiveAutonomous: "bg-info",
};

export default function ConsolePage({
  runtime,
  nodeOrigin,
}: {
  readonly runtime?: ManagedRuntime.ManagedRuntime<ConsoleServices, never>;
  readonly nodeOrigin: string;
}) {
  const { snapshot, connectionState, audition, actionError, actions } = useConsole(runtime);
  const [activeTab, setActiveTab] = useState<DeckTab>("safety");

  const statusBadge = (
    <span
      aria-label="Console connection mode"
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-xs",
        connectionState === "live"
          ? "border-ok/40 bg-ok/10 text-ok"
          : "border-border bg-secondary text-muted-foreground",
      )}
    >
      {connectionState === "live" ? (
        <span aria-hidden="true" data-bbx="pulse" className="size-1.5 rounded-full bg-ok" />
      ) : null}
      {connectionState === "live"
        ? "Live Daemon"
        : connectionState === "connecting"
          ? "Connecting"
          : "Offline"}
    </span>
  );

  if (connectionState === "connecting") {
    return (
      <AppShell onConsolePage statusSlot={statusBadge}>
        <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-10 pb-20 sm:px-6">
          <Card className="mx-auto mt-12 max-w-xl gap-3 p-6 text-center">
            <h1 className="text-lg font-semibold text-foreground">Connecting to Local Bluebox Daemon…</h1>
            <p className="text-xs text-muted-foreground">
              Checking <code className="font-mono text-foreground">/api/console/snapshot</code> on this host.
            </p>
          </Card>
        </main>
      </AppShell>
    );
  }

  if (connectionState !== "live") {
    return (
      <AppShell onConsolePage statusSlot={statusBadge}>
        <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-10 pb-20 sm:px-6">
          <Card className="mx-auto mt-12 max-w-xl gap-4 p-6">
            <div className="flex flex-col gap-1.5">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">
                No Local Bluebox Daemon Connected
              </h1>
              <p className="text-xs leading-relaxed text-muted-foreground">
                The human airgap console only controls your live local daemon — never static demo data. Paste{" "}
                <code className="font-mono text-foreground">SKILL.md</code> into your agent so it starts Bluebox, or
                launch it directly:
              </p>
            </div>
            <pre
              role="region"
              aria-label="Start local bluebox daemon"
              tabIndex={0}
              data-bbx="code"
              className="overflow-x-auto rounded-lg border border-border bg-background p-3.5 font-mono text-xs text-foreground"
            >
              <code>{`pnpm bluebox serve --spawn-voice
# then open http://127.0.0.1:4290/console`}</code>
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <a
                href="/"
                data-bbx="press"
                className={cn(
                  "inline-flex items-center rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/50 hover:bg-accent",
                  focusRing,
                )}
              >
                ← Back to Skill Launcher
              </a>
              <a
                href="/SKILL.md"
                target="_blank"
                rel="noopener noreferrer"
                className={cn("font-mono text-xs text-muted-foreground transition-colors hover:text-foreground", focusRing)}
              >
                View SKILL.md →
              </a>
            </div>
          </Card>
        </main>
      </AppShell>
    );
  }

  const resolvedOrigin = snapshot.baseUrl ?? nodeOrigin;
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
    <AppShell onConsolePage statusSlot={statusBadge}>
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-10 pb-20 sm:px-6">
        <section id="console" aria-label="Human Airgap Control Deck" className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">Local Voice Airgap</h1>
              <output
                aria-label="Active posture"
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-0.5 font-mono text-xs text-foreground"
              >
                <span aria-hidden="true" className={cn("size-2 rounded-full", POSTURE_DOT[snapshot.policy.posture])} />
                {snapshot.policy.posture} · v{snapshot.version}
              </output>
              {snapshot.dataDir ? (
                <span
                  title={snapshot.dataDir}
                  className="max-w-full min-w-0 truncate font-mono text-xs text-muted-foreground"
                >
                  {snapshot.dataDir}
                </span>
              ) : null}
            </div>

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
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 font-mono text-xs font-semibold transition-colors",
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

          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5">
              <span className="font-mono text-xs text-muted-foreground">Posture</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
                <span aria-hidden="true" className={cn("size-1.5 rounded-full", POSTURE_DOT[snapshot.policy.posture])} />
                {snapshot.policy.posture}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5">
              <span className="font-mono text-xs text-muted-foreground">Audio Lease</span>
              <span className="font-mono text-xs font-semibold text-foreground">
                {snapshot.call.audioLeaseOwner !== "" ? snapshot.call.audioLeaseOwner : "Free"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5">
              <span className="font-mono text-xs text-muted-foreground">Voice Daemon</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    snapshot.voice.daemonStatus === "DaemonReady" ? "bg-ok" : "bg-warn",
                  )}
                />
                {snapshot.voice.daemonStatus.replace("Daemon", "")}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5">
              <span className="font-mono text-xs text-muted-foreground">Agent Tokens</span>
              <span className="font-mono text-xs font-semibold text-foreground">{activeTokenCount} active</span>
            </div>
          </div>

          <nav aria-label="Airgap control panels" className="flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-bbx="press"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors",
                    focusRing,
                    isActive
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 ? (
                    <span
                      className={cn(
                        "rounded-sm px-1.5 font-mono text-xs",
                        isActive ? "bg-background/20 text-background" : "bg-secondary text-foreground",
                      )}
                    >
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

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
    </AppShell>
  );
}
