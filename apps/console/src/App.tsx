import { Alert, cn, focusRing } from "@repo/ui";
import { Component, lazy, Suspense, useSyncExternalStore, type ReactNode } from "react";
import { AgentLauncherBar } from "./components/AgentLauncherBar.tsx";
import { BentoShowcase } from "./components/BentoShowcase.tsx";
import { CopyButton } from "./components/CopyButton.tsx";
import { HardwareShowcase } from "./components/HardwareShowcase.tsx";
import { AppShell, SystemWindow } from "./components/shared.tsx";
import type { ManagedRuntime } from "effect";
import type { ConsoleServices } from "./runtime.vibe";

const LazyConsolePage = lazy(() => import("./ConsolePage.tsx"));

const LIVE_PROBE_TIMEOUT_MS = 5_000;

function defaultOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    return window.location.origin;
  }
  return "http://127.0.0.1:4290";
}

function readCurrentPath(initialPath?: string): string {
  if (initialPath !== undefined) return initialPath;
  if (typeof window !== "undefined" && typeof window.location?.pathname === "string") {
    return window.location.pathname;
  }
  return "/";
}

function isConsoleRoute(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === "/console";
}

function isStaticPublicHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location?.hostname?.toLowerCase() ?? "";
  return (
    host === "blueboxphone.com" ||
    host.endsWith(".blueboxphone.com") ||
    host.endsWith(".pages.dev") ||
    host.endsWith(".workers.dev") ||
    host.endsWith(".github.io")
  );
}

function buildProbeSignal(controller: AbortController): AbortSignal {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" && typeof AbortSignal.any === "function") {
    return AbortSignal.any([controller.signal, AbortSignal.timeout(LIVE_PROBE_TIMEOUT_MS)]);
  }
  return controller.signal;
}

const liveProbeListeners = new Set<() => void>();
let liveProbeValue = false;
let liveProbeGen = 0;
let liveProbeController: AbortController | null = null;

function subscribeLiveProbe(listener: () => void): () => void {
  liveProbeListeners.add(listener);
  if (liveProbeController === null && typeof fetch === "function" && typeof window !== "undefined") {
    const protocol = window.location?.protocol;
    if (protocol === "http:" || protocol === "https:") {
      liveProbeGen += 1;
      const gen = liveProbeGen;
      const controller = new AbortController();
      liveProbeController = controller;
      void fetch("/health", {
        headers: { accept: "application/json" },
        signal: buildProbeSignal(controller),
      })
        .then((res) => (gen === liveProbeGen && res.ok ? (res.json() as Promise<unknown>) : null))
        .then((data) => {
          if (gen !== liveProbeGen) return;
          const next = typeof data === "object" && data !== null && "service" in data && data.service === "bluebox";
          if (next !== liveProbeValue) {
            liveProbeValue = next;
            for (const notify of liveProbeListeners) notify();
          }
        })
        .catch(() => undefined);
    }
  }
  return () => {
    liveProbeListeners.delete(listener);
    if (liveProbeListeners.size === 0) {
      liveProbeGen += 1;
      liveProbeController?.abort();
      liveProbeController = null;
      liveProbeValue = false;
    }
  };
}

function noopSubscribe(): () => void {
  return () => undefined;
}

function readFalse(): boolean {
  return false;
}

function readLiveProbe(): boolean {
  return liveProbeValue;
}

function useLiveNodeDetected(enabled: boolean): boolean {
  return useSyncExternalStore(
    enabled ? subscribeLiveProbe : noopSubscribe,
    enabled ? readLiveProbe : readFalse,
    readFalse,
  );
}

const QUICKSTART_SNIPPET = `git clone https://github.com/NubsCarson/bluebox
cd bluebox
pnpm install
pnpm build
bash packages/voice/native/setup-voice-env.sh
pnpm bluebox init
pnpm bluebox serve --spawn-voice`;

function PublicLandingMain({
  nodeOrigin,
  liveNodeDetected,
}: {
  readonly nodeOrigin: string;
  readonly liveNodeDetected: boolean;
}) {
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-6 pb-16 sm:px-6">
      <AgentLauncherBar nodeOrigin={nodeOrigin} />

      <HardwareShowcase liveNodeDetected={liveNodeDetected} />

      <BentoShowcase />

      <SystemWindow title="Quickstart" ariaLabel="Quickstart commands" collapsible paneClassName="p-5 sm:p-6">
        <figure className="flex flex-col gap-3">
          <figcaption id="quickstart-caption" className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>Run locally (needs Node 26, pnpm 10 and uv)</span>
            <CopyButton text={QUICKSTART_SNIPPET} variant="subtle" ariaLabel="Copy quickstart commands" />
          </figcaption>
          <pre
            role="region"
            aria-labelledby="quickstart-caption"
            tabIndex={0}
            data-sys="monaco"
            className="overflow-x-auto border-2 border-border bg-card p-3.5 text-xs leading-relaxed text-foreground"
          >
            <code>{QUICKSTART_SNIPPET}</code>
          </pre>
        </figure>
      </SystemWindow>
    </main>
  );
}

function ConsoleLoadingFallback() {
  return (
    <AppShell
      onConsolePage
      statusSlot={
        <span aria-label="Console connection mode" data-sys="monaco" className="border border-border bg-card px-2 py-0.5 text-xs">
          Connecting
        </span>
      }
    >
      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
        <SystemWindow title="Control Panel" className="mx-auto mt-6 w-full max-w-lg" paneClassName="text-center">
          <h1 className="text-base font-bold text-foreground">Loading Bluebox Control Panel…</h1>
        </SystemWindow>
      </main>
    </AppShell>
  );
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

class ConsoleErrorBoundary extends Component<{ readonly children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error("Unexpected console rendering error") };
  }

  override render() {
    if (this.state.error !== null) {
      return (
        <AppShell
          onConsolePage
          statusSlot={
            <span aria-label="Console connection mode" data-sys="monaco" className="border border-border bg-card px-2 py-0.5 text-xs">
              Error
            </span>
          }
        >
          <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
            <SystemWindow title="Control Panel Error" className="mx-auto mt-6 w-full max-w-lg" paneClassName="flex flex-col gap-4">
              <h1 data-sys="chicago" className="text-lg font-bold text-foreground">
                Control Panel Failed to Load
              </h1>
              <Alert variant="destructive">{this.state.error.message}</Alert>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  data-sys="btn"
                  onClick={() => this.setState({ error: null })}
                  className={cn("btn btn-default", focusRing)}
                >
                  Retry
                </button>
                <a href="/" data-sys="btn" className={cn("btn text-foreground no-underline", focusRing)}>
                  ← Back
                </a>
              </div>
            </SystemWindow>
          </main>
        </AppShell>
      );
    }
    return this.props.children;
  }
}

export function App({
  runtime,
  nodeOrigin = defaultOrigin(),
  initialPath,
}: {
  readonly runtime?: ManagedRuntime.ManagedRuntime<ConsoleServices, never>;
  readonly nodeOrigin?: string;
  readonly initialPath?: string;
}) {
  const onConsolePage = isConsoleRoute(readCurrentPath(initialPath));
  const liveNodeDetected = useLiveNodeDetected(!onConsolePage && !isStaticPublicHost());

  if (onConsolePage) {
    return (
      <ConsoleErrorBoundary>
        <Suspense fallback={<ConsoleLoadingFallback />}>
          <LazyConsolePage runtime={runtime} nodeOrigin={nodeOrigin} />
        </Suspense>
      </ConsoleErrorBoundary>
    );
  }

  return (
    <AppShell
      onConsolePage={false}
      statusSlot={
        <a
          href="/console"
          aria-label="Open Console"
          data-sys="btn"
          className={cn("btn inline-flex items-center gap-1.5 text-foreground no-underline", focusRing)}
        >
          {liveNodeDetected ? (
            <span aria-hidden="true" data-bbx="pulse" className="size-2 rounded-full bg-ok" />
          ) : null}
          <span className="hidden sm:inline">Open Console</span>
          <span className="sm:hidden">Console</span>
        </a>
      }
    >
      <PublicLandingMain nodeOrigin={nodeOrigin} liveNodeDetected={liveNodeDetected} />
    </AppShell>
  );
}
