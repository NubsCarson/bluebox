import { cn, focusRing } from "@repo/ui";
import type { PointerEvent, ReactNode } from "react";

export function trackSpotlight(event: PointerEvent<HTMLElement>): void {
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--mx", `${String(Math.round(event.clientX - rect.left))}px`);
  event.currentTarget.style.setProperty("--my", `${String(Math.round(event.clientY - rect.top))}px`);
}

const KEYPAD_KEYS: readonly { readonly x: number; readonly y: number; readonly tone: boolean }[] = [
  { x: 8.4, y: 12.2, tone: false },
  { x: 14.1, y: 12.2, tone: false },
  { x: 19.8, y: 12.2, tone: false },
  { x: 8.4, y: 16, tone: false },
  { x: 14.1, y: 16, tone: false },
  { x: 19.8, y: 16, tone: false },
  { x: 8.4, y: 19.8, tone: false },
  { x: 14.1, y: 19.8, tone: false },
  { x: 19.8, y: 19.8, tone: false },
  { x: 8.4, y: 23.6, tone: false },
  { x: 14.1, y: 23.6, tone: false },
  { x: 19.8, y: 23.6, tone: true },
];

export function BlueboxMark({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" className={className}>
      <rect x="5" y="2" width="22" height="28" rx="4.5" className="fill-card stroke-border" strokeWidth="1.2" />
      <path d="M6.2 5.4C6.2 3.85 7.45 2.6 9 2.6H23C24.55 2.6 25.8 3.85 25.8 5.4V6.1H6.2V5.4Z" className="fill-info" />
      <rect x="8.5" y="8.4" width="7.5" height="1.3" rx="0.65" className="fill-muted-foreground/60" />
      <path
        d="M17.8 9.05H19.1L19.9 7.6L21.1 10.6L22 9.05H23.4"
        className="stroke-info"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {KEYPAD_KEYS.map((key) => (
        <rect
          key={`${String(key.x)}-${String(key.y)}`}
          x={key.x}
          y={key.y}
          width="3.8"
          height="2.7"
          rx="0.75"
          className={key.tone ? "fill-info" : "fill-secondary stroke-border"}
          strokeWidth={key.tone ? undefined : "0.45"}
        />
      ))}
    </svg>
  );
}

const FOOTER_LINK_CLASS =
  "text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground";

export function AppShell({
  onConsolePage,
  statusSlot,
  children,
}: {
  readonly onConsolePage: boolean;
  readonly statusSlot?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div data-bbx="stage" className="min-h-screen text-foreground">
      <div aria-hidden="true" data-bbx="dots" />
      <header className="sticky top-0 z-20 px-4 pt-4 sm:px-6">
        <div
          data-bbx="nav"
          className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-xl border border-border bg-card/85 px-3 py-2.5 backdrop-blur-md sm:gap-4 sm:px-4"
        >
          <a
            href="/"
            aria-label="bluebox Home"
            className={cn("flex shrink-0 items-center gap-2.5 rounded-lg transition-opacity hover:opacity-85", focusRing)}
          >
            <BlueboxMark className="size-7 shrink-0" />
            <span className="font-mono text-sm font-bold tracking-tight">
              <span className="text-muted-foreground">&lt;</span>
              <span className="text-foreground">bluebox</span>
              <span className="text-muted-foreground">/&gt;</span>
            </span>
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-5 text-xs text-muted-foreground sm:flex">
            {!onConsolePage ? (
              <a href="#demo" className="transition-colors hover:text-foreground">
                Hardware
              </a>
            ) : null}
            <a
              href="/SKILL.md"
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono transition-colors hover:text-foreground"
            >
              SKILL.md
            </a>
            <a
              href="/console"
              aria-current={onConsolePage ? "page" : undefined}
              className={cn(
                "transition-colors hover:text-foreground",
                onConsolePage && "font-medium text-foreground",
              )}
            >
              Console
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {statusSlot}
            <a
              href="https://x.com/nubsvault"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Follow Nubs on X"
              data-bbx="press"
              className={cn(
                "inline-flex size-8 items-center justify-center rounded-lg border border-border bg-secondary text-foreground transition-colors hover:border-foreground/50 hover:bg-accent",
                focusRing,
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5 fill-current">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>
            <a
              href="https://github.com/NubsCarson/bluebox"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Star bluebox on GitHub"
              data-bbx="press"
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/50 hover:bg-accent sm:px-3",
                focusRing,
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-current">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
              <span className="hidden sm:inline">Star</span>
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-current text-warn">
                <path d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z" />
              </svg>
            </a>
          </div>
        </div>
      </header>

      {children}

      <footer className="border-t border-border px-4 py-6 text-center font-mono text-xs text-muted-foreground sm:px-6">
        Handcrafted (mostly) by{" "}
        <a href="https://x.com/nubsvault" target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASS}>
          Nubs
        </a>
        {" · 100% MIT · Built on "}
        <a href="https://vibestack.fun" target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASS}>
          Vibestack
        </a>
        {" · Written in "}
        <a href="https://vibelang.sh" target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASS}>
          VibeLang
        </a>
      </footer>
    </div>
  );
}
