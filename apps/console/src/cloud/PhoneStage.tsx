// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import type { ReactNode } from "react";
import { BlueboxMark, type Room } from "../components/shared.tsx";
import "./phone.css";

export function Handset({ rings = false, offHook = false }: { readonly rings?: boolean; readonly offHook?: boolean }) {
  return (
    <span data-ph="handset" data-rings={rings ? "" : undefined} data-off={offHook ? "" : undefined} aria-hidden="true">
      <img src="/handset/body.webp" alt="" width={1000} height={466} draggable={false} />
      <img src="/handset/hand.webp" alt="" width={1000} height={466} draggable={false} />
    </span>
  );
}

export function PhoneStage({ room, way, children }: { readonly room: Room; readonly way?: readonly [href: string, name: string]; readonly children: ReactNode }) {
  const [href, name] = way ?? ["/plans", "Pricing"];
  return (
    <div data-ph="stage" data-room={room}>
      <header data-ph="bar">
        <a href="/" aria-label="bluebox Home">
          <BlueboxMark className="size-7" />
          <span>bluebox</span>
        </a>
        <nav aria-label="Main">
          <a href={href}>{name}</a>
        </nav>
      </header>
      <main>{children}</main>
    </div>
  );
}
