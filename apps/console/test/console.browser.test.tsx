// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import "../src/main.css";
import { App } from "../src/App.tsx";
import {
  createConsoleRuntime,
  dispatchConsoleAction,
  readSnapshot,
  type ConsoleActionRequest,
} from "../src/runtime.vibe";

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

  function mountRoot(onCleanup?: () => void) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let active = true;
    const unmount = () => {
      if (!active) return;
      active = false;
      root.unmount();
      container.remove();
      onCleanup?.();
    };
    cleanups.push(unmount);
    return { container, root };
  }

  test("landing renders 9 launchers, WebP, popover menu focus, and modal About", async () => {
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

    const { container, root } = mountRoot();
    root.render(<App initialPath="/" nodeOrigin="http://127.0.0.1:4290" />);

    await vi.waitFor(() => {
      expect(container.querySelectorAll('a[aria-label*="with bluebox skill"]')).toHaveLength(9);
    });

    const launchers = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[aria-label*="with bluebox skill"]'));
    for (const link of launchers) {
      const href = link.getAttribute("href") ?? "";
      expect(href.length).toBeGreaterThan(0);
      expect(href.toLowerCase().startsWith("javascript:")).toBe(false);
    }

    expect(container.querySelector('picture > source[type="image/webp"]')).not.toBeNull();
    expect(container.querySelectorAll('button.close[aria-label^="Close "]')).toHaveLength(0);

    const fileTrigger = container.querySelector<HTMLButtonElement>("#sys-menu-trigger-file");
    const filePop = container.querySelector<HTMLDivElement>("#sys-menu-file");
    expect(fileTrigger).not.toBeNull();
    expect(filePop).not.toBeNull();

    fileTrigger?.focus();
    fileTrigger?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await vi.waitFor(() => {
      expect(filePop?.matches(":popover-open")).toBe(true);
      expect(document.activeElement?.textContent).toContain("Control Panel");
    });

    filePop?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await vi.waitFor(() => {
      expect(filePop?.matches(":popover-open")).toBe(false);
    });

    container.querySelector<HTMLButtonElement>("#sys-menu-trigger-special")?.click();
    await vi.waitFor(() => {
      expect(findButton(container, "About Bluebox")).toBeDefined();
    });
    findButton(container, "About Bluebox").click();

    const aboutDialog = container.querySelector<HTMLDialogElement>('dialog[data-sys="about-dialog"]');
    await vi.waitFor(() => {
      expect(aboutDialog?.matches(":modal")).toBe(true);
    });
    findButton(container, "OK").click();
    await vi.waitFor(() => {
      expect(aboutDialog?.open).toBe(false);
    });
    expect(pageErrors).toEqual([]);
  });

  test("live console renders single Prepare Rehearsal and modal Setup guide", async () => {
    const serverRuntime = createConsoleRuntime();
    const toLiveSnapshot = () => ({
      ...serverRuntime.runSync(readSnapshot()),
      mode: "live" as const,
      dataDir: "/var/lib/bluebox",
      baseUrl: "http://127.0.0.1:4290",
    });

    const setupReport = {
      platform: "darwin",
      helperAppPath: "/Users/test/.bluebox/BlueboxHelper.app",
      helperAppExists: true,
      accessibilityTrusted: false,
      blackHoleReady: true,
      carrierSipReady: false,
      carrierStreamsReady: false,
      items: [
        {
          id: "voice-local",
          layer: "voice",
          label: "Local Voice Engine ($0)",
          status: "ready",
          detail: "Warm local daemon",
        },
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
          new Response(JSON.stringify(toLiveSnapshot()), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/api/console/action")) {
        serverRuntime.runSync(dispatchConsoleAction(JSON.parse(body) as ConsoleActionRequest));
        return Promise.resolve(
          new Response(JSON.stringify(toLiveSnapshot()), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/api/console/setup")) {
        return Promise.resolve(
          new Response(JSON.stringify(setupReport), {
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

    const uiRuntime = createConsoleRuntime();
    const { container, root } = mountRoot(() => {
      void uiRuntime.dispose();
      void serverRuntime.dispose();
    });

    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#key=key-from-terminal`);
    root.render(<App runtime={uiRuntime} initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);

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
    });
  });
});
