// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import "../src/main.css";
import { App } from "../src/App.tsx";
import { LIVE_SNAPSHOT } from "./live-snapshot.ts";

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll("button"));
  const found = buttons.find((button) => button.textContent?.includes(label));
  if (!found) {
    throw new Error(`Button not found: ${label}`);
  }
  return found;
}

describe("Console browser", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.restoreAllMocks();
  });

  function mountRoot() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let active = true;
    const unmount = () => {
      if (!active) return;
      active = false;
      root.unmount();
      container.remove();
    };
    cleanups.push(unmount);
    return { container, root };
  }

  test('the front page offers a start, and every page wears the same plain header with no menu bar (spec/console/index.md, "Story: Start calling as myself from any page")', async () => {
    const pageErrors: unknown[] = [];
    const onError = (event: ErrorEvent) => pageErrors.push(event.error ?? event.message);
    window.addEventListener("error", onError);
    cleanups.push(() => window.removeEventListener("error", onError));

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ mode: "disconnected" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const front = mountRoot();
    front.root.render(<App initialPath="/" />);
    await vi.waitFor(() => {
      expect(front.container.querySelector("h1")?.textContent).toBe("Never make a phone call again.");
    });
    const starts = Array.from(front.container.querySelectorAll<HTMLAnchorElement>('a[data-quint="startsAt"]'));
    expect(starts.length).toBeGreaterThan(1);
    for (const start of starts) {
      expect(start.dataset.story).toBe('spec/console/index.md, "Story: Start calling as myself from any page"');
      expect(start.getAttribute("href")).toBe("/console");
      expect(start.getBoundingClientRect().width).toBeGreaterThan(0);
    }
    const { container, root } = mountRoot();
    root.render(<App initialPath="/terms" />);
    await vi.waitFor(() => {
      expect(container.querySelector('a[aria-label="bluebox Home"]')).not.toBeNull();
    });
    const header = container.querySelector("header");
    expect(Array.from(header?.querySelectorAll("a") ?? [], (link) => link.getAttribute("href"))).toEqual(["/"]);
    expect(Array.from(container.querySelectorAll("footer a"), (link) => link.getAttribute("href"))).toEqual(
      expect.arrayContaining(["/blog", "/#pricing"]),
    );
    expect(container.querySelector('[role="menubar"]')).toBeNull();
    expect(container.querySelector("dialog")).toBeNull();
    for (const text of [front.container.textContent, container.textContent]) {
      expect(text).not.toMatch(/github|open source/i);
    }
    expect(getComputedStyle(header ?? document.body).fontFamily).not.toMatch(/Chicago|Geneva/);
    expect(pageErrors).toEqual([]);
  });

  test("live console renders single Prepare Rehearsal and modal Setup guide", async () => {
    const setupReport = {
      platform: "darwin",
      command: "/Applications/Bluebox.app/Contents/Resources/bluebox",
      helperAppPath: "/Users/test/.bluebox/BlueboxHelper.app",
      helperAppExists: true,
      accessibilityTrusted: false,
      blackHoleReady: false,
      carrierSipReady: false,
      carrierStreamsReady: false,
      canCall: false,
      missing: [
        { id: "mac-ax", why: "BlueboxHelper may not press Call and End yet." },
        { id: "mac-blackhole", why: "BlackHole 2ch is not installed, and Bluebox speaks into the call through it." },
      ],
      items: [
        {
          id: "voice-local",
          layer: "voice",
          label: "Local Voice Engine ($0)",
          status: "ready",
          detail: "Warm local daemon",
        },
        { id: "mac-blackhole", layer: "phone-mac", label: "BlackHole 2ch", status: "action_needed", detail: "A free sound driver" },
        { id: "mac-iphone", layer: "phone-mac", label: "Calls from Your iPhone", status: "check", detail: "Bluebox cannot see this from here." },
        {
          id: "mac-ax",
          layer: "phone-mac",
          label: "BlueboxHelper Accessibility",
          status: "optional",
          detail: "Optional hands-free Click-to-Call",
          settingsPane: "accessibility",
        },
      ],
    };

    const openCalls: { readonly header: string | null; readonly body: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      if (url.endsWith("/api/console/snapshot")) {
        return Promise.resolve(
          new Response(JSON.stringify(LIVE_SNAPSHOT), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/api/console/setup")) {
        return Promise.resolve(
          new Response(JSON.stringify(openCalls.length === 0 ? setupReport : { ...setupReport, accessibilityTrusted: true, canCall: true, missing: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/api/console/setup/open")) {
        openCalls.push({ header: headers.get("X-Bluebox-Console"), body });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              opened: { detail: "Opened Accessibility settings." },
              report: { ...setupReport, accessibilityTrusted: true },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    });

    const { container, root } = mountRoot();

    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#key=key-from-terminal`);
    root.render(<App initialPath="/console" />);

    await vi.waitFor(
      () => {
        expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toContain("Live Daemon");
      },
      { timeout: 5_000 },
    );
    expect(window.location.href).not.toContain("key-from-terminal");

    findButton(container, "Call Stage & Relay").click();
    await vi.waitFor(() => {
      const prepareRehearsalButtons = Array.from(container.querySelectorAll("button")).filter(
        (button) => button.textContent?.trim() === "Prepare Rehearsal",
      );
      expect(prepareRehearsalButtons).toHaveLength(1);
    });

    findButton(container, "Carrier (SIP / Streams)").click();
    await vi.waitFor(() => {
      expect(findButton(container, "Prepare Carrier")).toBeDefined();
      expect(findButton(container, "Quick Rehearsal")).toBeDefined();
    });

    findButton(container, "Setup").click();
    await vi.waitFor(() => {
      expect(container.textContent).toContain("BlueboxHelper Accessibility");
    });
    // spec/core/session.md, "A call starts only from a Mac that can speak into it and end it"
    const readiness = () =>
      container.querySelector(
        '[aria-label="Ready to call"][data-quint="macCanCall"][data-story=\'spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"\']',
      );
    expect(readiness()?.textContent).toContain("This Mac cannot call yet");
    expect(readiness()?.querySelectorAll("li")).toHaveLength(2);
    expect(container.textContent).toContain("Check yourself");
    const getBlackHole = Array.from(container.querySelectorAll("a")).find((link) => link.textContent === "Get BlackHole");
    expect(getBlackHole?.href).toBe("https://existential.audio/blackhole/");
    expect(getBlackHole?.target).toBe("_blank");
    expect(container.querySelector("details pre")?.textContent).toContain("/Applications/Bluebox.app/Contents/Resources/bluebox call live");
    expect(container.textContent).not.toContain("pnpm bluebox");

    findButton(container, "Enable…").click();
    const setupDialog = container.querySelector<HTMLDialogElement>('dialog[data-sys="setup-dialog"]');
    await vi.waitFor(() => {
      expect(setupDialog?.matches(":modal")).toBe(true);
    });
    expect(container.querySelectorAll("h1")).toHaveLength(1);

    findButton(container, "1. Open Accessibility").click();
    await vi.waitFor(() => {
      expect(openCalls).toHaveLength(1);
      expect(openCalls[0]?.header).toBe("key-from-terminal");
      expect(openCalls[0]?.body).toContain('"accessibility"');
    });

    findButton(container, "Done").click();
    await vi.waitFor(() => {
      expect(setupDialog?.open).toBe(false);
      expect(container.textContent).toContain("Opened Accessibility settings.");
    });

    findButton(container, "Refresh").click();
    await vi.waitFor(() => {
      expect(readiness()?.textContent).toContain("This Mac can call");
    });
    expect(readiness()?.querySelector("li")).toBeNull();
  });
});
