// @vitest-environment happy-dom
// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import {
  addAllowlistDestination,
  createConsoleRuntime,
  dispatchConsoleAction,
  readSnapshot,
  switchSafetyPosture,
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

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Reflect.set(proto, "value", value, input);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('Bluebox Console UI (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', () => {
  const cleanups: (() => void)[] = [];

  beforeAll(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    await import("../src/ConsolePage.tsx");
  });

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
      act(() => {
        root.unmount();
      });
      container.remove();
      onCleanup?.();
    };
    cleanups.push(unmount);
    return { container, root, unmount };
  }

  function stubDisconnectedEndpoint() {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ mode: "disconnected" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  }

  test("renders / landing with Woz hardware hub, 8 agent launchers, 2600 Hz showcase, interactive posture bento, copy buttons, and quickstart", async () => {
    stubDisconnectedEndpoint();
    const { container, root } = mountRoot();

    await act(async () => {
      root.render(<App initialPath="/" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });

    const homeLink = container.querySelector('a[aria-label="bluebox Home"]');
    expect(homeLink?.getAttribute("href")).toBe("/");
    expect(container.textContent).toContain("Own your");
    expect(container.textContent).toContain("voice.");
    expect(container.textContent).toContain("186/186 Proved");

    const launchers = Array.from(container.querySelectorAll('a[aria-label*="with bluebox skill"]'));
    expect(launchers).toHaveLength(9);
    const hrefs = launchers.map((el) => el.getAttribute("href") ?? "");
    expect(hrefs.some((href) => href.startsWith("antigravity://"))).toBe(true);
    expect(hrefs.some((href) => href.startsWith("codex://"))).toBe(true);
    expect(hrefs.some((href) => href.startsWith("claude://"))).toBe(true);
    expect(hrefs.some((href) => href.startsWith("grokbot://"))).toBe(true);
    expect(hrefs.some((href) => href.startsWith("https://chatgpt.com/"))).toBe(true);
    expect(hrefs.some((href) => href.startsWith("cursor://"))).toBe(true);
    expect(hrefs.some((href) => href.startsWith("openclaw://"))).toBe(true);
    expect(hrefs.some((href) => href.startsWith("hermes://"))).toBe(true);

    const hwImg = container.querySelector('img[src="/bluebox-hardware.png"]');
    expect(hwImg).not.toBeNull();
    expect(container.textContent).toContain("Paradee-8M · 51ms");
    expect(container.textContent).toContain("Phonon-2 · 39ms");
    expect(container.textContent).toContain("Browser demo · install locally to run live");

    act(() => {
      findButton(container, "2600 Hz").click();
    });
    expect(container.textContent).toContain("2600 Hz");

    await act(async () => {
      findButton(container, "Hear Paradee-8M").click();
      await flushMicrotasks();
    });
    expect(container.textContent).toContain("Paradee-8M sample");

    const localSafeBtn = findButton(container, "LocalSafe");
    const liveAutoBtn = findButton(container, "LiveAutonomous");
    act(() => {
      localSafeBtn.click();
    });
    expect(localSafeBtn.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Outbound phone dialing stays hard-blocked.");
    act(() => {
      liveAutoBtn.click();
    });
    expect(liveAutoBtn.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("hardware kill switch is clear.");

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const copyPromptButton = container.querySelector('button[aria-label="Copy SKILL.md prompt"]') as HTMLButtonElement;
    await act(async () => {
      copyPromptButton.click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith("Read http://127.0.0.1:4290/SKILL.md and follow it.");

    const copyQuickstartButton = container.querySelector(
      'button[aria-label="Copy quickstart commands"]',
    ) as HTMLButtonElement;
    await act(async () => {
      copyQuickstartButton.click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(
      "pnpm bluebox init\npnpm bluebox serve --spawn-voice\nCARTESIA_BASE_URL=http://127.0.0.1:4290",
    );

    const quickstartRegion = container.querySelector('pre[role="region"]');
    expect(quickstartRegion?.getAttribute("tabindex")).toBe("0");
  });

  test("lights up live Open Console pill on / and auditions Paradee-8M when daemon is live", async () => {
    const requests: { readonly url: string; readonly method: string; readonly body: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? init.body : "";
      requests.push({ url, method, body });
      if (url.endsWith("/api/console/snapshot")) {
        return Promise.resolve(
          new Response(JSON.stringify({ mode: "live" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]), {
          status: 200,
          headers: { "content-type": "audio/wav" },
        }),
      );
    });

    const { container, root } = mountRoot();
    await act(async () => {
      root.render(<App initialPath="/" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });

    const liveConsoleLink = container.querySelector('a[aria-label="Open Console"]');
    expect(liveConsoleLink?.getAttribute("href")).toBe("/console");
    expect(liveConsoleLink?.querySelector('[data-bbx="pulse"]')).not.toBeNull();

    await act(async () => {
      findButton(container, "Hear Paradee-8M").click();
      await flushMicrotasks();
    });

    const ttsReq = requests.find((r) => r.url.endsWith("/tts/bytes"));
    expect(ttsReq?.method).toBe("POST");
    expect(ttsReq?.body).toContain('"paradee-8m"');
    expect(ttsReq?.body).toContain('"af_heart"');
  });

  test("renders /console offline connection card without fake static data when daemon is disconnected", async () => {
    stubDisconnectedEndpoint();
    const runtime = createConsoleRuntime();
    const { container, root } = mountRoot(() => {
      void runtime.dispose();
    });

    await act(async () => {
      root.render(<App runtime={runtime} initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toContain("Offline");
    });
    expect(container.textContent).toContain("No Local Bluebox Daemon Connected");
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Sandbox Mode");
  });

  test("connects /console to Live Daemon, exercises all 4 airgap tabs, CSRF actions, and POST /tts/bytes audition", async () => {
    const serverRuntime = createConsoleRuntime();
    serverRuntime.runSync(addAllowlistDestination("+14155550199"));

    const toLiveSnapshot = () => ({
      ...serverRuntime.runSync(readSnapshot()),
      mode: "live" as const,
      dataDir: "/var/lib/bluebox",
      baseUrl: "http://127.0.0.1:4290",
    });

    const requests: { readonly url: string; readonly method: string; readonly header: string | null; readonly body: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      requests.push({ url, method, header: headers.get("X-Bluebox-Console"), body });
      if (url.endsWith("/api/console/snapshot")) {
        return Promise.resolve(
          new Response(JSON.stringify(toLiveSnapshot()), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/api/console/action")) {
        const parsed = JSON.parse(body) as ConsoleActionRequest;
        serverRuntime.runSync(dispatchConsoleAction(parsed));
        return Promise.resolve(
          new Response(JSON.stringify(toLiveSnapshot()), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]), {
          status: 200,
          headers: { "content-type": "audio/wav" },
        }),
      );
    });

    const uiRuntime = createConsoleRuntime();
    const { container, root } = mountRoot(() => {
      void uiRuntime.dispose();
      void serverRuntime.dispose();
    });

    await act(async () => {
      root.render(<App runtime={uiRuntime} initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toContain("Live Daemon");
    });
    expect(container.textContent).toContain("/var/lib/bluebox");

    await act(async () => {
      findButton(container, "Supervised").click();
      await flushMicrotasks();
    });
    const actionReq = requests.find((r) => r.url.endsWith("/api/console/action"));
    expect(actionReq?.method).toBe("POST");
    expect(actionReq?.header).toBe("1");
    expect(actionReq?.body).toContain('"action":"setPosture"');
    expect(container.querySelector('output[aria-label="Active safety posture"]')?.textContent).toBe("Supervised");

    const allowlistInput = container.querySelector('input[aria-label="Allowlist phone number"]') as HTMLInputElement;
    act(() => {
      setInputValue(allowlistInput, "(415) 555-0123");
    });
    await act(async () => {
      findButton(container, "Add").click();
      await flushMicrotasks();
    });
    expect(container.textContent).toContain("+1 (415) 555-0123");

    await act(async () => {
      findButton(container, "Engage Kill Switch").click();
      await flushMicrotasks();
    });
    expect(container.textContent).toContain("Kill Switch Engaged");
    await act(async () => {
      findButton(container, "Clear Kill Switch").click();
      await flushMicrotasks();
    });
    expect(container.textContent).toContain("Kill Switch Clear");

    act(() => {
      findButton(container, "Call Stage & Relay").click();
    });
    await act(async () => {
      findButton(container, "Prepare Rehearsal").click();
      await flushMicrotasks();
    });
    await act(async () => {
      findButton(container, "Start Rehearsal").click();
      await flushMicrotasks();
    });
    const replyBox = container.querySelector('textarea[aria-label="Agent relay reply"]') as HTMLTextAreaElement;
    act(() => {
      setInputValue(replyBox, "Hello from Bluebox rehearsal relay.");
    });
    await act(async () => {
      findButton(container, "Send Agent Reply").click();
      await flushMicrotasks();
    });
    expect(container.textContent).toContain("Hello from Bluebox rehearsal relay.");

    act(() => {
      findButton(container, "Local Voice Lab").click();
    });
    expect(container.textContent).toContain("Paradee-8M");
    expect(container.textContent).toContain("Kokoro-82M");
    expect(container.textContent).toContain("Phonon-2 MLX");
    expect(container.textContent).toContain("FluidAudio");
    await act(async () => {
      findButton(container, "Audition Voice").click();
      await flushMicrotasks();
    });
    const ttsReq = requests.find((r) => r.url.endsWith("/tts/bytes"));
    expect(ttsReq?.method).toBe("POST");
    expect(ttsReq?.header).toBe("1");
    expect(ttsReq?.body).toContain('"af_heart"');

    act(() => {
      findButton(container, "Agent Pairing").click();
    });
    const clientInput = container.querySelector('input[aria-label="Agent client name"]') as HTMLInputElement;
    act(() => {
      setInputValue(clientInput, "claude-code-mcp");
    });
    await act(async () => {
      findButton(container, "Request Code").click();
      await flushMicrotasks();
    });
    await act(async () => {
      findButton(container, "Approve").click();
      await flushMicrotasks();
    });
    await act(async () => {
      findButton(container, "Issue Token").click();
      await flushMicrotasks();
    });
    expect(container.textContent).toContain("sha256:");
    expect(container.textContent).not.toContain("bbx_");
    expect(container.textContent).toContain("@elizaos/plugin-bluebox");
  });

  test("serializes concurrent /console live actions in FIFO order and surfaces 403 error alerts", async () => {
    const serverRuntime = createConsoleRuntime();
    const liveInitial = {
      ...serverRuntime.runSync(readSnapshot()),
      mode: "live" as const,
      dataDir: "/var/lib/bluebox/very-long-workspace-directory-path-for-mobile-truncation",
      baseUrl: "http://127.0.0.1:4290",
    };
    const liveSupervised = {
      ...serverRuntime.runSync(switchSafetyPosture("Supervised")),
      mode: "live" as const,
      dataDir: liveInitial.dataDir,
      baseUrl: liveInitial.baseUrl,
    };
    const liveAutonomous = {
      ...serverRuntime.runSync(switchSafetyPosture("LiveAutonomous")),
      mode: "live" as const,
      dataDir: liveInitial.dataDir,
      baseUrl: liveInitial.baseUrl,
    };

    const actionOrder: string[] = [];
    let releaseFirstAction: ((res: Response) => void) | undefined;
    let actionCallCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/console/snapshot")) {
        return Promise.resolve(
          new Response(JSON.stringify(liveInitial), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      actionCallCount += 1;
      const body = typeof init?.body === "string" ? init.body : "";
      actionOrder.push(body);
      if (actionCallCount === 1) {
        return new Promise<Response>((resolve) => {
          releaseFirstAction = resolve;
        });
      }
      if (actionCallCount === 2) {
        return Promise.resolve(
          new Response(JSON.stringify(liveAutonomous), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ error: "CSRF header rejected by daemon" }), {
          status: 403,
          headers: { "content-type": "application/json" },
        }),
      );
    });

    const uiRuntime = createConsoleRuntime();
    const { container, root } = mountRoot(() => {
      void uiRuntime.dispose();
      void serverRuntime.dispose();
    });

    await act(async () => {
      root.render(<App runtime={uiRuntime} initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toContain("Live Daemon");
    });

    await act(async () => {
      findButton(container, "Supervised").click();
      findButton(container, "LiveAutonomous").click();
      await Promise.resolve();
    });

    expect(actionOrder).toHaveLength(1);
    expect(actionOrder[0]).toContain("Supervised");

    await act(async () => {
      releaseFirstAction?.(
        new Response(JSON.stringify(liveSupervised), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await flushMicrotasks();
    });

    expect(actionOrder).toHaveLength(2);
    expect(actionOrder[1]).toContain("LiveAutonomous");
    expect(container.querySelector('output[aria-label="Active safety posture"]')?.textContent).toBe("LiveAutonomous");

    await act(async () => {
      findButton(container, "Engage Kill Switch").click();
      await flushMicrotasks();
    });

    const errorAlert = container.querySelector('[role="alert"]');
    expect(errorAlert?.textContent).toContain("CSRF header rejected by daemon");
  });
});
