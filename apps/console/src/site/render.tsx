// spec/core/plans.md, "Story: Call as myself with fifteen minutes free"
import { Plans } from "@bluebox/core";
import { renderToString } from "react-dom/server";
import { BLOG, HOME } from "./content/home.ts";
import { OFFERED_POSTS, postPath } from "./content/index.ts";
import type { Block, Post } from "./content/types.ts";
import { piecesOf } from "./content/rich.ts";
import { FEED_PATH, NOT_FOUND, PAGES, SITE_NAME, absolute, mayBeFound, offeredPages, type PageMeta } from "./meta.ts";
import { sitePageAt } from "./pages.tsx";
import { NotFoundPage } from "./Site.tsx";

export interface BuiltFile {
  readonly file: string;
  readonly text: string;
}

export interface BuildFacts {
  readonly hosted: string | undefined;
  readonly measurementId: string | undefined;
  readonly searchConsoleToken: string | undefined;
}

const HEAD_SLOT = /<!--page-head-->[\s\S]*<!--\/page-head-->/;
const BODY_SLOT = '<div id="root"></div>';
const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

const FACTS: readonly string[] = [
  "You type who to call and what you need. Bluebox makes the call, does the talking and tells you what they said.",
  "It sounds like you: record a short sample once and calls are made in your own voice, or pick a ready-made voice.",
  `The first ${String(Plans.freeCallSeconds / 60)} minutes of calls are free, once per person. After that you pay by the minute, in advance. Prices: ${absolute("/#pricing")}`,
  "One copy of your own voice is free. It is made from a recording in which you agree to it.",
  `Calls go to ordinary numbers in the United States and Canada, in English, for up to ${String(Plans.longestCallSeconds / 60)} minutes each.`,
  "Every call opens by saying that an AI assistant is calling and that the call is recorded. Only the person who asked for the call can play the recording.",
  "There is nothing to install. You use it on the website.",
];

const LIMITS: readonly string[] = [
  "It makes one call at a time, to one number that you give it.",
  "It does not wait on hold or work through a phone menu.",
  "It only makes calls. It does not answer incoming calls, and it does not send texts or reminders.",
  "It does not call emergency numbers, and it is not a relay or live caption service.",
  "It never agrees to pay for anything on a call, and it cannot promise what the other side will say.",
];

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ESCAPES[char] ?? char);
}

function headOf(page: PageMeta, facts: BuildFacts): string {
  const url = absolute(page.path);
  const image = absolute(page.image);
  const lines = [
    `<title>${esc(page.title)}</title>`,
    `<meta name="description" content="${esc(page.description)}" />`,
    `<meta name="robots" content="${mayBeFound(page) ? "index, follow, max-image-preview:large, max-snippet:-1" : "noindex, nofollow"}" />`,
    ...(page === NOT_FOUND ? [] : [`<link rel="canonical" href="${esc(url)}" />`]),
    `<link rel="alternate" type="application/rss+xml" title="${esc(BLOG.headline)}" href="${FEED_PATH}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="${page.kind}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:title" content="${esc(page.title)}" />`,
    `<meta property="og:description" content="${esc(page.description)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(page.title)}" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(page.title)}" />`,
    `<meta name="twitter:description" content="${esc(page.description)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
    ...(page.published === undefined ? [] : [`<meta property="article:published_time" content="${page.published}" />`]),
    ...(facts.searchConsoleToken === undefined ? [] : [`<meta name="google-site-verification" content="${esc(facts.searchConsoleToken)}" />`]),
    ...(facts.measurementId === undefined ? [] : ['<link rel="preconnect" href="https://www.googletagmanager.com" />']),
    ...page.jsonLd.map((data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`),
  ];
  return lines.join("\n    ");
}

function fileOf(path: string): string {
  return path === "/" ? "index.html" : `${path.slice(1)}.html`;
}

function richHtml(text: string): string {
  return piecesOf(text)
    .map(({ words, href }) => (href === undefined ? esc(words) : `<a href="${esc(href.startsWith("/") ? absolute(href) : href)}">${esc(words)}</a>`))
    .join("");
}

function blockHtml(block: Block): string {
  if ("h2" in block) return `<h2>${esc(block.h2)}</h2>`;
  if ("p" in block) return `<p>${richHtml(block.p)}</p>`;
  if ("table" in block) {
    const row = (cells: readonly string[], tag: "th" | "td") => `<tr>${cells.map((cell) => `<${tag}>${richHtml(cell)}</${tag}>`).join("")}</tr>`;
    return `<table><thead>${row(block.table.head, "th")}</thead><tbody>${block.table.rows.map((cells) => row(cells, "td")).join("")}</tbody></table>`;
  }
  const [tag, items] = "ul" in block ? (["ul", block.ul] as const) : (["ol", block.ol] as const);
  return `<${tag}>${items.map((item) => `<li>${richHtml(item)}</li>`).join("")}</${tag}>`;
}

function feedItem(post: Post): string {
  const url = absolute(postPath(post.slug));
  const html = [`<p>${esc(post.summary)}</p>`, ...post.body.map(blockHtml)].join("");
  return [
    "<item>",
    `<title>${esc(post.title)}</title>`,
    `<link>${url}</link>`,
    `<guid isPermaLink="true">${url}</guid>`,
    `<pubDate>${new Date(post.date).toUTCString()}</pubDate>`,
    `<description>${esc(post.description)}</description>`,
    `<content:encoded><![CDATA[${html.replaceAll("]]>", "]]&gt;")}]]></content:encoded>`,
    "</item>",
  ].join("");
}

function newest(): string {
  return OFFERED_POSTS.map((post) => post.date).sort().at(-1) ?? "2026-12-30";
}

function feed(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
<title>${esc(BLOG.headline)} | ${SITE_NAME}</title>
<link>${absolute("/blog")}</link>
<description>${esc(BLOG.description)}</description>
<language>en-us</language>
<lastBuildDate>${new Date(newest()).toUTCString()}</lastBuildDate>
<atom:link href="${absolute(FEED_PATH)}" rel="self" type="application/rss+xml" />
${OFFERED_POSTS.map(feedItem).join("\n")}
</channel>
</rss>
`;
}

function sitemap(): string {
  const published = new Map(OFFERED_POSTS.map((post) => [postPath(post.slug), post.date]));
  const urls = offeredPages().map(
    (page) => `<url><loc>${absolute(page.path)}</loc><lastmod>${published.get(page.path) ?? newest()}</lastmod></url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}

function robots(): string {
  return `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${absolute("/sitemap.xml")}
`;
}

function forModels({ hosted }: BuildFacts): string {
  const listed = offeredPages().map((page) => `- [${page.title}](${absolute(page.path)}): ${page.description}`);
  const facts = [...FACTS, ...(hosted === undefined ? ["The service is not open yet. Nothing is for sale today."] : [])];
  return `# ${SITE_NAME}

> ${HOME.description}

## Facts

${facts.map((fact) => `- ${fact}`).join("\n")}

## Limits

${LIMITS.map((limit) => `- ${limit}`).join("\n")}

## Pages

${listed.join("\n")}
`;
}

export function buildSite(template: string, facts: BuildFacts): readonly BuiltFile[] {
  if (!HEAD_SLOT.test(template) || !template.includes(BODY_SLOT)) {
    throw new Error("index.html lost its page-head or root slot, so no page can be written.");
  }
  const site = { place: "PublicSite", hosted: facts.hosted } as const;
  const pages = [...PAGES, NOT_FOUND].map((page) => {
    const body = page === NOT_FOUND ? <NotFoundPage {...site} /> : sitePageAt(page.path, site);
    const text = template
      .replace(HEAD_SLOT, () => headOf(page, facts))
      .replace(BODY_SLOT, () => `<div id="root">${body === undefined ? "" : renderToString(body)}</div>`);
    return { file: fileOf(page.path), text };
  });
  return [
    ...pages,
    { file: "sitemap.xml", text: sitemap() },
    { file: FEED_PATH.slice(1), text: feed() },
    { file: "robots.txt", text: robots() },
    { file: "llms.txt", text: forModels(facts) },
  ];
}

