import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { HOME } from "./src/site/content/home.ts";
import { MARKETS, POSTS } from "./src/site/content/index.ts";

const OUT = path.join(import.meta.dirname, "public");
const INK = "oklch(0 0 0)";
const PAPER = "oklch(1 0 0)";
const COBALT = "oklch(0.44 0.21 258)";
const MARK = fs.readFileSync(path.join(OUT, "favicon.svg"), "utf8");

function card(words: string, label: string): string {
  const size = words.length > 60 ? 64 : words.length > 36 ? 78 : 96;
  const safe = words.replace(/[&<>]/g, (char) => `&#${String(char.charCodeAt(0))};`);
  return `<!doctype html><meta charset="utf-8"><style>
    * { margin: 0; box-sizing: border-box; }
    body { width: 1200px; height: 630px; background: ${PAPER}; color: ${INK}; padding: 72px 80px; display: flex; flex-direction: column;
      justify-content: space-between; font-family: ui-sans-serif, system-ui, -apple-system, "Helvetica Neue", sans-serif; }
    h1 { font-size: ${String(size)}px; line-height: 1.05; letter-spacing: -0.03em; font-weight: 800; text-wrap: balance; max-width: 1000px; }
    footer { display: flex; align-items: center; justify-content: space-between; font-size: 34px; font-weight: 700; }
    .brand { display: flex; align-items: center; gap: 18px; }
    .brand svg { width: 56px; height: 56px; }
    .pill { background: ${COBALT}; color: ${PAPER}; padding: 14px 30px; border-radius: 999px; font-size: 30px; }
  </style><h1>${safe}</h1><footer><span class="brand">${MARK}Bluebox</span><span class="pill">${label}</span></footer>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const cards = [
  { file: "og.png", words: HOME.headline, label: HOME.promise },
  ...MARKETS.map((market) => ({ file: `og/${market.slug}.png`, words: market.headline, label: HOME.promise })),
  ...POSTS.map((post) => ({ file: `og/${post.slug}.png`, words: post.title, label: "Read the guide" })),
];
fs.mkdirSync(path.join(OUT, "og"), { recursive: true });
for (const { file, words, label } of cards) {
  await page.setContent(card(words, label));
  await page.screenshot({ path: path.join(OUT, file) });
}
await page.setViewportSize({ width: 512, height: 512 });
await page.setContent(`<style>*{margin:0}svg{display:block;width:512px;height:512px}</style>${MARK}`);
await page.screenshot({ path: path.join(OUT, "logo.png"), omitBackground: true });
await browser.close();
