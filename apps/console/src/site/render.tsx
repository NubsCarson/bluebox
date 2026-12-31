import { renderToString } from "react-dom/server";
import { BLOG } from "./content/home.ts";
import { POSTS, postPath } from "./content/index.ts";
import type { Block, Post } from "./content/types.ts";
import { piecesOf } from "./content/rich.ts";
import { FEED_PATH, PAGES, SITE_NAME, absolute, type PageMeta } from "./meta.ts";
import { sitePageAt } from "./pages.tsx";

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

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ESCAPES[char] ?? char);
}

function headOf(page: PageMeta, facts: BuildFacts): string {
  const url = absolute(page.path);
  const image = absolute(page.image);
  const lines = [
    `<title>${esc(page.title)}</title>`,
    `<meta name="description" content="${esc(page.description)}" />`,
    `<meta name="robots" content="${page.index ? "index, follow, max-image-preview:large, max-snippet:-1" : "noindex, nofollow"}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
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
    .map(({ words, href }) => (href === undefined ? esc(words) : `<a href="${esc(href)}">${esc(words)}</a>`))
    .join("");
}

function blockHtml(block: Block): string {
  if ("h2" in block) return `<h2>${esc(block.h2)}</h2>`;
  if ("p" in block) return `<p>${richHtml(block.p)}</p>`;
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
  return POSTS.map((post) => post.date).sort().at(-1) ?? "2026-12-30";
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
${POSTS.map(feedItem).join("\n")}
</channel>
</rss>
`;
}

function sitemap(): string {
  const published = new Map(POSTS.map((post) => [postPath(post.slug), post.date]));
  const urls = PAGES.filter((page) => page.index).map(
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

function forModels(): string {
  const listed = PAGES.filter((page) => page.index).map((page) => `- [${page.title}](${absolute(page.path)}): ${page.description}`);
  return `# ${SITE_NAME}

> ${PAGES[0]?.description ?? ""}

${listed.join("\n")}
`;
}

export function buildSite(template: string, facts: BuildFacts): readonly BuiltFile[] {
  if (!HEAD_SLOT.test(template) || !template.includes(BODY_SLOT)) {
    throw new Error("index.html lost its page-head or root slot, so no page can be written.");
  }
  const pages = PAGES.map((page) => {
    const body = sitePageAt(page.path, { place: "PublicSite", hosted: facts.hosted });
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
    { file: "llms.txt", text: forModels() },
  ];
}

