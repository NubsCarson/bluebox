// spec/console/index.md, "Story: Start calling as myself from any page / A page held back from the launch stays readable and is never offered"
import { isListed, isOffered } from "../../gen/console.ts";
import { BLOG, HOME } from "./content/home.ts";
import { MARKETS, OFFERED_POSTS, POSTS, isHeldBack, marketAt, marketPath, postAt, postPath } from "./content/index.ts";
import type { Faq, Market, Post } from "./content/types.ts";

export const SITE_ORIGIN = "https://blueboxphone.com";
export const SITE_NAME = "Bluebox";
export const FEED_PATH = "/rss.xml";

type Json = Readonly<Record<string, unknown>>;

export interface PageMeta {
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly index: boolean;
  readonly heldBack: boolean;
  readonly kind: "website" | "article";
  readonly image: string;
  readonly published?: string;
  readonly jsonLd: readonly Json[];
}

export function absolute(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

const ORGANIZATION: Json = {
  "@type": "Organization",
  "@id": absolute("/#organization"),
  name: SITE_NAME,
  url: absolute("/"),
  logo: absolute("/logo.png"),
};

function faqPage(faq: readonly Faq[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

function breadcrumbs(trail: readonly { readonly name: string; readonly path: string }[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map(({ name, path }, at) => ({ "@type": "ListItem", position: at + 1, name, item: absolute(path) })),
  };
}

function homeMeta(): PageMeta {
  return {
    path: "/",
    title: HOME.title,
    description: HOME.description,
    index: true,
    heldBack: false,
    kind: "website",
    image: "/og.png",
    jsonLd: [
      { "@context": "https://schema.org", ...ORGANIZATION },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": absolute("/#website"),
        name: SITE_NAME,
        url: absolute("/"),
        publisher: { "@id": absolute("/#organization") },
      },
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        applicationCategory: "CommunicationApplication",
        operatingSystem: "Web",
        description: HOME.description,
        url: absolute("/"),
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "First 15 minutes of calling free" },
      },
    ],
  };
}

function marketMeta(market: Market): PageMeta {
  const path = marketPath(market.slug);
  return {
    path,
    title: market.title,
    description: market.description,
    index: true,
    heldBack: isHeldBack(market),
    kind: "website",
    image: `/og/${market.slug}.png`,
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: market.title,
        description: market.description,
        url: absolute(path),
        isPartOf: { "@id": absolute("/#website") },
      },
      breadcrumbs([
        { name: SITE_NAME, path: "/" },
        { name: market.name, path },
      ]),
      faqPage(market.faq),
    ],
  };
}

function postMeta(post: Post): PageMeta {
  const path = postPath(post.slug);
  return {
    path,
    title: post.title.length > 58 ? post.title : `${post.title} | ${SITE_NAME}`,
    description: post.description,
    index: true,
    heldBack: isHeldBack(post),
    kind: "article",
    image: `/og/${post.slug}.png`,
    published: post.date,
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: post.title,
        description: post.description,
        datePublished: post.date,
        dateModified: post.date,
        image: absolute(`/og/${post.slug}.png`),
        mainEntityOfPage: absolute(path),
        author: ORGANIZATION,
        publisher: ORGANIZATION,
        citation: post.sources.map(({ url }) => url),
      },
      breadcrumbs([
        { name: SITE_NAME, path: "/" },
        { name: "Blog", path: "/blog" },
        { name: post.title, path },
      ]),
      faqPage(post.faq),
    ],
  };
}

function blogMeta(): PageMeta {
  return {
    path: "/blog",
    title: BLOG.title,
    description: BLOG.description,
    index: true,
    heldBack: false,
    kind: "website",
    image: "/og.png",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "Blog",
        name: BLOG.headline,
        url: absolute("/blog"),
        publisher: { "@id": absolute("/#organization") },
        blogPost: OFFERED_POSTS.map((post) => ({ "@type": "BlogPosting", headline: post.title, url: absolute(postPath(post.slug)), datePublished: post.date })),
      },
    ],
  };
}

function plain(path: string, title: string, description: string, index: boolean): PageMeta {
  return { path, title: `${title} | ${SITE_NAME}`, description, index, heldBack: false, kind: "website", image: "/og.png", jsonLd: [] };
}

const APP_PAGES: readonly PageMeta[] = [
  plain("/terms", "Terms", "The terms for using Bluebox: what you may use it for, what you pay, and what happens when something goes wrong.", true),
  plain("/privacy", "Privacy", "What Bluebox keeps about you, what it does not, and who else handles data.", true),
  plain("/run", "Run it yourself", "Run Bluebox on your own computer.", false),
  plain("/sign-in", "Sign in", "Sign in to Bluebox or open an account.", false),
  plain("/account", "Account", "Your Bluebox account.", false),
  plain("/calls", "Calls", "Your Bluebox calls.", false),
  plain("/billing", "Billing", "Your Bluebox billing.", false),
  plain("/approve", "Allow an agent", "Allow an agent to use your Bluebox.", false),
  plain("/desk", "Owner", "Owner's page.", false),
  plain("/console", "Control Panel", "The Bluebox Control Panel.", false),
];

export const NOT_FOUND: PageMeta = plain("/404", "Page not found", "This page does not exist.", false);

export const PAGES: readonly PageMeta[] = [homeMeta(), ...MARKETS.map(marketMeta), blogMeta(), ...POSTS.map(postMeta), ...APP_PAGES];

export function mayBeFound(page: PageMeta): boolean {
  return isOffered(isListed(page !== NOT_FOUND, page.index), page.heldBack);
}

export function offeredPages(): readonly PageMeta[] {
  return PAGES.filter(mayBeFound);
}

export function metaAt(pathname: string): PageMeta | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const market = marketAt(path);
  if (market !== undefined) return marketMeta(market);
  const post = postAt(path);
  if (post !== undefined) return postMeta(post);
  return PAGES.find((page) => page.path === path) ?? APP_PAGES.find((page) => path.startsWith(`${page.path}/`));
}

