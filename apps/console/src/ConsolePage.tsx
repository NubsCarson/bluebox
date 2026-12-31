import { Alert, cn, focusRing } from "@repo/ui";
import { PERMISSION_WORDS, type ConsoleSnapshot, type OwnLinkView } from "@bluebox/core";
import { lazy, Suspense, useState } from "react";
import { AskTwice } from "./cloud/parts.tsx";
import { CONSOLE_LINE, START_LINE } from "./commands.ts";
import { SafetyPanel } from "./components/SafetyPanel.tsx";
import { AppShell, SystemWindow } from "./components/shared.tsx";
import { DASHBOARD } from "./pages.ts";
import { surroundings } from "./place.ts";
import { useResource } from "./resource.ts";
import { useConsole, type ConsoleActions, type ConsoleConnectionState } from "./useConsole.ts";

const LazyCallStagePanel = lazy(() =>
  import("./components/CallStagePanel.tsx").then((module) => ({ default: module.CallStagePanel })),
);
const LazyVoiceLabPanel = lazy(() =>
  import("./components/VoiceLabPanel.tsx").then((module) => ({ default: module.VoiceLabPanel })),
);
const LazyPairingPanel = lazy(() =>
  import("./components/PairingPanel.tsx").then((module) => ({ default: module.PairingPanel })),
);
const LazySessionPanel = lazy(() =>
  import("./components/SessionPanel.tsx").then((module) => ({ default: module.SessionPanel })),
);
const LazySetupPanel = lazy(() =>
  import("./components/SetupPanel.tsx").then((module) => ({ default: module.SetupPanel })),
);

type DeckTab = "sessions" | "safety" | "calls" | "voice" | "pairing" | "setup";

function PanelLoadingFallback() {
  return (
    <div role="status" className="border border-border bg-card p-5 text-xs text-muted-foreground">
      Loading panel…
    </div>
  );
}

function ConsoleStatusBadge({ connectionState }: { readonly connectionState: ConsoleConnectionState }) {
  return (
    <span
      aria-label="Console connection mode"
      data-sys="btn"
      className="btn inline-flex items-center gap-1.5 text-foreground"
    >
      {connectionState === "live" ? <span aria-hidden="true" data-bbx="pulse" className="size-2 rounded-full bg-ok" /> : null}
      {{ live: "Live Daemon", connecting: "Connecting", locked: "Locked", disconnected: "Offline" }[connectionState]}
    </span>
  );
}

// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
function WithoutDaemon({ statusBadge }: { readonly statusBadge: React.ReactNode }) {
  const here = useResource(surroundings);
  if (!here.settled) return null;
  if (here.place !== "HostedService") return <ConsoleOfflineView statusBadge={statusBadge} locked={false} />;
  return (
    <Suspense fallback={null}>
      <DASHBOARD.Page address={new URL(window.location.href)} />
    </Suspense>
  );
}

function ConsoleOfflineView({ statusBadge, locked }: { readonly statusBadge: React.ReactNode; readonly locked: boolean }) {
  return (
    <AppShell statusSlot={statusBadge}>
      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
        <SystemWindow title={locked ? "Control Panel Locked" : "Daemon Offline"} className="mx-auto mt-6 w-full max-w-xl" paneClassName="flex flex-col gap-4">
          <h1 className="text-lg font-bold text-foreground">
            {locked ? "Open the Control Panel From Your Terminal" : "No Local Bluebox Daemon Connected"}
          </h1>
          <pre
            role="region"
            aria-label={locked ? "Unlock the Control Panel" : "Start local bluebox daemon"}
            tabIndex={0}
            data-sys="monaco"
            className="overflow-x-auto border-2 border-border bg-card p-3.5 text-xs text-foreground"
          >
            <code>{locked ? CONSOLE_LINE : `${START_LINE}\n${CONSOLE_LINE}`}</code>
          </pre>
          {locked ? null : (
            <p>
              Not installed yet? <a href="/run">See how to run it</a>.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <a href="/" data-sys="btn" className={cn("btn text-foreground no-underline", focusRing)}>
              ← Back
            </a>
            <a href="/SKILL.md" target="_blank" rel="noopener noreferrer" className={focusRing}>
              SKILL.md →
            </a>
          </div>
        </SystemWindow>
      </main>
    </AppShell>
  );
}

function ConsoleHeader({
  snapshot,
  activeTokenCount,
  actions,
}: {
  readonly snapshot: ConsoleSnapshot;
  readonly activeTokenCount: number;
  readonly actions: ConsoleActions;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-border pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold text-foreground">
            Control Panel
          </h1>
          <output aria-label="Active posture" data-sys="monaco" className="border border-border bg-secondary px-2 py-0.5 text-xs">
            {snapshot.policy.posture} · v{snapshot.version}
          </output>
        </div>

        <button
          type="button"
          aria-pressed={snapshot.policy.killSwitch}
          data-sys={snapshot.policy.killSwitch ? "btn-active" : "btn"}
          onClick={() => {
            if (snapshot.policy.killSwitch) {
              actions.clearKillSwitch();
            } else {
              actions.engageKillSwitch();
            }
          }}
          className={cn("btn", focusRing)}
        >
          {snapshot.policy.killSwitch ? "Kill Switch: ON" : "Kill Switch"}
        </button>
      </div>

      <div data-sys="monaco" className="grid grid-cols-2 gap-2 text-xs lg:grid-cols-4">
        <div className="flex justify-between gap-2 border border-border bg-card px-2.5 py-1.5">
          <span className="text-muted-foreground">Posture</span>
          <span>{snapshot.policy.posture}</span>
        </div>
        <div className="flex justify-between gap-2 border border-border bg-card px-2.5 py-1.5">
          <span className="text-muted-foreground">Lease</span>
          <span>{snapshot.call.audioLeaseOwner !== "" ? snapshot.call.audioLeaseOwner : "Free"}</span>
        </div>
        <div className="flex justify-between gap-2 border border-border bg-card px-2.5 py-1.5">
          <span className="text-muted-foreground">Voice</span>
          <span>{snapshot.voice.daemonStatus.replace("Daemon", "")}</span>
        </div>
        <div className="flex justify-between gap-2 border border-border bg-card px-2.5 py-1.5">
          <span className="text-muted-foreground">Tokens</span>
          <span>{activeTokenCount} active</span>
        </div>
      </div>
    </div>
  );
}

function LinkStatus({ link, onSwitchOff }: { readonly link: OwnLinkView | null; readonly onSwitchOff: () => void }) {
  return (
    <section
      aria-label="Link to online agents"
      data-story='spec/core/link.md, "Story: Reach my own Bluebox from an online agent"'
      data-sys="words"
      className="flex flex-col items-start gap-2 border border-border bg-card p-3"
    >
      {link === null ? (
        <p>Link to online agents: off</p>
      ) : (
        <>
          <p className="font-bold">
            {link.connected
              ? "Online agents can reach this computer through a link"
              : "A link for online agents is set up, but not connected right now"}
          </p>
          <p className="w-full break-all">
            Address: <code data-sys="monaco">{link.address}</code>
          </p>
          <p>Allowed: {link.allowed.map((each) => PERMISSION_WORDS[each].toLowerCase()).join("; ")}. You approve each agent on your account page.</p>
          <AskTwice
            action="Switch the link off"
            question="Switch the link off? Online agents lose this computer at once. To link it again you need a new code from your account page."
            yes="Yes, switch it off"
            busy={false}
            onYes={onSwitchOff}
          />
        </>
      )}
    </section>
  );
}

export default function ConsolePage() {
  const { snapshot, connectionState, audition, actionError, issuedToken, actions } = useConsole();
  const [activeTab, setActiveTab] = useState<DeckTab>("sessions");
  const statusBadge = <ConsoleStatusBadge connectionState={connectionState} />;

  if (connectionState === "connecting") {
    return (
      <AppShell statusSlot={statusBadge}>
        <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
          <SystemWindow title="Control Panel" className="mx-auto mt-6 w-full max-w-lg" paneClassName="text-center">
            <h1 className="text-base font-bold text-foreground">Connecting to Bluebox…</h1>
          </SystemWindow>
        </main>
      </AppShell>
    );
  }

  if (connectionState === "disconnected") {
    return <WithoutDaemon statusBadge={statusBadge} />;
  }
  if (connectionState !== "live" || snapshot === undefined) {
    return <ConsoleOfflineView statusBadge={statusBadge} locked={connectionState === "locked"} />;
  }

  const activeVoiceCount = snapshot.voice.voices.filter((v) => v.active).length;
  const liveCallCount = snapshot.call.calls.filter((c) => c.status === "CallLive").length;
  const pendingPairCount = snapshot.pairing.sessions.filter((s) => s.status === "PairPending").length;
  const activeTokenCount = snapshot.pairing.tokens.filter((t) => t.status === "TokenActive").length;

  const tabs: readonly { readonly id: DeckTab; readonly label: string; readonly count: number }[] = [
    { id: "sessions", label: "Calls for You", count: snapshot.sessions.filter((view) => view.session.status === "SessionCalling").length },
    { id: "safety", label: "Safety & Allowlist", count: snapshot.policy.allowlist.length },
    { id: "calls", label: "Call Stage & Relay", count: liveCallCount },
    { id: "voice", label: "Local Voice Lab", count: activeVoiceCount },
    { id: "pairing", label: "Agent Pairing", count: pendingPairCount },
    { id: "setup", label: "Setup", count: 0 },
  ];

  return (
    <AppShell statusSlot={statusBadge}>
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-6 pb-20 sm:px-6">
        <SystemWindow
          id="console"
          title="Control Panel"
          ariaLabel="Human Airgap Control Deck"
          details={
            <>
              <span>{snapshot.policy.posture}</span>
              <span className="truncate">{snapshot.dataDir}</span>
            </>
          }
          paneClassName="flex flex-col gap-5 p-5 sm:p-6"
        >
          <ConsoleHeader snapshot={snapshot} activeTokenCount={activeTokenCount} actions={actions} />

          <LinkStatus link={snapshot.link} onSwitchOff={actions.switchOffLink} />

          <nav aria-label="Airgap control panels" className="flex flex-wrap items-center gap-2">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  data-sys={isActive ? "btn-active" : "btn"}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn("btn inline-flex items-center gap-1.5", focusRing)}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 ? <span className="text-xs">({tab.count})</span> : null}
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
          {activeTab !== "safety" ? (
            <Suspense fallback={<PanelLoadingFallback />}>
              {activeTab === "sessions" ? <LazySessionPanel snapshot={snapshot} actions={actions} /> : null}
              {activeTab === "calls" ? <LazyCallStagePanel snapshot={snapshot} actions={actions} /> : null}
              {activeTab === "voice" ? (
                <LazyVoiceLabPanel
                  snapshot={snapshot}
                  audition={audition}
                  actions={actions}
                />
              ) : null}
              {activeTab === "pairing" ? (
                <LazyPairingPanel
                  snapshot={snapshot}
                  nodeOrigin={snapshot.baseUrl}
                  issuedToken={issuedToken}
                  actions={actions}
                />
              ) : null}
              {activeTab === "setup" ? <LazySetupPanel /> : null}
            </Suspense>
          ) : null}
        </SystemWindow>
      </main>
    </AppShell>
  );
}
