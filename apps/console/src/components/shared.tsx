import { cn, focusRing } from "@repo/ui";
import type { ReactNode } from "react";

export function BlueboxMark({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" data-bbx="mark" viewBox="0 0 32 32" className={className}>
      <rect x="2" y="2" width="28" height="28" rx="8" className="fill-primary" />
      {[10, 16, 22].flatMap((y) =>
        [10, 16, 22].map((x) => <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="1.9" className="fill-primary-foreground" />),
      )}
    </svg>
  );
}

export function Panel({
  title,
  ariaLabel = title,
  id,
  className,
  onShown,
  children,
}: {
  readonly title?: string;
  readonly ariaLabel?: string | undefined;
  readonly id?: string;
  readonly className?: string;
  readonly onShown?: ((panel: HTMLElement | null) => void) | undefined;
  readonly children: ReactNode;
}) {
  return (
    <section
      ref={onShown}
      id={id}
      data-bbx="panel"
      aria-label={ariaLabel}
      className={cn(
        "flex min-w-0 scroll-mt-20 flex-col gap-4",
        className,
      )}
    >
      {title === undefined ? null : <h2>{title}</h2>}
      {children}
    </section>
  );
}

export function NavLink({ href, here = false, children }: { readonly href: string; readonly here?: boolean; readonly children: ReactNode }) {
  return (
    <a
      href={href}
      data-bbx="nav-link"
      aria-current={here ? "page" : undefined}
      className={cn(
        "inline-flex min-h-11 items-center rounded-md px-2 whitespace-nowrap no-underline sm:px-3",
        focusRing,
      )}
    >
      {children}
    </a>
  );
}

export function HomeHeader({ low = false, children }: { readonly low?: boolean; readonly children?: ReactNode }) {
  return (
    <header
      data-bbx="home-header"
      className={cn("flex h-15 w-full shrink-0 items-center justify-between px-(--side)", low ? "[@media(height<34rem)]:h-12" : null)}
    >
      <a
        href="/"
        aria-label="bluebox Home"
        className={cn("flex min-h-11 items-center gap-2 rounded-md text-[22px] font-bold tracking-[-0.045em] text-foreground no-underline", focusRing)}
      >
        <BlueboxMark className="size-7 shrink-0" />
        <span>bluebox</span>
      </a>
      {children}
    </header>
  );
}

const FOOTER: readonly (readonly [string, string])[] = [
  ["/plans", "Pricing"],
  ["/terms", "Terms"],
  ["/privacy", "Privacy"],
  ["https://docs.blueboxphone.com", "Docs"],
  ["/developers", "For developers"],
];

export type Room = "black" | "blue" | "red" | "yellow" | "orange" | "cream";

export function AppShell({
  nav,
  help,
  room = "black",
  children,
}: {
  readonly nav: ReactNode;
  readonly help?: string | null;
  readonly room?: Room;
  readonly children: ReactNode;
}) {
  return (
    <div data-bbx="shell" data-room={room} className="flex min-h-svh flex-col text-foreground">
      <header className="sticky top-0 z-30 w-full bg-background max-[19.9rem]:static">
        <div className="flex min-h-15 items-center gap-x-1 px-(--side)">
          <div className="flex min-w-7 flex-1">
            <a
              href="/"
              aria-label="bluebox Home"
              className={cn("flex h-11 flex-wrap content-start gap-x-2 overflow-hidden rounded-md text-[22px] font-bold tracking-[-0.045em] text-foreground no-underline", focusRing)}
            >
              <BlueboxMark className="h-11 w-7 shrink-0" />
              <span className="flex h-11 items-center">bluebox</span>
            </a>
          </div>
          <nav aria-label="Main" className="-mr-2 flex flex-wrap items-center justify-end sm:mr-0">
            {nav}
          </nav>
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <footer>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5">
          {[...FOOTER, ...(help ? [[`mailto:${help}`, "Help"] as const] : [])].map(([href, name]) => (
            <a key={href} href={href} className={cn("inline-flex min-h-11 items-center rounded-md no-underline", focusRing)}>
              {name}
            </a>
          ))}
        </nav>
      </footer>
    </div>
  );
}
