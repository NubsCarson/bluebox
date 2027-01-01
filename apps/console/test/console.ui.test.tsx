// @vitest-environment happy-dom
// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import fs from "node:fs";
import path from "node:path";
import { withBlueboxStore } from "@bluebox/cli";
import { BLUEBOX_VERSION, type ConsoleSnapshot } from "@bluebox/core";
import { Effect } from "effect";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { startRealServer, type RealServer } from "./real-server.ts";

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

  function mountRoot() {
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
    expect(container.textContent).toContain("Rules proved in Dafny");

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
    expect(container.textContent).toContain("Calls to your saved numbers go out without asking.");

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
      "curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh | sh\n~/.local/bin/bluebox serve --spawn-voice",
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
    const { container, root } = mountRoot();

    await act(async () => {
      root.render(<App initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
      await flushMicrotasks();
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toContain("Offline");
    });
    expect(container.textContent).toContain("No Local Bluebox Daemon Connected");
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Sandbox Mode");
  });
});

const SETUP_REPORT = {
  platform: "darwin",
  helperAppPath: "/Users/test/.bluebox/BlueboxHelper.app",
  helperAppExists: true,
  accessibilityTrusted: false,
  blackHoleReady: true,
  carrierSipReady: false,
  carrierStreamsReady: false,
  route: { mode: "MacContinuity", missing: [] },
  phones: [],
  savedPhone: null,
  sounds: null,
  soundAdvice: "",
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

describe('the Control Panel on a real Bluebox server (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens")', () => {
  type Sent = { readonly path: string; readonly key: string | null; readonly body: string };
  type Answer = (path: string, init: RequestInit) => Promise<Response> | undefined;
  let server: RealServer;
  let sent: Sent[] = [];
  let unmount: () => void = () => undefined;

  beforeAll(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
    server = await startRealServer();
  }, 60_000);

  afterAll(async () => {
    await server.stop();
  });

  beforeEach(() => {
    sent = [];
    window.localStorage.clear();
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  function openConsole(key: string, answer: Answer = () => undefined): HTMLElement {
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init = {}) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!target.startsWith("/")) return Promise.reject(new Error("offline"));
      sent.push({
        path: target,
        key: new Headers(init.headers).get("X-Bluebox-Console"),
        body: typeof init.body === "string" ? init.body : "",
      });
      return answer(target, init) ?? server.fetch(target, init);
    });
    window.location.hash = key === "" ? "" : `#key=${key}`;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(<App initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
    unmount = () => {
      root.unmount();
      container.remove();
    };
    return container;
  }

  async function sees(container: HTMLElement, text: string): Promise<void> {
    await vi.waitFor(() => expect(container.textContent).toContain(text), { timeout: 8000 });
  }

  async function press(container: HTMLElement, label: string): Promise<void> {
    await vi.waitFor(() => expect(findButton(container, label).disabled).toBe(false), { timeout: 8000 });
    findButton(container, label).click();
  }

  async function type(container: HTMLElement, label: string, value: string): Promise<void> {
    const field = await vi.waitFor(() => {
      const found = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`);
      if (!found) throw new Error(`Field not found: ${label}`);
      return found;
    });
    setInputValue(field, value);
  }

  async function posture(container: HTMLElement, expected: string): Promise<void> {
    await vi.waitFor(() =>
      expect(container.querySelector('output[aria-label="Active safety posture"]')?.textContent).toBe(expected),
    );
  }

  async function serverSnapshot(): Promise<ConsoleSnapshot> {
    const response = await server.fetch("/api/console/snapshot", { headers: { "X-Bluebox-Console": server.key } });
    return (await response.json()) as ConsoleSnapshot;
  }

  test("tells a person how to unlock /console when this browser has no key", async () => {
    const container = openConsole("");
    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Console connection mode"]')?.textContent).toBe("Locked");
    });
    expect(container.textContent).toContain("Open the Control Panel From Your Terminal");
    expect(container.querySelector("pre")?.textContent).toBe("~/.local/bin/bluebox console");
  });

  test('every tab changes the real server and shows what it answers (spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    const container = openConsole(server.key, (path) => {
      if (path === "/api/console/setup") return Promise.resolve(Response.json(SETUP_REPORT));
      if (path === "/api/console/setup/open") {
        return Promise.resolve(
          Response.json({ opened: { detail: "Opened Accessibility settings." }, report: { ...SETUP_REPORT, accessibilityTrusted: true } }),
        );
      }
      return undefined;
    });
    await sees(container, "Live Daemon");
    await press(container, "Safety & Allowlist");
    expect(window.location.hash).toBe("");
    expect(sent[0]).toMatchObject({ path: "/api/console/snapshot", key: server.key });
    expect(container.textContent).toContain(server.dir);
    const fresh = await serverSnapshot();
    expect(fresh.policy).toMatchObject({ posture: "LocalSafe", killSwitch: false, requireDisclosure: true, allowlist: [] });
    expect(fresh.voice.voices).toHaveLength(8);

    await press(container, "Supervised");
    await posture(container, "Supervised");
    expect(sent.find((request) => request.path === "/api/console/action")).toMatchObject({
      key: server.key,
      body: '{"action":"setPosture","payload":{"nextPosture":"Supervised"}}',
    });
    await type(container, "Allowlist phone number", "(415) 555-0123");
    await press(container, "Add");
    await sees(container, "Added +1 (415) 555-0123 to allowlist");
    (container.querySelector("#bluebox-require-disclosure") as HTMLButtonElement).click();
    await sees(container, "AI disclosure optional");
    await press(container, "Engage Kill Switch");
    await sees(container, "Kill Switch Engaged");
    expect((await serverSnapshot()).policy).toMatchObject({
      killSwitch: true,
      requireDisclosure: false,
      allowlist: ["+14155550123"],
    });
    await press(container, "Clear Kill Switch");
    await sees(container, "Kill Switch Clear");
    await press(container, "Remove");
    await sees(container, "No outbound numbers allowlisted");

    await press(container, "Call Stage & Relay");
    await sees(container, "Prepare Session");
    expect(
      Array.from(container.querySelectorAll("button")).filter((button) => button.textContent?.trim() === "Prepare Rehearsal"),
    ).toHaveLength(1);
    await press(container, "Prepare Rehearsal");
    await press(container, "Start Rehearsal");
    await type(container, "Simulate caller utterance", "Can we book a table at 7pm?");
    await press(container, "Caller Says");
    await sees(container, "Can we book a table at 7pm?");
    await type(container, "Agent relay reply", "Yes, 7pm is confirmed with sk_car_1234567890abcdef.");
    await press(container, "Send Agent Reply");
    await sees(container, "Yes, 7pm is confirmed with [REDACTED:CARTESIA_KEY].");
    expect((await serverSnapshot()).call).toMatchObject({
      audioLeaseOwner: "",
      calls: [{ status: "CallLive", mode: "Rehearsal", audioRouteLeased: false, turnCount: 3 }],
    });

    await press(container, "Local Voice Lab");
    await sees(container, "Engine Readiness");
    for (const engine of ["Paradee-8M", "Kokoro-82M", "Phonon-2 MLX", "FluidAudio"]) {
      expect(container.textContent).toContain(engine);
    }
    await press(container, "Audition Voice");
    await vi.waitFor(() => expect(container.textContent).toMatch(/(Playing af_heart|Received) .*bytes/));
    const speech = sent.find((request) => request.path === "/tts/bytes");
    expect(speech?.key).toBeNull();
    expect(speech?.body).toContain('"af_heart"');

    await type(container, "Cloned voice name", "Studio Host");
    (container.querySelector("#bluebox-speaker-consent") as HTMLButtonElement).click();
    expect(findButton(container, "Clone Voice").disabled).toBe(true);
    const picker = container.querySelector('input[aria-label="Voice sample audio file"]') as HTMLInputElement;
    Object.defineProperty(picker, "files", {
      configurable: true,
      value: [new File(["RIFF".padEnd(200, "x")], "me.wav", { type: "audio/wav" })],
    });
    picker.dispatchEvent(new Event("change", { bubbles: true }));
    await press(container, "Clone Voice");
    await vi.waitFor(async () => {
      const response = await server.fetch("/voices");
      const { data } = (await response.json()) as { readonly data: readonly Record<string, unknown>[] };
      expect(data).toContainEqual(expect.objectContaining({ name: "Studio Host", access: "private", consent_recorded: true }));
    });

    await press(container, "Agent Pairing");
    await type(container, "Agent client name", "claude-code-mcp");
    await press(container, "Request Code");
    await sees(container, "If you approve, it may: see your list of voices;");
    await sees(container, "read all your calls and what was said in them.");
    await press(container, "Approve");
    await press(container, "Issue Token");
    await sees(container, "shown once.");
    const token = /bbx_[\w-]{43}/.exec(container.textContent ?? "")?.[0] ?? "";
    expect(token).not.toBe("");
    expect(container.textContent).toContain("sha256:");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    (container.querySelector('button[aria-label="Copy bearer token"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(token));
    await press(container, "Done");
    await vi.waitFor(() => expect(container.textContent).not.toContain("bbx_"));
    const paired = await serverSnapshot();
    expect(paired.pairing.tokens[0]?.status).toBe("TokenActive");
    expect(JSON.stringify(paired)).not.toContain(token);
    expect(container.textContent).toContain("@elizaos/plugin-bluebox");
    await press(container, "Revoke");
    await vi.waitFor(async () => expect((await serverSnapshot()).pairing.tokens[0]?.status).toBe("TokenRevoked"));

    await press(container, "Setup");
    await sees(container, "BlueboxHelper Accessibility");
    await press(container, "Enable…");
    await press(container, "1. Open Accessibility");
    await sees(container, "Opened Accessibility settings.");
    expect(sent.find((request) => request.path === "/api/console/setup/open")).toMatchObject({
      key: server.key,
      body: expect.stringContaining('"accessibility"') as string,
    });
  }, 60_000);

  const actionOf = (init: RequestInit) => (JSON.parse(init.body as string) as { readonly action: string }).action;
  const actions = () => sent.filter((request) => request.path === "/api/console/action").map((request) => request.body);

  test("sends one action at a time in the order of the clicks, and shows why the server refused one", async () => {
    let release: () => void = () => undefined;
    const container = openConsole(server.key, (path, init) => {
      if (path !== "/api/console/action") return undefined;
      if (actions().length === 1) {
        return new Promise<void>((resolve) => {
          release = resolve;
        }).then(() => server.fetch(path, init));
      }
      return actionOf(init) === "engageKillSwitch"
        ? server.fetch(path, { ...init, headers: { ...init.headers, "X-Bluebox-Console": "an-old-key" } })
        : undefined;
    });
    await sees(container, "Live Daemon");
    await press(container, "Safety & Allowlist");
    await press(container, "LocalSafe");
    await press(container, "LiveAutonomous");
    expect(actions()).toHaveLength(1);
    release();
    await posture(container, "LiveAutonomous");
    expect(actions().map((body) => /nextPosture":"(\w+)/.exec(body)?.[1])).toEqual(["LocalSafe", "LiveAutonomous"]);

    await press(container, "Engage Kill Switch");
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        'The Control Panel is locked. Run "pnpm bluebox console" on this computer to open it.',
      ),
    );
    expect((await serverSnapshot()).policy.killSwitch).toBe(false);
  });

  test("the kill switch does not wait for an action that hangs, and a snapshot with an unsafe address is not trusted", async () => {
    let aborted = false;
    const container = openConsole(server.key, (path, init) => {
      if (path !== "/api/console/action" || actionOf(init) !== "setPosture") return undefined;
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    await sees(container, "Live Daemon");
    await press(container, "Safety & Allowlist");
    await press(container, "Supervised");
    await vi.waitFor(() => expect(actions()).toHaveLength(1));
    await press(container, "Engage Kill Switch");
    await sees(container, "Kill Switch Engaged");
    expect(aborted).toBe(true);
    expect((await serverSnapshot()).policy.killSwitch).toBe(true);
    await press(container, "Clear Kill Switch");
    await sees(container, "Kill Switch Clear");
    unmount();

    const unsafe = openConsole(server.key, () =>
      serverSnapshot().then((snapshot) => Response.json({ ...snapshot, baseUrl: "javascript:alert(1)" })),
    );
    await vi.waitFor(() => {
      expect(unsafe.querySelector('[aria-label="Console connection mode"]')?.textContent).toBe("Offline");
    });
  });

  test('a call that an agent prepared shows its task and the whole command that Copy copies, and an unsafe stored one shows none (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    const act = (action: string, payload: Record<string, unknown>) =>
      server.fetch("/api/console/action", {
        method: "POST",
        headers: { "X-Bluebox-Console": server.key, "content-type": "application/json" },
        body: JSON.stringify({ action, payload }),
      });
    await act("setPosture", { nextPosture: "Supervised" });
    await act("addAllowlistNumber", { destination: "+14155550123" });
    await withBlueboxStore(server.dir, async (store) => {
      for (const [callId, objective] of [["from-an-agent", "Book a table for two"], ["x'; touch owned; '", "Unsafe id"]] as const) {
        await Effect.runPromise(
          store.callMachine.send({ type: "prepareCall", callId, idempotencyKey: callId, destination: "+14155550123", voiceId: "af_heart; touch owned", mode: "MacContinuity", recordRequested: false }),
        );
        const now = Date.now();
        await Effect.runPromise(
          store.upsertCallRecord({
            callId, idempotencyKey: callId, destination: "+14155550123", voiceId: "af_heart", mode: "MacContinuity", status: "CallPrepared", objective, systemPrompt: "", transport: "mac-continuity",
            remoteCallId: "", recordRequested: false, recordingConsent: "ConsentNone", recordingSaved: false, recordingPath: "", audioRouteLeased: false, needsHangup: false, turnCount: 0, outcome: "", metadataJson: "{}", createdAt: now, updatedAt: now, endedAt: undefined,
          }),
        );
      }
    });
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
    const container = openConsole(server.key);
    await sees(container, "Live Daemon");
    await press(container, "Safety & Allowlist");
    await press(container, "Call Stage & Relay");
    await sees(container, "Task: Book a table for two");
    const buttons = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Copy call command"]');
    expect(buttons).toHaveLength(1);
    buttons[0]?.click();
    await vi.waitFor(() => expect(copied).toHaveLength(1));
    expect(copied[0]).toBe(`pnpm bluebox call live --id from-an-agent --auto-ui --data-dir ${server.dir}`);
    expect(container.querySelector("code")?.textContent).toBe(copied[0]);

    await press(container, "Mac Continuity");
    await type(container, "Call destination", "(415) 555-0123");
    await type(container, "Call task", "Ask when the shop opens");
    await press(container, "Prepare MacContinuity");
    await sees(container, "Task: Ask when the shop opens");

    await press(container, "Paired phone (hands-free)");
    await type(container, "Call destination", "(415) 555-0124");
    await type(container, "Call task", "Ask for the address of the shop");
    await press(container, "Prepare HandsFree");
    await sees(container, "Task: Ask for the address of the shop");
  });
});
