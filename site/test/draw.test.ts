import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as builder from "../build.mjs";
import { openPages } from "../prerender.mjs";
import { PAGES } from "../src/pages.ts";
import { AGENT_LINE, AGENT_SAYS, IS_OPEN } from "../src/today.ts";

interface Site {
  readonly draw: (address: string) => Promise<string>;
  readonly close: () => Promise<void>;
}

let site: Site;
const pages = new Map<string, string>();
const asIfOpen = new Map<string, string>();
const asIfClosed = new Map<string, string>();
const textOf = (html: string) =>
  html
    .replace(/<style.*?<\/style>/gs, "")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");

beforeAll(async () => {
  site = await openPages();
  for (const path of [...PAGES.map((page) => page.path), "/blog/whose-number", "/for/your-own-voice", "/nobody"]) pages.set(path, await site.draw(path));
  for (const [drawn, open] of [[asIfOpen, true], [asIfClosed, false]] as const) {
    const other: Site = await openPages({ open });
    for (const { path } of PAGES) drawn.set(path, await other.draw(path));
    await other.close();
  }
});
afterAll(() => site.close());

describe("The pages as files, before anything runs", () => {
  test("Each page has one headline inside its main part, and no script of its own", () => {
    for (const [path, html] of pages) {
      expect([path, /<main\b[^>]*>(?=.*?<h1\b).*?<\/main>/s.test(html), html.match(/<h1\b/g)?.length, html.includes("<script")]).toEqual([path, true, 1, false]);
    }
  });

  test("The front page says without a click what it is, what it costs and whether it is open, and /get says what it needs", () => {
    const words = textOf(pages.get("/") ?? "");
    for (const fact of ["Call in your own voice, from your own number", "Clone your voice", "Get Bluebox", ...(IS_OPEN ? [] : ["Not open yet"])]) expect(words).toContain(fact);
    expect(textOf(pages.get("/get") ?? "")).toContain("an iPhone and a Mac with an Apple chip");
  });

  test("No page says any more that there is no free call, or that everything costs", () => {
    for (const [path, html] of pages) expect([path, /no free (?:one|calls?)|nothing (?:else |at Bluebox )?is free|ours sends a bill/i.exec(textOf(html))?.[0]]).toEqual([path, undefined]);
  });

  test("There is one way to get started: the same button on every page, and onboarding behind /get", () => {
    for (const [path, html] of pages) {
      expect([path, html.includes('href="/get"')]).toEqual([path, true]);
      if (IS_OPEN) {
        if (path === "/get") {
          expect(html).toContain("https://app.blueboxphone.com/sign-in");
          expect(html).toContain("Claude Code");
          expect(html).not.toContain("Cursor");
        }
        expect([path, textOf(html).includes("Get Bluebox")]).toEqual([path, true]);
      } else {
        expect([path, (html.match(/type="email"/g) ?? []).length]).toEqual([path, path === "/get" ? 1 : 0]);
        expect([path, textOf(html).includes("Get Bluebox")]).toEqual([path, false]);
      }
    }
  });

  test("A call begins with the person it is for, and who asks is told that it is an AI", () => {
    expect(textOf(pages.get("/truth") ?? "")).toContain("If they ask, it says it's an AI.");
    for (const [path, html] of pages) expect([path, /says (?:so )?first|first sentence says|I'm an AI, calling/i.exec(textOf(html))?.[0]]).toEqual([path, undefined]);
  });

  test("Holding, phone menus and voicemail are told as far as real calls have shown them, on our own test line", () => {
    const words = textOf(pages.get("/truth") ?? "");
    for (const fact of ["worked in real calls to our own test line", "tried that with our own test line"]) expect(words).toContain(fact);
    for (const [path, html] of pages) expect([path, /not proven|no real call|can't (?:hold|wait on hold)/i.exec(textOf(html))?.[0]]).toEqual([path, undefined]);
  });

  test("No page promises to wait on hold", () => {
    for (const [path, html] of pages) expect([path, /I'll hold|die on hold|waits on hold for you/i.test(textOf(html))]).toEqual([path, false]);
  });
});

describe("The line for an AI agent, and the day Bluebox opens", () => {
  const withTheLine = ["/get", "/how"];
  const shows = (html: string | undefined) => [html?.includes(AGENT_LINE), html?.includes(AGENT_SAYS)];

  test("Before that day no page shows the line", () => {
    for (const [path, html] of asIfClosed) expect([path, ...shows(html)]).toEqual([path, false, false]);
  });

  test("From then on it stands next to the doors on /get and /how, and nowhere else", () => {
    for (const [path, html] of asIfOpen) expect([path, ...shows(html)]).toEqual([path, withTheLine.includes(path), withTheLine.includes(path)]);
    for (const path of withTheLine) expect(asIfOpen.get(path)).toContain('href="/get"');
    expect(asIfOpen.get("/get")).toContain("https://app.blueboxphone.com/sign-in");
  });

  test("It is word for word the line of the program", () => {
    const proofs = builder.readJson("proofs.json") as readonly { readonly file: string; readonly has: string }[];
    expect(proofs.filter(({ file }) => file === "docs/AGENTS.md").map(({ has }) => has)).toEqual([AGENT_LINE]);
  });

  test("One switch decides, and no page says both", () => {
    const notOpen = /not open|nothing is open|nothing is for sale/i;
    for (const [path, html] of asIfOpen) expect([path, notOpen.exec(html)?.[0]]).toEqual([path, undefined]);
    for (const path of ["/", "/get", "/prices", "/truth"]) expect([path, notOpen.test(asIfClosed.get(path) ?? "")]).toEqual([path, true]);
    const written = builder.plan({ today: "2027-01-04" }) as unknown as readonly { readonly description: string }[];
    expect(written.some(({ description }) => notOpen.test(description))).toBe(!IS_OPEN);
  });
});
