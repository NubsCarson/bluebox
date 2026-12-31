import { cn, focusRing } from "@repo/ui";
import type { ReactNode } from "react";
import { OFFERED_MARKETS, marketPath } from "./content/index.ts";
import { FEED_PATH } from "./meta.ts";

export const WIDE = "mx-auto w-full max-w-6xl px-5 sm:px-8";
export const FILLED = "bg-primary text-primary-foreground hover:bg-primary/90";
export const OUTLINED = "border border-border text-foreground hover:border-foreground";
export const BUTTON = cn("inline-flex items-center justify-center rounded-full font-semibold whitespace-nowrap no-underline transition-colors", focusRing);
export const QUIET_LINK = cn("text-muted-foreground no-underline hover:text-foreground hover:underline", focusRing);

export function Bubble({ mine = false, small = false, children }: { readonly mine?: boolean; readonly small?: boolean; readonly children: ReactNode }) {
  return (
    <p
      className={cn(
        "max-w-[90%] rounded-xl text-pretty",
        small ? "px-3 py-2 text-sm leading-snug" : "px-4 py-2.5 text-base",
        mine ? "self-end rounded-br-md bg-primary text-primary-foreground" : "self-start rounded-bl-md bg-muted text-foreground",
      )}
    >
      {children}
    </p>
  );
}

export function BlueboxMark({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className={className}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      {[9, 16, 23].flatMap((y) => [9, 16, 23].map((x) => <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="2.4" className="fill-primary-foreground" />))}
    </svg>
  );
}

function Header({ action }: { readonly action: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
      <div className={cn(WIDE, "flex h-14 items-center justify-between gap-4")}>
        <a href="/" aria-label="bluebox Home" className={cn("flex items-center gap-2 text-base font-bold tracking-tight text-foreground no-underline", focusRing)}>
          <BlueboxMark className="size-6 shrink-0" />
          <span>Bluebox</span>
        </a>
        <nav aria-label="Main" className="flex items-center gap-4 text-sm sm:gap-6">
          {action}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="mt-20 border-t border-border py-10 text-sm">
      <div className={cn(WIDE, "flex flex-col gap-8")}>
        <nav aria-label="Who it's for">
          <h2 className="mb-3 font-semibold text-foreground">Bluebox calls for</h2>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {OFFERED_MARKETS.map((market) => (
              <li key={market.slug}>
                <a href={marketPath(market.slug)} className={QUIET_LINK}>
                  {market.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
          <a href="/blog" className={QUIET_LINK}>
            Blog
          </a>
          <a href="/#pricing" className={QUIET_LINK}>
            Pricing
          </a>
          <a href="/terms" className={QUIET_LINK}>
            Terms
          </a>
          <a href="/privacy" className={QUIET_LINK}>
            Privacy
          </a>
          <a href={FEED_PATH} className={QUIET_LINK}>
            RSS
          </a>
          <a href="/licenses.txt" className={QUIET_LINK}>
            Notices
          </a>
        </nav>
      </div>
    </footer>
  );
}

export function Shell({ action, site = false, children }: { readonly action: ReactNode; readonly site?: boolean; readonly children: ReactNode }) {
  return (
    <div data-site={site ? "" : undefined} className="flex min-h-screen flex-col bg-background text-foreground">
      <Header action={action} />
      <div className="flex-1">{children}</div>
      <Footer />
    </div>
  );
}
