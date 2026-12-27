// @vitest-environment happy-dom
// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import fs from "node:fs";
import path from "node:path";
import { BLUEBOX_VERSION } from "@bluebox/core";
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
    await Promise.all([
      import("../src/ConsolePage.tsx"),
      import("../src/components/CallStagePanel.tsx"),
      import("../src/components/VoiceLabPanel.tsx"),
      import("../src/components/PairingPanel.tsx"),
      import("../src/components/SetupPanel.tsx"),
    ]);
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

  test("renders / landing with Woz hardware hub, 9 agent launchers, 2600 Hz showcase, interactive posture bento, copy buttons, and quickstart", async () => {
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
    expect(container.textContent).toContain("Paradee-8M · 84 ms");
    expect(container.textContent).toContain("Phonon-2 · 47 ms");
    const benchmarks = fs.readFileSync(path.join(import.meta.dirname, "../../../docs/BENCHMARKS.md"), "utf8");
    expect(benchmarks).toContain("| `paradee-8m` | `af_heart` | 5.30s | **84.0 ms** |");
    expect(benchmarks).toContain("| `phonon-2` | paradee-8m wav | 5.30s | **47.4 ms** |");
    expect(container.textContent).toContain(`Bluebox ${BLUEBOX_VERSION}`);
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
    expect(container.textContent).toContain("software kill switch is clear.");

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
      [
        "git clone https://github.com/NubsCarson/bluebox",
        "cd bluebox",
        "pnpm install",
        "pnpm build",
        "bash packages/voice/native/setup-voice-env.sh",
        "pnpm bluebox init",
        "pnpm bluebox serve --spawn-voice",
      ].join("\n"),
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
      if (url.endsWith("/health")) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, service: "bluebox" }), {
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

  test("tells a person how to unlock /console when this browser has no key", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error: "console_key_required" }), { status: 401 }),
    );
    const runtime = createConsoleRuntime();
    const { container, root } = mountRoot(() => {
      void runtime.dispose();
    });
    await act(async () => {
      root.render(<App runtime={runtime} initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });
    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toBe("Locked");
    });
    expect(container.textContent).toContain("Open the Control Panel From Your Terminal");
    expect(container.querySelector("pre")?.textContent).toBe("pnpm bluebox console");
  });

  test("connects /console to Live Daemon, exercises all 5 airgap tabs, CSRF actions, and POST /tts/bytes audition", async () => {
    const serverRuntime = createConsoleRuntime();
    serverRuntime.runSync(addAllowlistDestination("+14155550199"));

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

    let sentForm: FormData | undefined;
    const requests: { readonly url: string; readonly method: string; readonly header: string | null; readonly body: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      requests.push({ url, method, header: headers.get("X-Bluebox-Console"), body });
      if (url.endsWith("/voices/clone")) {
        sentForm = init?.body as FormData;
        return Promise.resolve(new Response(JSON.stringify({ id: "clone_studio" }), { status: 201 }));
      }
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
        const issued = parsed.action === "collectPairing" ? { issuedToken: { tokenId: "tok-new", bearerToken: "bbx_only_once" } } : {};
        return Promise.resolve(
          new Response(JSON.stringify({ ...toLiveSnapshot(), ...issued }), {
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

    window.location.hash = "#key=console-key-from-terminal";
    await act(async () => {
      root.render(<App runtime={uiRuntime} initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toContain("Live Daemon");
    });
    expect(window.location.hash).toBe("");
    expect(requests[0]?.header).toBe("console-key-from-terminal");
    expect(container.textContent).toContain("/var/lib/bluebox");

    await act(async () => {
      findButton(container, "Supervised").click();
      await flushMicrotasks();
    });
    const actionReq = requests.find((r) => r.url.endsWith("/api/console/action"));
    expect(actionReq?.method).toBe("POST");
    expect(actionReq?.header).toBe("console-key-from-terminal");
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

    await act(async () => {
      findButton(container, "Call Stage & Relay").click();
      await flushMicrotasks();
    });
    const prepareRehearsalButtons = Array.from(container.querySelectorAll("button")).filter(
      (button) => button.textContent?.trim() === "Prepare Rehearsal",
    );
    expect(prepareRehearsalButtons).toHaveLength(1);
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

    await act(async () => {
      findButton(container, "Local Voice Lab").click();
      await flushMicrotasks();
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
    expect(ttsReq?.header).toBeNull();
    expect(ttsReq?.body).toContain('"af_heart"');

    const cloneButton = findButton(container, "Clone Voice");
    act(() => {
      setInputValue(container.querySelector('input[aria-label="Cloned voice name"]') as HTMLInputElement, "Studio Host");
      (container.querySelector("#bluebox-speaker-consent") as HTMLButtonElement).click();
    });
    expect(cloneButton.disabled).toBe(true);
    const sample = new File(["RIFF-audio"], "me.wav", { type: "audio/wav" });
    const picker = container.querySelector('input[aria-label="Voice sample audio file"]') as HTMLInputElement;
    Object.defineProperty(picker, "files", { configurable: true, value: [sample] });
    act(() => {
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(cloneButton.disabled).toBe(false);
    await act(async () => {
      cloneButton.click();
      await flushMicrotasks();
    });
    expect(sentForm?.get("clip")).toMatchObject({ name: "me.wav" });
    expect([sentForm?.get("name"), sentForm?.get("access"), sentForm?.get("speaker_consent")]).toEqual(["Studio Host", "private", "true"]);

    await act(async () => {
      findButton(container, "Agent Pairing").click();
      await flushMicrotasks();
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
    expect(container.textContent).toContain("Token tok-new, shown once.");
    expect(container.textContent).toContain("bbx_only_once");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await act(async () => {
      (container.querySelector('button[aria-label="Copy bearer token"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(writeText).toHaveBeenCalledWith("bbx_only_once");
    act(() => {
      findButton(container, "Done").click();
    });
    expect(container.textContent).not.toContain("bbx_");
    expect(container.textContent).toContain("@elizaos/plugin-bluebox");

    await act(async () => {
      findButton(container, "Setup").click();
      await flushMicrotasks();
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain("BlueboxHelper Accessibility");
    });
    act(() => {
      findButton(container, "Enable…").click();
    });
    await act(async () => {
      findButton(container, "1. Open Accessibility").click();
      await flushMicrotasks();
    });
    const setupOpenReq = requests.find((r) => r.url.endsWith("/api/console/setup/open"));
    expect(setupOpenReq?.method).toBe("POST");
    expect(setupOpenReq?.header).toBe("console-key-from-terminal");
    expect(setupOpenReq?.body).toContain('"accessibility"');
    expect(container.textContent).toContain("Opened Accessibility settings.");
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

  test("preempts hung actions when Kill Switch is engaged, prefers server message over error code, and rejects unsafe baseUrl snapshots", async () => {
    const serverRuntime = createConsoleRuntime();
    const liveInitial = {
      ...serverRuntime.runSync(readSnapshot()),
      mode: "live" as const,
      dataDir: "/var/lib/bluebox",
      baseUrl: "http://127.0.0.1:4290",
    };

    const abortedSignals: boolean[] = [];
    const seenActions: string[] = [];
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
      const body = typeof init?.body === "string" ? init.body : "";
      seenActions.push(body);
      if (body.includes('"setPosture"')) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            abortedSignals.push(true);
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      if (body.includes('"engageKillSwitch"')) {
        serverRuntime.runSync(dispatchConsoleAction({ action: "engageKillSwitch" }));
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ...serverRuntime.runSync(readSnapshot()),
              mode: "live",
              dataDir: "/var/lib/bluebox",
              baseUrl: "http://127.0.0.1:4290",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ error: "forbidden", message: "Missing required X-Bluebox-Console: 1 header" }), {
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
      await Promise.resolve();
    });
    expect(seenActions).toHaveLength(1);

    await act(async () => {
      findButton(container, "Engage Kill Switch").click();
      await flushMicrotasks();
    });
    expect(abortedSignals).toEqual([true]);
    expect(seenActions[1]).toContain('"engageKillSwitch"');
    expect(container.textContent).toContain("Kill Switch Engaged");

    await act(async () => {
      findButton(container, "Clear Kill Switch").click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Missing required X-Bluebox-Console: 1 header");

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ...liveInitial, baseUrl: "javascript:alert(1)" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const badRuntime = createConsoleRuntime();
    const badMount = mountRoot(() => {
      void badRuntime.dispose();
    });
    await act(async () => {
      badMount.root.render(<App runtime={badRuntime} initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });
    await vi.waitFor(() => {
      expect(badMount.container.querySelector('[aria-label="Console connection mode"]')?.textContent).toContain("Offline");
    });
  });
});
