// spec/console/calls.md, "Story: Call somebody from my own phone"
import { cn } from "@repo/ui";
import type { ReactNode } from "react";
import { LinkButton } from "../cloud/parts.tsx";
import { HomeHeader, NavLink } from "../components/shared.tsx";
import type { HomeNow } from "./home.ts";
import { runningCall } from "./home.ts";
import { NotRunning, OpenFromTheApp } from "./OtherTimes.tsx";
import type { OfAStory } from "./parts.tsx";
import { nameOf } from "./words.ts";

const TAB_NAME = "Call · Bluebox";

function BackToTheCall({ now }: { readonly now: HomeNow }) {
  const running = runningCall(now.home);
  return running === undefined || now.home === null ? null : (
    <div data-story='spec/console/calls.md, "Story: Call somebody from my own phone"' role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="flex items-center gap-2.5 font-medium">
        <span aria-hidden="true" data-bbx="pulse" className="size-2.5 rounded-full bg-ok" />
        Bluebox is in a call with {nameOf(now.home.people, running.number)}
      </p>
      <LinkButton href="/" strong>
        Go to the call
      </LinkButton>
    </div>
  );
}

export function HomeFrame({ at, fills = false, tab = TAB_NAME, children }: { readonly at: string; readonly fills?: boolean; readonly tab?: string | undefined; readonly children: ReactNode }) {
  const nameTheTab = (page: HTMLElement | null) => {
    if (page !== null) page.ownerDocument.title = tab;
  };
  return (
    <div ref={nameTheTab} data-bbx="home" data-room="blue" className={cn("flex flex-col bg-background text-foreground", fills ? "h-dvh min-h-[24rem]" : "min-h-dvh")}>
      <HomeHeader low={fills}>
        <nav aria-label="Main" className="-mr-2.5 sm:-mr-3.5">
          <NavLink href="/call/more" here={at === "/call/more"}>
            More
          </NavLink>
        </nav>
      </HomeHeader>
      <main className={cn("flex w-full flex-1 flex-col gap-4 px-(--side) pt-5 sm:pt-8", fills ? "min-h-0 pb-5 [@media(height<34rem)]:pt-1" : "pb-20 max-[22.5rem]:pt-3")}>{children}</main>
    </div>
  );
}

export function HomePlace({ at, now, name, children, ...story }: OfAStory & { readonly at: string; readonly now: HomeNow; readonly name: string; readonly children: ReactNode }) {
  const [back, where] = at === "/call/more" ? ["/", "Back to the call page"] : ["/call/more", "Back"];
  return (
    <HomeFrame at={at}>
      <BackToTheCall now={now} />
      <p className="text-lg">
        <a href={back}>{where}</a>
      </p>
      <section aria-label={name} {...story} className="flex flex-col gap-6">
        {now.at === "locked" ? <OpenFromTheApp /> : now.at === "gone" ? <NotRunning /> : children}
      </section>
    </HomeFrame>
  );
}
