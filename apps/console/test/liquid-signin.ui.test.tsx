// @vitest-environment happy-dom
// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { CLOUD_ITEMS, CLOUD_METERS, Plans, type OfferView } from "@bluebox/core";
import fs from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { surroundings } from "../src/place.ts";

interface AddressBar {
  readonly happyDOM: { readonly setURL: (address: string) => void };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeOffer(signupsOpen = true): OfferView {
  return {
    signupsOpen,
    mailGoesTo: "Everybody",
    stopped: false,
    dayLimit: 100_000_000,
    freeCalls: true,
    supportEmail: "hello@blueboxphone.com",
    items: CLOUD_ITEMS.map((item) => ({
      item,
      priceCents: Plans.priceCents(item),
      creditMicros: Plans.creditMicros(item),
      links: Plans.linksIncluded(item),
      monthly: Plans.isMonthly(item),
      offered: true,
    })),
    prices: CLOUD_METERS.map((meter) => ({
      meter,
      unitPriceMicros: Plans.unitPriceMicros(meter),
      open: true,
    })),
  };
}

function setField(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.trim() === label);
  if (button === undefined) {
    throw new Error(`Button not found: ${label}`);
  }
  return button;
}

async function waitForView(check: () => void): Promise<void> {
  await vi.waitFor(async () => {
    await act(() => Promise.resolve());
    check();
  });
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("Liquid Glass App Shell, Sign-In, Waitlist, Plans, and 404", () => {
  test("ships polished OG/Twitter metadata, cobalt theme-color, and crisp PNG/SVG icons", () => {
    const consoleRoot = path.resolve(import.meta.dirname, "..");
    const html = fs.readFileSync(path.join(consoleRoot, "index.html"), "utf8");
    expect(html).toContain('property="og:image" content="https://blueboxphone.com/og-card.png"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain('rel="canonical" href="https://blueboxphone.com/"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');

    const manifest = JSON.parse(fs.readFileSync(path.join(consoleRoot, "public/manifest.webmanifest"), "utf8")) as {
      readonly start_url: string;
      readonly icons: readonly { readonly src: string; readonly sizes: string }[];
    };
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons.map((icon) => icon.src)).toEqual(expect.arrayContaining(["/favicon.svg", "/icon-192.png", "/icon-512.png"]));

    for (const file of ["public/favicon.svg", "public/apple-touch-icon.png", "public/icon-192.png", "public/icon-512.png", "public/handset/body.webp", "public/handset/hand.webp"]) {
      expect(fs.existsSync(path.join(consoleRoot, file))).toBe(true);
    }
  });

  test("renders Liquid Glass /sign-in with exact accessible heading, code slots, terms gate, and 0 console errors", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    (window as unknown as AddressBar).happyDOM.setURL("https://app.blueboxphone.com/sign-in");
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && url === "/api/cloud/offer") return Promise.resolve(jsonResponse(makeOffer(true)));
      if (method === "GET" && url === "/api/cloud/account") return Promise.resolve(jsonResponse({ error: "SIGN_IN", message: "Sign in first." }, 401));
      if (method === "POST" && url === "/api/cloud/codes") return Promise.resolve(jsonResponse({ codeId: "code_lq_1", mailGoesTo: "Everybody" }));
      if (method === "POST" && url === "/api/cloud/sessions") {
        const body = typeof init?.body === "string" ? (JSON.parse(init.body) as { readonly agreed?: number }) : {};
        if (body.agreed === undefined) {
          return Promise.resolve(jsonResponse({ error: "MUST_AGREE", message: "Agree first." }, 400));
        }
        return Promise.resolve(jsonResponse({ email: "alex@example.com", agreed: { at: 1_800_000_000, version: body.agreed }, owner: false, mayAddKeys: true, passkeys: [] }));
      }
      return Promise.resolve(jsonResponse({ error: "NOT_FOUND", message: "Not found." }, 404));
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      surroundings.reload();
      root.render(<App initialPath="/sign-in" />);
      await Promise.resolve();
    });

    await waitForView(() => {
      expect(container.querySelector('[data-bbx="shell"]')).not.toBeNull();
      expect(container.querySelector("[data-liquid-auth]")).not.toBeNull();
      expect(container.querySelector("h1")?.textContent?.trim()).toBe("Sign in");
      expect(container.textContent).toContain("Never make a phone call again.");
      expect(container.textContent).toContain("We send you a code to type in.");
      expect(container.textContent).not.toContain("Both are drafts.");
      expect(container.querySelectorAll('[data-lq="handset"] img')).toHaveLength(2);
    });

    const emailInput = container.querySelector<HTMLInputElement>("#email");
    expect(emailInput).not.toBeNull();
    act(() => {
      if (emailInput !== null) setField(emailInput, "alex@example.com");
    });
    act(() => {
      const form = container.querySelector<HTMLFormElement>('form[aria-label="Get a code"]');
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await waitForView(() => {
      expect(container.querySelector("#code")).not.toBeNull();
      expect(container.querySelectorAll('[data-lq="slot"]')).toHaveLength(8);
    });

    const codeInput = container.querySelector<HTMLInputElement>("#code");
    act(() => {
      if (codeInput !== null) setField(codeInput, "ABCD-2345");
    });
    await waitForView(() => {
      expect(container.querySelectorAll('[data-lq="slot"][data-filled="true"]')).toHaveLength(8);
    });

    act(() => {
      const form = container.querySelector<HTMLFormElement>('form[aria-label="Enter the code"]');
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await waitForView(() => {
      expect(container.textContent).toContain("One last thing");
      expect(container.querySelector('[data-lq="terms-card"]')).not.toBeNull();
    });

    act(() => {
      findButton(container, "Not now").click();
    });
    await waitForView(() => {
      expect(container.querySelector("#code")).not.toBeNull();
    });

    const realErrors = consoleError.mock.calls.filter(([first]) => typeof first !== "string" || !first.includes("not wrapped in act"));
    expect(realErrors).toEqual([]);
    act(() => root.unmount());
    container.remove();
  });

  test("elevates /plans, /line, and unknown 404 routes into the unified Liquid Glass shell with 0 console errors", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    (window as unknown as AddressBar).happyDOM.setURL("https://app.blueboxphone.com/plans");
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && url === "/api/cloud/offer") return Promise.resolve(jsonResponse(makeOffer(false)));
      if (method === "GET" && url === "/api/cloud/account") return Promise.resolve(jsonResponse({ error: "SIGN_IN", message: "Sign in first." }, 401));
      if (method === "GET" && url === "/api/cloud/voices") return Promise.resolve(jsonResponse({ error: "SIGN_IN", message: "Sign in first." }, 401));
      if (method === "GET" && url === "/api/cloud/wallet") return Promise.resolve(jsonResponse({ error: "SIGN_IN", message: "Sign in first." }, 401));
      if (method === "POST" && url === "/api/cloud/line") return Promise.resolve(jsonResponse({ ok: true }));
      return Promise.resolve(jsonResponse({ error: "NOT_FOUND", message: "Not found." }, 404));
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      surroundings.reload();
      root.render(<App initialPath="/plans" />);
      await Promise.resolve();
    });

    await waitForView(() => {
      expect(container.querySelector('[data-bbx="shell"]')).not.toBeNull();
      expect(container.querySelector('[data-bbx="plan-card"]')).not.toBeNull();
      expect(container.querySelector('[data-bbx="faq-list"]')).not.toBeNull();
      expect(container.querySelector("h1")?.textContent?.trim()).toBe("One price");
    });

    await act(async () => {
      root.render(<App initialPath="/line" />);
      await Promise.resolve();
    });

    await waitForView(() => {
      expect(container.querySelector("[data-liquid-auth]")).not.toBeNull();
      expect(container.querySelector("h1")?.textContent?.trim()).toBe("Get in line");
      expect(container.textContent).toContain("No hold music while you wait.");
      expect(container.textContent).toContain("We keep your email address for this and nothing else.");
    });

    await act(async () => {
      root.render(<App initialPath="/wrong-line-no-such-page" />);
      await Promise.resolve();
    });

    await waitForView(() => {
      expect(container.querySelector("[data-liquid-auth]")).not.toBeNull();
      expect(container.textContent).toContain("404");
      expect(container.querySelector("h1")?.textContent?.trim()).toBe("Wrong number.");
      expect(container.textContent).toContain("Nobody picked up at this address.");
      expect(container.querySelector('main a[href="/"]')?.textContent?.trim()).toBe("Back to Bluebox");
      expect(container.querySelector('main a[href="/sign-in"]')?.textContent?.trim()).toBe("Sign in");
    });

    const realErrors = consoleError.mock.calls.filter(([first]) => typeof first !== "string" || !first.includes("not wrapped in act"));
    expect(realErrors).toEqual([]);
    act(() => root.unmount());
    container.remove();
  });
});
