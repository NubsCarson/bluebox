import { Alert, cn, focusRing } from "@repo/ui";
import { Component, lazy, Suspense, type ReactNode } from "react";
import { AgentLauncherBar } from "./components/AgentLauncherBar.tsx";
import { BentoShowcase } from "./components/BentoShowcase.tsx";
import { CopyButton } from "./components/CopyButton.tsx";
import { HardwareShowcase } from "./components/HardwareShowcase.tsx";
import { AppShell, SystemWindow } from "./components/shared.tsx";
import { pageAt } from "./pages.ts";
import { hostedAddress, surroundings } from "./place.ts";
import { useResource } from "./resource.ts";
import type { ManagedRuntime } from "effect";
import type { ConsoleServices } from "./runtime.vibe";

const LazyConsolePage = lazy(() => import("./ConsolePage.tsx"));

function defaultOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    return window.location.origin;
  }
  return "http://127.0.0.1:4290";
}

function readAddress(initialPath?: string): URL {
  return new URL(initialPath ?? window.location.href, defaultOrigin());
}

const QUICKSTART_SNIPPET = `pnpm bluebox init
pnpm bluebox serve --spawn-voice
CARTESIA_BASE_URL=http://127.0.0.1:4290`;

function WaysToUse({ hostingOpen }: { readonly hostingOpen: boolean }) {
  return (
    <SystemWindow title="Two ways to use it" ariaLabel="Two ways to use it" paneClassName="p-5 sm:p-7">
      <div data-sys="words" className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="flex flex-col items-start gap-3">
          <h2 data-sys="chicago" className="text-xl font-bold">
            Run it yourself
          </h2>
          <p>Free and complete, on your own computer. No account.</p>
          <a href="/run" data-sys="btn" className={cn("btn btn-default text-foreground no-underline", focusRing)}>
            How to run it
          </a>
        </div>
        <div className="flex flex-col items-start gap-3">
          <h2 data-sys="chicago" className="text-xl font-bold">
            Let us host a part
          </h2>
          <p>
            One address that lets online agents use your Bluebox, for a monthly price.
            {hostingOpen ? null : " Not open yet."}
          </p>
          <a href="/prices" data-sys="btn" className={cn("btn text-foreground no-underline", focusRing)}>
            See the prices
          </a>
        </div>
      </div>
    </SystemWindow>
  );
}

function PublicLandingMain({
  nodeOrigin,
  liveNodeDetected,
  hostingOpen,
}: {
  readonly nodeOrigin: string;
  readonly liveNodeDetected: boolean;
  readonly hostingOpen: boolean;
}) {
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-6 pb-16 sm:px-6">
      <AgentLauncherBar nodeOrigin={nodeOrigin} />

      <WaysToUse hostingOpen={hostingOpen} />

      <HardwareShowcase liveNodeDetected={liveNodeDetected} />

      <BentoShowcase />

      <SystemWindow title="Quickstart" ariaLabel="Quickstart commands" collapsible paneClassName="p-5 sm:p-6">
        <figure className="flex flex-col gap-3">
          <figcaption id="quickstart-caption" className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>Run locally</span>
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

function LoadingFallback({ title, what }: { readonly title: string; readonly what: string }) {
  return (
    <AppShell
      onHomePage={false}
      statusSlot={
        <span aria-label="Page state" data-sys="monaco" className="border border-border bg-card px-2 py-0.5 text-xs">
          Loading
        </span>
      }
    >
      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
        <SystemWindow title={title} className="mx-auto mt-6 w-full max-w-lg" paneClassName="text-center">
          <h1 className="text-base font-bold text-foreground">{what}</h1>
        </SystemWindow>
      </main>
    </AppShell>
  );
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

class PageErrorBoundary extends Component<{ readonly children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error("Something went wrong on this page.") };
  }

  override render() {
    if (this.state.error !== null) {
      return (
        <AppShell
          onHomePage={false}
          statusSlot={
            <span aria-label="Page state" data-sys="monaco" className="border border-border bg-card px-2 py-0.5 text-xs">
              Error
            </span>
          }
        >
          <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
            <SystemWindow title="That did not work" className="mx-auto mt-6 w-full max-w-lg" paneClassName="flex flex-col gap-4">
              <h1 data-sys="chicago" className="text-lg font-bold text-foreground">
                This page did not load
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
  const address = readAddress(initialPath);
  if (address.pathname.split("/")[1] === "console") {
    return (
      <PageErrorBoundary>
        <Suspense fallback={<LoadingFallback title="Control Panel" what="Loading Bluebox Control Panel…" />}>
          <LazyConsolePage runtime={runtime} nodeOrigin={nodeOrigin} />
        </Suspense>
      </PageErrorBoundary>
    );
  }

  const entry = pageAt(address.pathname);
  if (entry !== undefined) {
    return (
      <PageErrorBoundary>
        <Suspense fallback={<LoadingFallback title={entry.title} what="Loading…" />}>
          <entry.Page address={address} />
        </Suspense>
      </PageErrorBoundary>
    );
  }

  return <HomePage nodeOrigin={nodeOrigin} />;
}

function HomePage({ nodeOrigin }: { readonly nodeOrigin: string }) {
  const here = useResource(surroundings);
  const hosted = here.place === "HostedService";
  return (
    <AppShell
      onHomePage
      statusSlot={
        <a
          href={hosted ? "/account" : "/console"}
          aria-label={hosted ? "Open your account" : "Open Console"}
          data-sys="btn"
          className={cn("btn inline-flex items-center gap-1.5 text-foreground no-underline", focusRing)}
        >
          {here.live ? <span aria-hidden="true" data-bbx="pulse" className="size-2 rounded-full bg-ok" /> : null}
          <span className="hidden sm:inline">{hosted ? "Your account" : "Open Console"}</span>
          <span className="sm:hidden">{hosted ? "Account" : "Console"}</span>
        </a>
      }
    >
      <PublicLandingMain
        nodeOrigin={nodeOrigin}
        liveNodeDetected={here.live}
        hostingOpen={hosted || hostedAddress() !== undefined}
      />
    </AppShell>
  );
}
