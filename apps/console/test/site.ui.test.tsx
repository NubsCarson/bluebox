// @vitest-environment happy-dom
// spec/console/index.md, "Story: Start calling as myself from any page"
import { act } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { countVisits } from "../src/site/analytics.ts";
import { HOME } from "../src/site/content/home.ts";
import { MARKETS, OFFERED_MARKETS, OFFERED_POSTS, POSTS, isHeldBack, marketPath, postPath } from "../src/site/content/index.ts";
import { wordsOf } from "../src/site/content/types.ts";
import { PAGES, metaAt } from "../src/site/meta.ts";
import { buildSite } from "../src/site/render.tsx";
import { startLink } from "../src/site/start.ts";

const HOSTED = "https://cloud.blueboxphone.com";
const STORY = 'spec/console/index.md, "Story: Start calling as myself from any page"';
const TEMPLATE = '<html><head><!--page-head--><title>Bluebox</title><!--/page-head--></head><body><div id="root"></div></body></html>';

interface AddressBar {
  readonly happyDOM: { readonly setURL: (address: string) => void };
}

interface Seen {
  readonly heading: string;
  readonly starts: readonly { readonly name: string; readonly href: string; readonly story: string | undefined }[];
  readonly links: readonly string[];
  readonly text: string;
}

async function look(address: string): Promise<Seen> {
  vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } })),
  );
  (window as unknown as AddressBar).happyDOM.setURL(address);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<App />));
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
  const seen: Seen = {
    heading: Array.from(container.querySelectorAll("h1"), (each) => each.textContent ?? "").join("|"),
    starts: Array.from(container.querySelectorAll<HTMLAnchorElement>('a[data-quint="startsAt"]'), (anchor) => ({
      name: anchor.textContent ?? "",
      href: anchor.href,
      story: anchor.dataset.story,
    })),
    links: Array.from(container.querySelectorAll("a"), (anchor) => anchor.href),
    text: container.textContent ?? "",
  };
  act(() => root.unmount());
  container.remove();
  return seen;
}

describe("The pages that anyone may read", () => {
  beforeAll(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((script) => script.remove());
  });

  test("every page has one start button, and it leads to the hosted sign-in only from the public site that was told the address", async () => {
    const paths = ["/", "/blog", ...MARKETS.map((market) => marketPath(market.slug)), ...POSTS.map((post) => postPath(post.slug))];

    for (const path of paths) {
      const untold = await look(`https://blueboxphone.com${path}`);
      expect(untold.heading, path).not.toContain("|");
      expect(untold.heading, path).not.toBe("");
      expect(untold.starts.length, path).toBeGreaterThan(0);
      for (const start of untold.starts) {
        expect(start, path).toEqual({ name: "See prices", href: "https://blueboxphone.com/#pricing", story: STORY });
      }
      expect(untold.links.filter((href) => /github|vibestack|vibelang/i.test(href)), path).toEqual([]);
      expect(untold.text, path).not.toMatch(/open source|GitHub/i);
    }

    vi.stubEnv("VITE_BLUEBOX_HOSTED_URL", `${HOSTED}/`);
    for (const path of paths) {
      const told = await look(`https://blueboxphone.com${path}`);
      expect(new Set(told.starts.map((start) => start.href)), path).toEqual(new Set([`${HOSTED}/sign-in?next=/calls`]));
      expect(told.starts.every((start) => ["Sign In", "Try For Free"].includes(start.name)), path).toBe(true);
      expect(told.starts[0]?.name, path).toBe("Sign In");
      expect(told.text, path).not.toContain("Every call says it is your AI assistant");
      expect(told.links.filter((href) => href.startsWith(HOSTED) && href !== `${HOSTED}/sign-in?next=/calls`), path).toEqual([]);

      const own = await look(`http://127.0.0.1:4290${path}`);
      expect(new Set(own.starts.map((start) => start.href)), path).toEqual(new Set(["http://127.0.0.1:4290/console"]));
      expect(own.starts.every((start) => ["Dashboard", "Try For Free"].includes(start.name)), path).toBe(true);
      expect(own.starts[0]?.name, path).toBe("Dashboard");
      expect(own.links.filter((href) => href.startsWith(HOSTED)), path).toEqual([]);
    }

    expect(startLink("HostedService", HOSTED)).toEqual({ start: "SignInHere", href: "/sign-in?next=/calls", label: "Sign In", invite: "Try For Free" });
    expect(startLink("HostedService", undefined).href).toBe("/sign-in?next=/calls");
  });

  test('the front page prices fifteen minutes of calls free once, then a price by the minute, and one free copy of a voice (spec/core/plans.md, "Story: Call as myself with fifteen minutes free")', async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } })),
    );
    (window as unknown as AddressBar).happyDOM.setURL("https://blueboxphone.com/");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<App />));
    const calls = await vi.waitFor(() => {
      const found = container.querySelector<HTMLElement>(`[data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"']`);
      if (found === null) throw new Error("the calls section is not shown yet");
      return found;
    });
    expect(calls.id).toBe("pricing");
    expect(Array.from(calls.querySelectorAll(":scope > ul > li"), (row) => row.textContent)).toEqual([
      "FreeYour first 15 minutes of calls",
      "$0.09A minute, after that",
      "FreeA copy of your own voice",
    ]);
    const every = calls.querySelector(`details[data-story='spec/core/plans.md, "Story: See what hosting costs"']`);
    expect(every?.querySelector("summary")?.textContent).toBe("Every price");
    expect(Array.from(every?.querySelectorAll("li") ?? [], (row) => row.textContent)).toEqual(
      expect.arrayContaining(["Calling$0.09 a minute", "Speaking$0.03 for 1,000 letters", "Top-up $10$10"]),
    );
    expect(every?.textContent).toContain("You never get a bill for more.");
    expect(every?.textContent).toContain("Hosting is not open yet. These are the planned prices. Nothing is for sale today.");
    expect(Array.from(container.querySelectorAll("header a"), (link) => link.textContent)).toEqual(["Bluebox", "See prices"]);
    expect(container.querySelectorAll('a[href="/prices"]')).toHaveLength(0);
    act(() => root.unmount());
    container.remove();
  });

  test("every market has its guide, every guide names its sources, and the words fit a search result", () => {
    expect(MARKETS.length).toBeGreaterThanOrEqual(14);
    expect(new Set(MARKETS.map((market) => market.slug)).size).toBe(MARKETS.length);
    expect(new Set(POSTS.map((post) => post.slug)).size).toBe(POSTS.length);
    for (const market of MARKETS) {
      expect(POSTS.some((post) => post.slug === market.post && post.market === market.slug), market.slug).toBe(true);
      expect(market.asks, market.slug).toHaveLength(3);
      expect(market.points, market.slug).toHaveLength(3);
      expect(market.faq.length, market.slug).toBeGreaterThanOrEqual(3);
    }
    for (const post of POSTS) {
      const words = post.body.flatMap(wordsOf).join(" ").split(/\s+/).length;
      expect(words, post.slug).toBeGreaterThanOrEqual(800);
      expect(post.sources.length, post.slug).toBeGreaterThanOrEqual(4);
      for (const { url } of post.sources) expect(new URL(url).protocol, url).toMatch(/^https?:$/);
      const text = post.body.flatMap(wordsOf).join("\n");
      for (const { url } of post.sources) expect(text.split(`](${url})`).length - 1, `${post.slug} links ${url} once in its text`).toBe(1);
      expect(post.date, post.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(JSON.stringify(post), post.slug).not.toMatch(/\*\*|<\/?[a-z]+>|—/);
    }
    const listed = PAGES.filter((page) => page.index);
    expect(new Set(listed.map((page) => page.title)).size).toBe(listed.length);
    expect(new Set(listed.map((page) => page.description)).size).toBe(listed.length);
    for (const page of listed) {
      expect(page.title.length, page.path).toBeLessThanOrEqual(70);
      expect(page.description.length, page.path).toBeGreaterThanOrEqual(50);
      expect(page.description.length, page.path).toBeLessThanOrEqual(160);
    }
  });

  test("the built pages carry their own head, and the sitemap, feed and robots file list exactly what may be found", () => {
    const files = new Map(
      buildSite(TEMPLATE, { hosted: HOSTED, measurementId: "G-TEST1234", searchConsoleToken: "abcdefghijklmnopqrstuvwxyz" }).map(
        ({ file, text }) => [file, text],
      ),
    );
    const home = files.get("index.html") ?? "";
    expect(home).toContain("<title>Bluebox | AI that makes phone calls for you, in your voice</title>");
    expect(home).toContain('<link rel="canonical" href="https://blueboxphone.com/" />');
    expect(home).toContain('<meta name="google-site-verification" content="abcdefghijklmnopqrstuvwxyz" />');
    expect(home).not.toContain('"@type":"FAQPage"');
    for (const [file, text] of files) expect(text, file).not.toMatch(/googletagmanager/);
    expect(home).not.toContain("Questions</h2>");
    expect(home).toContain("Never make a phone call again.");
    expect(home).toContain(`href="${HOSTED}/sign-in?next=/calls"`);
    expect(home).not.toMatch(/github/i);

    const sitemap = files.get("sitemap.xml") ?? "";
    for (const page of PAGES) {
      const html = files.get(page.path === "/" ? "index.html" : `${page.path.slice(1)}.html`) ?? "";
      expect(html, page.path).toContain(`<link rel="canonical" href="https://blueboxphone.com${page.path}" />`);
      expect(html.match(/<title>/g), page.path).toHaveLength(1);
      expect(html, page.path).toContain('property="og:image" content="https://blueboxphone.com/og');
      expect(html.includes('content="noindex, nofollow"'), page.path).toBe(!page.index || page.heldBack);
      expect(sitemap.includes(`<loc>https://blueboxphone.com${page.path}</loc>`), page.path).toBe(page.index && !page.heldBack);
    }
    for (const account of ["/account", "/billing", "/calls", "/sign-in", "/desk", "/console", "/run"]) {
      expect(metaAt(account)?.index, account).toBe(false);
    }

    const feed = files.get("rss.xml") ?? "";
    expect(feed.match(/<item>/g)).toHaveLength(OFFERED_POSTS.length);
    for (const post of OFFERED_POSTS) expect(feed, post.slug).toContain(`<link>https://blueboxphone.com/blog/${post.slug}</link>`);
    expect(feed).toContain('<a href="https://blueboxphone.com/blog/is-ai-calling-illegal">');
    expect(feed).toContain("<table><thead><tr><th>Service</th>");
    for (const post of POSTS) {
      const html = files.get(`blog/${post.slug}.html`) ?? "";
      expect(html, post.slug).toContain('"@type":"BlogPosting"');
      expect(html, post.slug).toContain(`<meta property="article:published_time" content="${post.date}" />`);
    }
    expect(home).toContain('"logo":"https://blueboxphone.com/logo.png"');
    expect(files.get("robots.txt")).toContain("Sitemap: https://blueboxphone.com/sitemap.xml");
    expect(() => buildSite("<html></html>", { hosted: undefined, measurementId: undefined, searchConsoleToken: undefined })).toThrow(
      /slot/,
    );
  });

  test('an address without a page says so with the same start button, and is never listed (spec/console/index.md, "Story: Start calling as myself from any page / An address without a page says so and is never listed")', async () => {
    vi.stubEnv("VITE_BLUEBOX_HOSTED_URL", HOSTED);
    for (const path of ["/nope", "/for/nobody", "/blog/nothing"]) {
      const lost = await look(`https://blueboxphone.com${path}`);
      expect(lost.heading, path).toBe("There is no page here.");
      expect(new Set(lost.starts.map((start) => start.href)), path).toEqual(new Set([`${HOSTED}/sign-in?next=/calls`]));
      expect(lost.starts.every((start) => start.story === STORY), path).toBe(true);
      expect(lost.links, path).toContain("https://blueboxphone.com/");
      expect(metaAt(path), path).toBeUndefined();
    }
    expect((await look("https://blueboxphone.com/")).heading).toBe("Never make a phone call again.");

    const files = new Map(buildSite(TEMPLATE, { hosted: HOSTED, measurementId: undefined, searchConsoleToken: undefined }).map(({ file, text }) => [file, text]));
    const lost = files.get("404.html") ?? "";
    expect(lost).toContain("<title>Page not found | Bluebox</title>");
    expect(lost).toContain("There is no page here.");
    expect(lost).toContain('content="noindex, nofollow"');
    expect(lost).not.toContain('rel="canonical"');
    for (const list of ["sitemap.xml", "llms.txt"]) {
      expect(files.get(list), list).not.toMatch(/\/(?:404|approve|account|calls|sign-in)\b/);
    }
    expect(files.get("approve.html")).toContain('content="noindex, nofollow"');
  });

  test('a page held back from the launch can be read at its address, and nothing on offer leads to it (spec/console/index.md, "Story: Start calling as myself from any page / A page held back from the launch stays readable and is never offered")', async () => {
    const held = [...MARKETS.filter(isHeldBack).map((market) => marketPath(market.slug)), ...POSTS.filter(isHeldBack).map((post) => postPath(post.slug))];
    expect(held.sort()).toEqual([
      "/blog/ai-phone-calls-for-real-estate-agents",
      "/blog/ai-phone-calls-for-recruiters",
      "/blog/ai-phone-calls-for-small-business",
      "/for/customer-service",
      "/for/real-estate",
      "/for/recruiters",
      "/for/sales",
      "/for/small-business",
    ]);
    const files = new Map(buildSite(TEMPLATE, { hosted: HOSTED, measurementId: undefined, searchConsoleToken: undefined }).map(({ file, text }) => [file, text]));
    for (const path of held) {
      const page = await look(`https://blueboxphone.com${path}`);
      expect(page.heading, path).not.toBe("There is no page here.");
      expect(page.starts.length, path).toBeGreaterThan(0);
      expect(files.get(`${path.slice(1)}.html`), path).toContain('content="noindex, nofollow"');
    }
    const offered = ["/", "/blog", ...OFFERED_MARKETS.map((market) => marketPath(market.slug)), ...OFFERED_POSTS.map((post) => postPath(post.slug))];
    for (const path of offered) {
      const { links } = await look(`https://blueboxphone.com${path}`);
      expect(links.filter((href) => held.includes(new URL(href).pathname)), path).toEqual([]);
      const lost = links.filter((href) => href.startsWith("https://blueboxphone.com/") && !["/rss.xml", "/licenses.txt"].includes(new URL(href).pathname) && metaAt(new URL(href).pathname) === undefined);
      expect(lost, path).toEqual([]);
      expect(files.get(path === "/" ? "index.html" : `${path.slice(1)}.html`), path).toContain('content="index, follow');
    }
    for (const list of ["sitemap.xml", "rss.xml", "llms.txt", "blog.html"]) {
      for (const path of held) expect(files.get(list), `${list} names ${path}`).not.toMatch(new RegExp(`${path}(?![a-z-])`));
    }
  });

  test("one page owns each search phrase, and the pages that name other services say who wrote them and when", async () => {
    const owners = [HOME, ...OFFERED_MARKETS, ...OFFERED_POSTS].flatMap(({ keyword }) => (keyword === undefined ? [] : [keyword]));
    expect(new Set(owners).size).toBe(owners.length);
    for (const market of MARKETS) expect(market.keywords.filter((phrase) => owners.includes(phrase)), market.slug).toEqual([]);

    for (const slug of ["ai-that-makes-phone-calls-for-you", "google-duplex-alternative"]) {
      const { text, links } = await look(`https://blueboxphone.com/blog/${slug}`);
      expect(text, slug).toContain("We make Bluebox");
      expect(text, slug).toContain("December 31, 2026");
      expect(text, slug).toContain("Hold and phone menus");
      expect(text, slug).toContain("does not wait on hold");
      expect(links, slug).toContain("https://blueboxphone.com/#pricing");
    }
    const everything = JSON.stringify([HOME, MARKETS, POSTS]);
    expect(everything).not.toMatch(/text you a reminder/i);
    expect(everything).not.toMatch(/internet (?:company|provider) and ask|electric company what|hospital billing office and ask/i);
  });

  test("the browser takes over a built page without drawing it again", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response("", { status: 404 })));
    const complaints = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const files = new Map(buildSite(TEMPLATE, { hosted: undefined, measurementId: undefined, searchConsoleToken: undefined }).map(({ file, text }) => [file, text]));
    for (const [file, path] of [["index.html", "/"], ["for/customer-service.html", "/for/customer-service"], ["blog/how-ai-voice-cloning-works.html", "/blog/how-ai-voice-cloning-works"], ["blog/google-duplex-alternative.html", "/blog/google-duplex-alternative"], ["404.html", "/nope"]] as const) {
      (window as unknown as AddressBar).happyDOM.setURL(`https://blueboxphone.com${path}`);
      const container = document.createElement("div");
      container.innerHTML = /<div id="root">([\s\S]*)<\/div><\/body>/.exec(files.get(file) ?? "")?.[1] ?? "";
      document.body.append(container);
      const heading = container.querySelector("h1");
      expect(heading, path).not.toBeNull();
      const redrawn = vi.fn();
      const root = await act(() => Promise.resolve(hydrateRoot(container, <App />, { onRecoverableError: redrawn })));
      expect(redrawn, path).not.toHaveBeenCalled();
      expect(container.querySelector("h1"), path).toBe(heading);
      act(() => root.unmount());
      container.remove();
    }
    expect(complaints).not.toHaveBeenCalled();
  });

  test('the pages and the file for language models promise only calls that are made (spec/core/plans.md, "Story: Call as myself with fifteen minutes free")', () => {
    const models = (hosted: string | undefined) =>
      buildSite(TEMPLATE, { hosted, measurementId: undefined, searchConsoleToken: undefined }).find(({ file }) => file === "llms.txt")?.text ?? "";
    const open = models(HOSTED);
    expect(open).toContain("The first 15 minutes of calls are free, once per person.");
    expect(open).toContain("for up to 30 minutes each");
    expect(open).toContain("Every call opens by saying that an AI assistant is calling and that the call is recorded.");
    expect(open).toContain("It does not wait on hold or work through a phone menu.");
    expect(open).toContain("It does not answer incoming calls, and it does not send texts or reminders.");
    expect(open).not.toMatch(/not open yet|open source|github|no account/i);
    expect(models(undefined)).toContain("The service is not open yet. Nothing is for sale today.");

    for (const market of MARKETS) {
      const promises = [market.title, market.description, market.headline, market.sub, ...market.keywords, market.keyword, ...market.points.flatMap(({ title, body }) => [title, body])].join(" ");
      expect(promises, market.slug).not.toMatch(/\bon hold\b|hold (?:music|time)|\bmenus?\b|\bwaits\b/i);
    }
  });

  test('a visit is counted only on a public page of a public address, with an id, and never against a wish (spec/console/index.md, "Story: Start calling as myself from any page / Visits are counted only on the public pages, and never against a person\'s wish")', () => {
    const tags = () => document.head.querySelectorAll('script[src^="https://www.googletagmanager.com/gtag/js"]').length;

    expect(countVisits("PublicSite", true)).toBe(false);
    vi.stubEnv("VITE_GA_MEASUREMENT_ID", "not an id");
    expect(countVisits("PublicSite", true)).toBe(false);

    vi.stubEnv("VITE_GA_MEASUREMENT_ID", "G-TEST1234");
    expect(countVisits("OwnComputer", true)).toBe(false);
    expect(countVisits("HostedService", false)).toBe(false);
    vi.spyOn(navigator, "doNotTrack", "get").mockReturnValue("1");
    expect(countVisits("PublicSite", true)).toBe(false);
    expect(tags()).toBe(0);

    vi.spyOn(navigator, "doNotTrack", "get").mockReturnValue(null);
    expect(countVisits("PublicSite", true)).toBe(true);
    expect(countVisits("PublicSite", true)).toBe(true);
    expect(tags()).toBe(1);
    const sent = (window as unknown as { readonly dataLayer: readonly (readonly unknown[])[] }).dataLayer;
    expect(sent.map((entry) => Object.prototype.toString.call(entry))).toEqual(sent.map(() => "[object Arguments]"));
    expect(sent.find((entry) => entry[0] === "config")?.[1]).toBe("G-TEST1234");
    expect(sent.find((entry) => entry[0] === "consent")?.[2]).toMatchObject({ ad_storage: "denied", ad_user_data: "denied" });
  });
});
