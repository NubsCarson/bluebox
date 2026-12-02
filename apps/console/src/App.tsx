import { cn, focusRing } from "@repo/ui";
import { lazy, Suspense, useSyncExternalStore } from "react";
import { AgentLauncherBar } from "./components/AgentLauncherBar.tsx";
import { BentoShowcase } from "./components/BentoShowcase.tsx";
import { CopyButton } from "./components/CopyButton.tsx";
import { HardwareShowcase } from "./components/HardwareShowcase.tsx";
import { AppShell, MacWindow } from "./components/shared.tsx";
import type { ManagedRuntime } from "effect";
import type { ConsoleServices } from "./runtime.vibe";

const LazyConsolePage = lazy(() => import("./ConsolePage.tsx"));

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
  return host.endsWith(".github.io");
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
      void fetch("/api/console/snapshot", {
        headers: { accept: "application/json" },
        signal: controller.signal,
      })
        .then((res) => (gen === liveProbeGen && res.ok ? (res.json() as Promise<unknown>) : null))
        .then((data) => {
          if (gen !== liveProbeGen) return;
          const next = typeof data === "object" && data !== null && "mode" in data && data.mode === "live";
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

const QUICKSTART_SNIPPET = `pnpm bluebox init
pnpm bluebox serve --spawn-voice
CARTESIA_BASE_URL=http://127.0.0.1:4290`;

function PublicLandingMain({
  nodeOrigin,
  liveNodeDetected,
}: {
  readonly nodeOrigin: string;
  readonly liveNodeDetected: boolean;
}) {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 pt-6 pb-16 sm:px-6">
      <AgentLauncherBar nodeOrigin={nodeOrigin} />

      <HardwareShowcase liveNodeDetected={liveNodeDetected} />

      <BentoShowcase />

      <MacWindow
        title="TeachText — Quickstart.sh"
        ariaLabel="Quickstart commands"
        collapsible
        infoStrip={
          <>
            <span>Local loopback · zero cloud keys</span>
            <span>Read-only shell snippet</span>
          </>
        }
        bodyClassName="p-4 sm:p-5"
      >
        <figure className="flex flex-col gap-3">
          <figcaption
            id="quickstart-caption"
            className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs font-bold text-foreground"
          >
            <span className="flex flex-wrap items-baseline gap-2">
              <span>Or run it yourself</span>
              <span className="font-normal text-muted-foreground">(local loopback, zero cloud keys)</span>
            </span>
            <CopyButton text={QUICKSTART_SNIPPET} variant="subtle" ariaLabel="Copy quickstart commands" />
          </figcaption>
          <pre
            role="region"
            aria-labelledby="quickstart-caption"
            tabIndex={0}
            data-bbx="code"
            className="overflow-x-auto rounded-sm bg-background p-4 font-mono text-xs leading-relaxed text-foreground"
          >
            <code>{QUICKSTART_SNIPPET}</code>
          </pre>
        </figure>
      </MacWindow>
    </main>
  );
}

function ConsoleLoadingFallback() {
  return (
    <AppShell
      onConsolePage
      statusSlot={
        <span
          aria-label="Console connection mode"
          className="inline-flex h-7 items-center rounded-sm border border-border bg-secondary px-2 font-mono text-[11px] font-bold text-muted-foreground"
        >
          Connecting
        </span>
      }
    >
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
        <MacWindow title="Bluebox Control Panel" className="mx-auto mt-8 w-full max-w-xl" bodyClassName="text-center">
          <h1 className="font-mono text-base font-bold text-foreground">Loading Bluebox Airgap Console…</h1>
          <p className="mt-2 font-mono text-xs text-muted-foreground">
            Connecting to <code className="font-mono text-foreground">/api/console/snapshot</code> on this host.
          </p>
        </MacWindow>
      </main>
    </AppShell>
  );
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
      <Suspense fallback={<ConsoleLoadingFallback />}>
        <LazyConsolePage runtime={runtime} nodeOrigin={nodeOrigin} />
      </Suspense>
    );
  }

  return (
    <AppShell
      onConsolePage={false}
      statusSlot={
        <a
          href="/console"
          aria-label="Open Console"
          data-bbx="press"
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-sm border border-border px-2.5 font-mono text-[11px] font-bold transition-colors",
            focusRing,
            liveNodeDetected
              ? "bg-info text-primary-foreground hover:opacity-90"
              : "bg-secondary text-foreground hover:bg-foreground hover:text-background",
          )}
        >
          {liveNodeDetected ? (
            <span aria-hidden="true" data-bbx="pulse" className="size-1.5 rounded-full bg-ok" />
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
