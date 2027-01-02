// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import type { ReactNode } from "react";

export function BlueboxHandset({ disconnected = false }: { readonly disconnected?: boolean }) {
  return (
    <div data-lq="handset-wrap" aria-hidden="true">
      <div data-lq="handset" data-disconnected={disconnected ? "true" : undefined}>
        <img src="/handset/body.webp" alt="" width={1000} height={466} draggable={false} />
        <img src="/handset/hand.webp" alt="" width={1000} height={466} draggable={false} />
        <i data-lq="lamp" />
      </div>
      <div data-lq="handset-shadow" />
    </div>
  );
}

export function PasskeyGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
      <circle cx="8" cy="7.5" r="3.2" />
      <path d="M2.8 16.2c.7-2.5 2.7-4 5.2-4s4.5 1.5 5.2 4" />
      <path d="M14.5 6.5a2 2 0 1 1 2 3.4v2.6m0-1.5h1.6" />
    </svg>
  );
}

export function LiquidAuthCard({
  ariaLabel,
  signal,
  heading,
  display,
  kicker,
  disconnected = false,
  children,
}: {
  readonly ariaLabel: string;
  readonly signal: string;
  readonly heading: string;
  readonly display?: string;
  readonly kicker?: string;
  readonly disconnected?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div data-lq="shell">
      <BlueboxHandset disconnected={disconnected} />
      <section aria-label={ariaLabel} data-lq="glass" className="flex flex-col gap-5">
        <div data-lq="head">
          <span data-lq="signal">
            <span data-lq="signal-dot" data-disconnected={disconnected ? "true" : undefined} aria-hidden="true" />
            {signal}
          </span>
          {kicker === undefined ? null : <p data-lq="404-num">{kicker}</p>}
          <h1 data-lq={display === undefined ? "display" : "eyebrow"}>{heading}</h1>
          {display === undefined ? null : <p data-lq="display">{display}</p>}
        </div>
        {children}
      </section>
    </div>
  );
}
