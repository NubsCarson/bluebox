// spec/console/index.md, "Story: Start calling as myself from any page"; spec/core/plans.md, "Story: Call as myself with fifteen minutes free"
import { CLOUD_ITEMS, CLOUD_METERS, Plans } from "@bluebox/core";
import { cn, focusRing } from "@repo/ui";
import type { ReactNode } from "react";
import { linksToHosted, type Place } from "../../gen/console.ts";
import { DAY_LIMITS, ITEM_NAMES, dollars, priceOf } from "../cloud/words.ts";
import { count } from "./analytics.ts";
import { BLOG, HOME } from "./content/home.ts";
import { CLONE_SLUG, MARKETS, POSTS, marketPath, postPath } from "./content/index.ts";
import type { Block, Faq, Market, Post } from "./content/types.ts";
import { BlueboxMark, QUIET_LINK, Shell, WIDE } from "./Shell.tsx";
import { startLink } from "./start.ts";

export interface SiteProps {
  readonly place: Place;
  readonly hosted: string | undefined;
}

const NARROW = "mx-auto w-full max-w-2xl px-5 sm:px-8";
const FILLED = "bg-primary text-primary-foreground hover:bg-primary/90";
const OUTLINED = "border border-border text-foreground hover:border-foreground";
const BUTTON = cn("inline-flex items-center justify-center rounded-full font-semibold whitespace-nowrap no-underline transition-colors", focusRing);

function StartButton({ place, hosted, where, large = false }: SiteProps & { readonly where: string; readonly large?: boolean }) {
  const { start, href, label, invite } = startLink(place, hosted);
  return (
    <a
      href={href}
      data-story='spec/console/index.md, "Story: Start calling as myself from any page"'
      data-quint="startsAt"
      data-start={start}
      onClick={() => count("start_click", { where, start })}
      data-bbx={large ? "cta" : undefined}
      className={cn(BUTTON, FILLED, large ? "px-7 py-3.5 text-lg" : "px-4 py-2 text-sm")}
    >
      {large ? invite : label}
    </a>
  );
}

function CloneButton({ where }: { readonly where: string }) {
  return (
    <a
      href={marketPath(CLONE_SLUG)}
      onClick={() => count("clone_click", { where })}
      className={cn(BUTTON, OUTLINED, "px-7 py-3.5 text-lg")}
    >
      Clone your voice
    </a>
  );
}

function Actions({ place, hosted, where, clone = true }: SiteProps & { readonly where: string; readonly clone?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <StartButton place={place} hosted={hosted} where={where} large />
      {clone ? <CloneButton where={where} /> : null}
    </div>
  );
}

function Page({ place, hosted, children }: SiteProps & { readonly children: ReactNode }) {
  return (
    <Shell site action={<StartButton place={place} hosted={hosted} where="header" />}>
      <main>{children}</main>
    </Shell>
  );
}

function Hero({
  title,
  sub,
  aside,
  children,
}: {
  readonly title: string;
  readonly sub: string;
  readonly aside: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div data-bbx="hero" className="relative isolate overflow-hidden">
      <section className={cn(WIDE, "grid grid-cols-1 items-center gap-10 pt-10 pb-14 lg:min-h-[calc(100svh-3.5rem)] lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:py-10")}>
        <div data-bbx="rise" className="flex flex-col items-start gap-6">
          <h1 data-bbx="shine" className="text-5xl leading-none font-bold tracking-tighter text-balance sm:text-7xl">
            {title}
          </h1>
          <p className="max-w-lg text-lg text-pretty text-muted-foreground sm:text-xl">{sub}</p>
          {children}
        </div>
        {aside}
      </section>
    </div>
  );
}

function Bubble({ mine = false, children }: { readonly mine?: boolean; readonly children: ReactNode }) {
  return (
    <p
      className={cn(
        "max-w-[90%] rounded-xl px-4 py-2.5 text-base text-pretty",
        mine ? "self-end rounded-br-md bg-primary text-primary-foreground" : "self-start rounded-bl-md bg-muted text-foreground",
      )}
    >
      {children}
    </p>
  );
}

function Asks({ asks }: { readonly asks: readonly string[] }) {
  return (
    <div role="group" aria-label="Things you can ask" data-bbx="asks" className="flex flex-col gap-3 rounded-xl border border-border bg-card/70 p-5 shadow-lg backdrop-blur sm:p-7">
      <span className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Just type</span>
      {asks.map((ask) => (
        <Bubble key={ask} mine>
          {ask}
        </Bubble>
      ))}
    </div>
  );
}

function ExampleCall() {
  return (
    <div
      role="group"
      aria-label="An example call"
      data-bbx="call"
      className="flex flex-col gap-4 rounded-xl border border-border bg-card/70 p-5 shadow-lg backdrop-blur sm:p-6"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <BlueboxMark className="size-5 shrink-0" />
          Bluebox
        </span>
        <span className="flex items-center gap-2 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
          <span aria-hidden="true" data-bbx="pulse" className="size-1.5 rounded-full bg-ok" />
          In your voice
        </span>
      </div>
      <Bubble mine>{HOME.example.ask}</Bubble>
      <p className="flex items-center gap-3 self-start px-1 text-sm text-muted-foreground">
        <span aria-hidden="true" data-bbx="wave" className="flex h-4 items-center gap-0.5">
          <i className="h-full w-0.5 rounded-full bg-ok" />
          <i className="h-full w-0.5 rounded-full bg-ok" />
          <i className="h-full w-0.5 rounded-full bg-ok" />
          <i className="h-full w-0.5 rounded-full bg-ok" />
          <i className="h-full w-0.5 rounded-full bg-ok" />
        </span>
        {HOME.example.during}
      </p>
      <Bubble>{HOME.example.answer}</Bubble>
    </div>
  );
}

function Trio({ label, items }: { readonly label: string; readonly items: readonly { readonly title: string; readonly body: string }[] }) {
  return (
    <section aria-label={label} className={cn(WIDE, "pb-16")}>
      <ol className="grid grid-cols-1 gap-8 sm:grid-cols-3">
        {items.map(({ title, body }, at) => (
          <li key={title} className="flex flex-col gap-2 border-t-2 border-foreground pt-4">
            <span className="text-sm font-semibold text-info">{at + 1}</span>
            <h3 className="text-xl font-bold">{title}</h3>
            <p className="text-pretty text-muted-foreground">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Questions({ faq }: { readonly faq: readonly Faq[] }) {
  return (
    <section aria-label="Questions" className={cn(NARROW, "pb-16")}>
      <h2 className="mb-6 text-3xl font-bold tracking-tight">Questions</h2>
      <dl className="flex flex-col gap-6">
        {faq.map(({ q, a }) => (
          <div key={q} className="flex flex-col gap-1.5">
            <dt className="text-lg font-semibold">{q}</dt>
            <dd className="text-pretty text-muted-foreground">{a}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const FREE_MINUTES = Plans.freeCallSeconds / 60;
const CALL_MINUTE = dollars(Plans.callChargeMicros(60, 0));

const PRICES: readonly { readonly price: string; readonly what: string }[] = [
  { price: "Free", what: `Your first ${String(FREE_MINUTES)} minutes of calls` },
  { price: CALL_MINUTE, what: "A minute, after that" },
  { price: "Free", what: "A copy of your own voice" },
];

const EVER_SOLD = CLOUD_ITEMS.filter((item) => Plans.isOffered(item, true, true, true));

const USES: Readonly<Record<Plans.Meter, { readonly what: string; readonly units: number; readonly per: string }>> = {
  CallSeconds: { what: "Calling", units: 60, per: "a minute" },
  SpokenLetters: { what: "Speaking", units: 1_000, per: "for 1,000 letters" },
  HeardSeconds: { what: "Listening to a file", units: 60, per: "a minute" },
};

const ROW = "flex flex-wrap justify-between gap-x-4";

function WhereYouAre({ place, hosted }: SiteProps) {
  const words =
    place === "OwnComputer"
      ? "You are looking at your own copy. It sells nothing, and it never calls us unless you link it."
      : place === "PublicSite" && !linksToHosted(place, hosted !== undefined)
        ? "Hosting is not open yet. These are the planned prices. Nothing is for sale today."
        : undefined;
  return words === undefined ? null : (
    <p data-story='spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"'>{words}</p>
  );
}

function Pricing({ place, hosted }: SiteProps) {
  return (
    <section
      id="pricing"
      aria-label="Pricing"
      data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"'
      className={cn(WIDE, "flex scroll-mt-20 flex-col items-center gap-8 py-16")}
    >
      <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Pricing</h2>
      <ul className="grid w-full max-w-3xl grid-cols-1 gap-4 sm:grid-cols-3">
        {PRICES.map(({ price, what }) => (
          <li key={what} className="flex flex-col items-center gap-1 rounded-xl border border-border bg-card p-6 text-center">
            <span className="text-4xl font-bold tracking-tight">{price}</span>
            <span className="text-muted-foreground">{what}</span>
          </li>
        ))}
      </ul>
      <details
        data-story='spec/core/plans.md, "Story: See what hosting costs"'
        className="w-full max-w-3xl text-sm text-muted-foreground"
      >
        <summary className={cn("mx-auto w-fit cursor-pointer", focusRing)}>Every price</summary>
        <div className="mt-4 flex flex-col gap-3">
          <ul className="flex flex-col gap-1">
            {CLOUD_METERS.map((meter) => (
              <li key={meter} className={ROW}>
                <span>{USES[meter].what}</span>
                <span>
                  {dollars(Plans.chargeMicros(meter, USES[meter].units))} {USES[meter].per}
                </span>
              </li>
            ))}
            {EVER_SOLD.map((item) => (
              <li key={item} className={ROW}>
                <span>{ITEM_NAMES[item]}</span>
                <span>{priceOf(item)}</span>
              </li>
            ))}
          </ul>
          <p>You pay first and spend after. At zero, work stops. You never get a bill for more.</p>
          <p>{DAY_LIMITS}</p>
          <WhereYouAre place={place} hosted={hosted} />
        </div>
      </details>
    </section>
  );
}

export function HomePage({ place, hosted }: SiteProps) {
  return (
    <Page place={place} hosted={hosted}>
      <Hero title={HOME.headline} sub={HOME.sub} aside={<ExampleCall />}>
        <Actions place={place} hosted={hosted} where="home_hero" />
      </Hero>
      <Pricing place={place} hosted={hosted} />
    </Page>
  );
}

export function NotFoundPage({ place, hosted }: SiteProps) {
  return (
    <Page place={place} hosted={hosted}>
      <section
        aria-label="Page not found"
        data-story='spec/console/index.md, "Story: Start calling as myself from any page"'
        className={cn(NARROW, "flex flex-col items-start gap-6 py-20")}
      >
        <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">There is no page here.</h1>
        <p className="text-xl text-pretty text-muted-foreground">The address may be old or have a typing mistake.</p>
        <Actions place={place} hosted={hosted} where="not_found" clone={false} />
        <nav aria-label="Try instead" className="flex flex-wrap gap-x-6 gap-y-2">
          <a href="/" className={QUIET_LINK}>
            Front page
          </a>
          <a href="/blog" className={QUIET_LINK}>
            Blog
          </a>
        </nav>
      </section>
    </Page>
  );
}

function Crumbs({ trail }: { readonly trail: readonly { readonly name: string; readonly href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
      <ol className="flex flex-wrap gap-x-2">
        {trail.map(({ name, href }, at) => (
          <li key={name} className="flex gap-x-2">
            {at > 0 ? <span aria-hidden="true">/</span> : null}
            {href === undefined ? (
              <span aria-current="page">{name}</span>
            ) : (
              <a href={href} className={QUIET_LINK}>
                {name}
              </a>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function PostCard({ post }: { readonly post: Post }) {
  return (
    <a
      href={postPath(post.slug)}
      className={cn("group flex flex-col gap-2 rounded-xl border border-border p-6 text-foreground no-underline hover:border-foreground", focusRing)}
    >
      <h3 className="text-xl font-bold text-balance group-hover:underline">{post.title}</h3>
      <p className="text-pretty text-muted-foreground">{post.description}</p>
    </a>
  );
}

export function MarketPage({ place, hosted, market }: SiteProps & { readonly market: Market }) {
  const post = POSTS.find((each) => each.slug === market.post);
  const cloning = market.slug === CLONE_SLUG;
  return (
    <Page place={place} hosted={hosted}>
      <Hero title={market.headline} sub={market.sub} aside={<Asks asks={market.asks} />}>
        <Actions place={place} hosted={hosted} where={`${market.slug}_hero`} clone={!cloning} />
      </Hero>
      <Trio label="Why Bluebox" items={market.points} />
      <Questions faq={market.faq} />
      {post === undefined ? null : (
        <section aria-label="Read more" className={cn(NARROW, "pb-16")}>
          <h2 className="mb-4 text-sm font-semibold tracking-wide text-muted-foreground uppercase">From the blog</h2>
          <PostCard post={post} />
        </section>
      )}
    </Page>
  );
}

export function BlogPage({ place, hosted }: SiteProps) {
  return (
    <Page place={place} hosted={hosted}>
      <section className={cn(WIDE, "flex flex-col gap-3 pt-10 pb-8")}>
        <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">{BLOG.headline}</h1>
        <p className="max-w-xl text-xl text-pretty text-muted-foreground">{BLOG.description}</p>
      </section>
      <section aria-label="Posts" className={cn(WIDE, "grid grid-cols-1 gap-5 pb-8 sm:grid-cols-2 lg:grid-cols-3")}>
        {POSTS.map((post) => (
          <PostCard key={post.slug} post={post} />
        ))}
      </section>
    </Page>
  );
}

function wordsOf(block: Block): readonly string[] {
  if ("h2" in block) return [block.h2];
  if ("p" in block) return [block.p];
  return "ul" in block ? block.ul : block.ol;
}

function BlockView({ block }: { readonly block: Block }) {
  if ("h2" in block) return <h2 className="mt-6 text-2xl font-bold tracking-tight text-balance">{block.h2}</h2>;
  if ("p" in block) return <p className="text-pretty">{block.p}</p>;
  const items = "ul" in block ? block.ul : block.ol;
  const List = "ul" in block ? "ul" : "ol";
  return (
    <List className={cn("flex flex-col gap-2 pl-6", "ul" in block ? "list-disc" : "list-decimal")}>
      {items.map((item) => (
        <li key={item} className="text-pretty">
          {item}
        </li>
      ))}
    </List>
  );
}

export function PostPage({ place, hosted, post }: SiteProps & { readonly post: Post }) {
  const market = MARKETS.find((each) => each.slug === post.market);
  return (
    <Page place={place} hosted={hosted}>
      <article className={cn(NARROW, "flex flex-col gap-5 pt-8 pb-12 text-lg leading-relaxed")}>
        <Crumbs trail={[{ name: "Bluebox", href: "/" }, { name: "Blog", href: "/blog" }, { name: post.title }]} />
        <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">{post.title}</h1>
        <p className="border-l-4 border-info pl-4 text-xl text-pretty">{post.summary}</p>
        {post.body.map((block) => (
          <BlockView key={wordsOf(block).join(" ")} block={block} />
        ))}
        {market === undefined ? null : (
          <aside aria-label="Bluebox" className="mt-6 flex flex-col items-start gap-4 rounded-xl bg-muted p-6 sm:p-8">
            <h2 className="text-2xl font-bold text-balance">{market.headline}</h2>
            <p className="text-pretty text-muted-foreground">{market.sub}</p>
            <div className="flex flex-wrap items-center gap-4">
              <StartButton place={place} hosted={hosted} where={`${post.slug}_post`} large />
              <a href={marketPath(market.slug)} className={cn("text-base text-foreground", focusRing)}>
                How it works
              </a>
            </div>
          </aside>
        )}
      </article>
      <Questions faq={post.faq} />
      <section aria-label="Sources" className={cn(NARROW, "pb-8 text-sm")}>
        <h2 className="mb-3 font-semibold">Sources</h2>
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground">
          {post.sources.map(({ name, url }) => (
            <li key={url}>
              <a href={url} rel="noopener noreferrer" className="wrap-break-word">
                {name}
              </a>
            </li>
          ))}
        </ol>
      </section>
    </Page>
  );
}
