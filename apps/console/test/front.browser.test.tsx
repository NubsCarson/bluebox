// spec/console/calls.md, "Story: See at once what Bluebox does for me"; spec/console/calls.md, "Story: Learn what a call from my own phone is and costs"
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {} from "@vitest/browser-playwright";
import { cdp, page } from "vitest/browser";
import "../src/main.css";
import { AGENT_LINE } from "../src/commands.ts";
import { FrontPage } from "../src/FrontPage.tsx";
import { hardToRead, SIZES } from "./looks.ts";
import { StandIn } from "./stand-in.ts";

let cloud: StandIn;
let root: Root;
let container: HTMLElement;

function open(): void {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  root.render(<FrontPage />);
}

beforeEach(() => {
  cloud = new StandIn(window.location.origin);
  cloud.desk = { ...cloud.desk, listeningOpen: true, freeOpen: true };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.origin), init);
    return (await cloud.answer(request)) ?? new Response("<!doctype html>", { status: 200 });
  });
});

afterEach(async () => {
  root.unmount();
  container.remove();
  vi.restoreAllMocks();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

const main = () => page.getByRole("main");
const begin = () => main().getByRole("link", { name: "Get Bluebox" });

describe.each([...SIZES, { width: 320, height: 568, scheme: "light" }])("The first page at $width pixels in $scheme colors", ({ width, height, scheme }) => {
  test("shows a call from the typed sentence to the answer, one way on, the rules, the price and the limits", async () => {
    await page.viewport(width, height);
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "reduce" }] });
    open();
    await expect.element(begin()).toBeInViewport();
    expect(begin().elements().map((link) => link.getAttribute("href"))).toEqual(["/calls?to=start"]);
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("Somebody has to call the gym. Not you.");
    for (const said of [
      "Bluebox makes your phone calls, from your own number.",
      "An example.",
      "It says for whom it calls before anything else. If they ask, it says it's an AI.",
      "It calls when you want it, and only then: you press Go, or you ask your AI agent for a call.",
      "Or just tell your AI agent",
      AGENT_LINE,
      "Your first call is free. Then $9.99 a month.",
      "about 140 minutes of calls, at about 7 cents a minute",
      "It needs an iPhone and a Mac with an Apple chip and macOS 14.4 or newer. No Windows and no Android for now. It starts in the US.",
    ]) {
      await expect.element(main().getByText(said, { exact: false }).first()).toBeVisible();
    }
    const headings = main().getByRole("heading", { level: 2 }).elements().map((heading) => heading.textContent);
    expect(headings.findIndex((heading) => heading.includes("sound like you"))).toBeGreaterThan(headings.findIndex((heading) => heading.includes("How it works")));
    const place = main().element();
    expect(place.scrollWidth).toBeLessThanOrEqual(place.clientWidth);
    await vi.waitFor(() => expect(hardToRead()).toEqual([]));
  });
});

test.each<[string, () => void]>([
  ["takes no new people", () => (cloud.signupsOpen = false)],
  ["is stopped", () => (cloud.desk = { ...cloud.desk, stopped: true })],
  ["can't speak", () => (cloud.desk = { ...cloud.desk, speakingOpen: false })],
  ["can't hear", () => (cloud.desk = { ...cloud.desk, listeningOpen: false })],
])("while the service %s, a new person is told so and gets no button, and a member still does", async (_, closes) => {
  closes();
  open();
  await expect.element(main().getByText("We are not open for new people right now.")).toBeVisible();
  expect(begin().elements()).toHaveLength(0);
  await expect.element(main().getByText("You find it here from the day on which Bluebox opens.", { exact: false })).toBeVisible();
  expect(main().element().textContent).not.toContain("curl -fsSL");
  root.unmount();
  container.remove();
  cloud.enter("ann@example.com");
  open();
  await expect.element(begin()).toBeVisible();
});
