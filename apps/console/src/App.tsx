import { Alert, cn, focusRing } from "@repo/ui";
import { Component, lazy, Suspense, type ReactNode } from "react";
import { AppShell, SystemWindow } from "./components/shared.tsx";
import { pageAt } from "./pages.ts";
import { hostedAddress, placeForNow, surroundings } from "./place.ts";
import { useResource } from "./resource.ts";
import { sitePageAt } from "./site/pages.tsx";
import { NotFoundPage } from "./site/Site.tsx";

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

function LoadingFallback({ title, what }: { readonly title: string; readonly what: string }) {
  return (
    <AppShell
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
          statusSlot={
            <span aria-label="Page state" data-sys="monaco" className="border border-border bg-card px-2 py-0.5 text-xs">
              Error
            </span>
          }
        >
          <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-8 pb-20 sm:px-6">
            <SystemWindow title="That did not work" className="mx-auto mt-6 w-full max-w-lg" paneClassName="flex flex-col gap-4">
              <h1 className="text-lg font-bold text-foreground">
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

export function App({ initialPath }: { readonly initialPath?: string }) {
  const address = readAddress(initialPath);
  if (address.pathname.split("/")[1] === "console") {
    return (
      <PageErrorBoundary>
        <Suspense fallback={<LoadingFallback title="Control Panel" what="Loading Bluebox Control Panel…" />}>
          <LazyConsolePage />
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

  return <SitePages address={address} />;
}

function SitePages({ address }: { readonly address: URL }) {
  const here = useResource(surroundings);
  const site = { place: here.settled ? here.place : placeForNow(), hosted: hostedAddress() };
  return sitePageAt(address.pathname, site) ?? <NotFoundPage {...site} />;
}
