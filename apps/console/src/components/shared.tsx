import { cn } from "@repo/ui";
import type { ReactNode } from "react";
import { Shell } from "../site/Shell.tsx";

export function SystemWindow({
  title,
  details,
  id,
  ariaLabel,
  className,
  paneClassName,
  children,
}: {
  readonly title: string;
  readonly details?: ReactNode;
  readonly id?: string;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly paneClassName?: string;
  readonly children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={ariaLabel}
      data-sys="window"
      className={cn("min-w-0 scroll-mt-20 rounded-xl border border-border bg-card shadow-sm", className)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pt-5 sm:px-7">
        <span className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{title}</span>
        {details ? <div className="flex min-w-0 gap-3 text-xs text-muted-foreground">{details}</div> : null}
      </div>
      <div className={cn("p-5 sm:p-7", paneClassName)}>{children}</div>
    </section>
  );
}

export function AppShell({ statusSlot, children }: { readonly statusSlot?: ReactNode; readonly children: ReactNode }) {
  return <Shell action={statusSlot}>{children}</Shell>;
}
