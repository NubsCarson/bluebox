// @vitest-environment happy-dom
// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"
import fs from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { CLOUD_WORDS_VERSION } from "@bluebox/core";
import { CloudPhoneApp } from "../src/cloud-phone/CloudPhoneApp.tsx";
import { PhoneSignIn } from "../src/cloud-phone/PhoneSignIn.tsx";
import type { AccountPhoneNumber, CloudCallRecord, CloudCallsSnapshot } from "../src/cloud-phone/client.ts";
import { pageAt } from "../src/pages.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setFieldValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function findButton(container: HTMLElement, text: RegExp | string): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll("button"));
  const found = buttons.find((button) => {
    const label = button.textContent?.trim() ?? "";
    return typeof text === "string" ? label === text : text.test(label);
  });
  if (found === undefined) {
    throw new Error(`Button not found: ${String(text)}. Seen: ${buttons.map((b) => b.textContent?.trim()).join(" | ")}`);
  }
  return found;
}

async function waitForView(check: () => void): Promise<void> {
  await vi.waitFor(async () => {
    await act(() => Promise.resolve());
    check();
  });
}

function makeWalletPayload(keepGoingOn: boolean) {
  return {
    left: 10_000_000,
    stopped: false,
    frozen: false,
    disputed: false,
    dayLimitToday: 25_000_000,
    usedToday: 0,
    plan: { item: "Bluebox", paidUntil: 1_900_000_000, ending: false, open: true, cardSaidNo: false },
    freeCall: { answer: "ItIsThere", triesLeft: 1 },
    keepGoing: { isOn: keepGoingOn, limit: 50_000_000, addedThisMonth: 0, problem: null },
    lines: [],
  };
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Mobile-first Cloud Phone Web/PWA UI", () => {
  test("ships an installable Bluebox PWA manifest linked in index.html and registers /phone", () => {
    const consoleRoot = path.resolve(import.meta.dirname, "..");
    const manifest = JSON.parse(fs.readFileSync(path.join(consoleRoot, "public/manifest.webmanifest"), "utf8")) as {
      readonly name: string;
      readonly display: string;
      readonly theme_color: string;
      readonly start_url: string;
      readonly icons: readonly { readonly src: string }[];
    };
    expect(manifest.name).toBe("Bluebox");
    expect(manifest.display).toBe("standalone");
    // eslint-disable-next-line design-system/no-literal-colors -- PWA manifest.webmanifest theme_color matches Bluebox cobalt
    expect(manifest.theme_color).toBe("#0037ff");
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons.length).toBeGreaterThan(0);

    const html = fs.readFileSync(path.join(consoleRoot, "index.html"), "utf8");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(pageAt("/phone")?.title).toBe("Cloud Phone");
  });

  test("M3: shows honest full-screen closed notice with /get link and ZERO preview, ZERO internal env names, and ZERO payment buttons (even with ?demo=1)", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: "NOT_OPEN", message: "Calls without a Mac are switched off right now." }, 503),
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<CloudPhoneApp address={new URL("https://app.blueboxphone.com/phone?demo=1")} />));

    await waitForView(() => {
      expect(container.textContent).toContain("Switched off.");
      expect(container.textContent).toContain("Calls without a Mac are switched off right now.");
    });

    expect(container.textContent).not.toContain("CLOUD_CALLS_ENABLED");
    expect(container.textContent).not.toContain("Open interactive preview");
    expect(container.textContent).not.toContain("Preview");
    expect(container.textContent).not.toContain("Call started");
    expect(container.querySelector('[data-cloud-phone-tabs]')).toBeNull();
    expect(container.querySelector('a[href="/billing"]')).toBeNull();
    expect(container.querySelector('a[href="/get"]')).not.toBeNull();
    expect(consoleError).not.toHaveBeenCalled();

    act(() => root.unmount());
    container.remove();
  });

  test("keeps phone SMS sign-in hidden when phone_sms_auth is OFF and sends signed-out visitors to /sign-in", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (url === "/api/cloud/calls") {
        return Promise.resolve(jsonResponse({ error: "SIGN_IN", message: "Sign in first." }, 401));
      }
      if (url === "/v1/health") {
        return Promise.resolve(jsonResponse({ ok: true, capabilities: { cloud_calls: true, phone_sms_auth: false } }));
      }
      return Promise.resolve(jsonResponse({ error: "NOT_FOUND" }, 404));
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<CloudPhoneApp address={new URL("https://app.blueboxphone.com/phone")} />));

    await waitForView(() => {
      expect(container.textContent).toContain("Sign in first.");
    });

    expect(container.querySelector('a[href="/sign-in"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Send code");
    expect(container.textContent).not.toContain("Preview");
    expect(consoleError).not.toHaveBeenCalled();

    act(() => root.unmount());
    container.remove();
  });

  test("asks for the yes to 18 and the terms after the right code, once, and sends the version it showed", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const typed: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (url === "/api/cloud/auth/phone/start") return Promise.resolve(jsonResponse({ challengeId: "pauth_1", phoneMasked: "+1•••5550199", expiresAt: 4_000_000_000 }));
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as { readonly agreed?: number }) : {};
      typed.push(body);
      return Promise.resolve(
        body.agreed === CLOUD_WORDS_VERSION
          ? jsonResponse({ accountId: "acc_1", isNewAccount: true, phoneMasked: "+1•••5550199", verifiedCallerId: "+14155550199", freeCallEligible: false, agentPaired: false })
          : jsonResponse({ error: "MUST_AGREE", message: "One yes is missing." }, 403),
      );
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<PhoneSignIn onSignedIn={() => undefined} />));
    const type = (name: string, value: string) => act(() => setFieldValue(container.querySelector<HTMLInputElement>(`input[name="${name}"]`) ?? document.createElement("input"), value));
    type("phone", "(415) 555-0199");
    act(() => findButton(container, "Send code").click());
    await waitForView(() => expect(container.querySelector('input[name="code"]')).not.toBeNull());
    expect(container.querySelector('[role="checkbox"]')).toBeNull();
    type("code", "123456");
    act(() => findButton(container, "Verify and sign in").click());
    await waitForView(() => expect(container.textContent).toContain("I am 18 or older and I agree to the terms and the privacy page."));
    act(() => findButton(container, "Verify and sign in").click());
    await waitForView(() => expect(container.textContent).toContain("Tick the line first."));
    act(() => container.querySelector<HTMLButtonElement>('[role="checkbox"]')?.click());
    act(() => findButton(container, "Verify and sign in").click());
    await waitForView(() => expect(container.textContent).toContain("Phone number verified"));
    expect(typed).toEqual([
      { challengeId: "pauth_1", code: "123456" },
      { challengeId: "pauth_1", code: "123456", agreed: CLOUD_WORDS_VERSION },
    ]);
    expect(consoleError).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();
  });

  test("sends x-bluebox header on POST/DELETE (A3), uses ready_skylar voice ID (calls-1), omits carrier:'telnyx' (M7), shows truthful 1-call / $1.15 / US-only / no-free-call copy (M12), sends DTMF, hangs up, and toggles auto-refill with 0 console errors", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const now = 1_800_000_000;
    let keepGoingOn = false;
    let callCounter = 0;

    const numbers: AccountPhoneNumber[] = [
      {
        id: "num_tw_1",
        accountId: "acc_phone_1",
        e164: "+14155550142",
        kind: "dedicated_bluebox",
        carrier: "twilio",
        carrierNumberId: "PN_tw_1",
        monthlyCents: 115,
        status: "active",
        inboundEnabled: true,
        outboundEnabled: true,
        isDefault: true,
        verifiedAt: now,
        createdAt: now,
      },
    ];
    const calls: CloudCallRecord[] = [];
    const writeHeaders: Record<string, string>[] = [];
    const startedPayloads: Record<string, unknown>[] = [];
    const provisionPayloads: Record<string, unknown>[] = [];
    const dtmfPayloads: { readonly callId: string; readonly digits: string }[] = [];
    const endedCallIds: string[] = [];
    const keepGoingPayloads: unknown[] = [];

    const snapshot = (): CloudCallsSnapshot => ({
      open: true,
      summary: {
        reservedMicros: 900_000,
        spentMicros: 0,
        activeInbound: 0,
        activeOutbound: calls.filter((c) => c.status === "talking").length,
        availableMicros: 9_100_000,
      },
      calls: [...calls],
    });

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      if (method !== "GET") {
        writeHeaders.push((init?.headers as Record<string, string> | undefined) ?? {});
      }

      if (method === "GET" && url === "/api/cloud/calls") {
        return Promise.resolve(jsonResponse(snapshot()));
      }
      if (method === "POST" && url === "/api/cloud/numbers/dedicated") {
        provisionPayloads.push(body);
        const added: AccountPhoneNumber = {
          id: `num_ded_${String(numbers.length + 1)}`,
          accountId: "acc_phone_1",
          e164: "+16285550143",
          kind: "dedicated_bluebox",
          carrier: "twilio",
          carrierNumberId: "PN_tw_2",
          monthlyCents: 115,
          status: "active",
          inboundEnabled: true,
          outboundEnabled: true,
          isDefault: false,
          verifiedAt: now,
          createdAt: now,
        };
        numbers.push(added);
        return Promise.resolve(jsonResponse({ number: added }, 201));
      }
      if (method === "DELETE" && url.startsWith("/api/cloud/numbers/")) {
        const id = url.slice("/api/cloud/numbers/".length);
        const index = numbers.findIndex((item) => item.id === id);
        if (index >= 0) numbers.splice(index, 1);
        return Promise.resolve(jsonResponse({ ok: true }));
      }
      if (method === "GET" && url === "/api/cloud/numbers") {
        return Promise.resolve(jsonResponse({ numbers: [...numbers] }));
      }
      if (method === "GET" && url === "/api/cloud/wallet") {
        return Promise.resolve(jsonResponse(makeWalletPayload(keepGoingOn)));
      }
      if (method === "POST" && url === "/api/cloud/wallet/keep-going") {
        keepGoingPayloads.push(body);
        keepGoingOn = body.on === true;
        return Promise.resolve(jsonResponse(makeWalletPayload(keepGoingOn)));
      }
      if (method === "POST" && url === "/api/cloud/calls") {
        startedPayloads.push(body);
        callCounter += 1;
        const callId = `call_out_${String(callCounter)}`;
        const toNumber = typeof body.to === "string" ? body.to : "+14155550100";
        const task = typeof body.task === "string" ? body.task : "";
        const callerName = typeof body.callerName === "string" ? body.callerName : "Alex";
        calls.unshift({
          id: callId,
          accountId: "acc_phone_1",
          direction: "outbound",
          carrier: "twilio",
          fromNumber: "+14155550142",
          toNumber,
          callerName,
          task,
          voice: typeof body.voice === "string" ? body.voice : "ready_skylar",
          status: "talking",
          carrierCallId: `CA_${callId}`,
          reservedMicros: 900_000,
          chargedMicros: 0,
          seconds: 2,
          maxSeconds: 600,
          day: 20_833,
          broke: false,
          ending: false,
          result: "",
          createdAt: now + callCounter,
          endedAt: null,
          turns: [{ who: "bluebox", words: `Hi, calling for ${callerName} — ${task}`, at: now + callCounter }],
        });
        return Promise.resolve(jsonResponse({ callId, carrier: "twilio", carrierCallId: `CA_${callId}`, fromNumber: "+14155550142", toNumber }, 201));
      }
      if (method === "POST" && url.endsWith("/dtmf")) {
        const callId = url.split("/")[4] ?? "";
        const digits = typeof body.digits === "string" ? body.digits : "";
        dtmfPayloads.push({ callId, digits });
        return Promise.resolve(jsonResponse({ ok: true, digits }));
      }
      if (method === "POST" && url.endsWith("/end")) {
        const callId = url.split("/")[4] ?? "";
        endedCallIds.push(callId);
        const found = calls.find((c) => c.id === callId);
        if (found !== undefined) {
          const idx = calls.indexOf(found);
          calls[idx] = { ...found, status: "done", ending: false, endedAt: now + 10, result: "You hung up." };
        }
        return Promise.resolve(jsonResponse({ ok: true }));
      }
      return Promise.resolve(jsonResponse({ error: "NOT_FOUND", message: `Unexpected ${method} ${url}` }, 404));
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<CloudPhoneApp address={new URL("https://app.blueboxphone.com/phone")} />));

    await waitForView(() => {
      expect(container.textContent).toContain("Who should Bluebox call?");
    });

    expect(container.textContent).toContain("1 US call at a time");
    expect(container.textContent).not.toContain("Add another parallel call");
    expect(container.textContent).not.toContain("10+");

    const tel = container.querySelector<HTMLInputElement>('input[type="tel"]');
    const area = container.querySelector<HTMLTextAreaElement>("textarea");
    expect(tel).not.toBeNull();
    expect(area).not.toBeNull();
    act(() => {
      if (tel !== null) setFieldValue(tel, "+14155550101");
      if (area !== null) setFieldValue(area, "Table for 4 at 7pm");
    });
    act(() => {
      findButton(container, "Go").click();
    });

    await waitForView(() => {
      expect(startedPayloads).toHaveLength(1);
      expect(container.textContent).toContain("Live (1)");
    });
    expect(startedPayloads[0]?.voice).toBe("ready_skylar");

    act(() => {
      findButton(container, "Keypad").click();
    });
    act(() => {
      findButton(container, "2").click();
    });
    await waitForView(() => {
      expect(dtmfPayloads).toHaveLength(1);
      expect(dtmfPayloads[0]?.digits).toBe("2");
    });

    act(() => {
      findButton(container, "Hang up").click();
    });
    await waitForView(() => {
      expect(endedCallIds).toHaveLength(1);
      expect(container.textContent).toContain("Live (0)");
    });

    act(() => {
      findButton(container, "Numbers").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("$1.15/mo");
      expect(container.textContent).not.toContain("10+ simultaneous");
      expect(container.textContent).not.toContain("US/Canada");
    });

    act(() => {
      findButton(container, "Add dedicated number ($1.15/mo)").click();
    });
    await waitForView(() => {
      expect(provisionPayloads).toHaveLength(1);
      expect(provisionPayloads[0]?.carrier).toBeUndefined();
    });

    act(() => {
      findButton(container, "Release").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("Number released.");
    });

    act(() => {
      findButton(container, "Plan").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("$9.99/mo plan required for cloud calls");
      expect(container.textContent).not.toContain("1 free call, then");
    });

    const autoRefillSwitch = container.querySelector<HTMLButtonElement>('button[role="switch"]');
    expect(autoRefillSwitch?.getAttribute("aria-checked")).toBe("false");
    act(() => {
      autoRefillSwitch?.click();
    });
    await waitForView(() => {
      expect(keepGoingPayloads).toEqual([{ on: true, limit: 50_000_000 }]);
      expect(autoRefillSwitch?.getAttribute("aria-checked")).toBe("true");
    });

    expect(writeHeaders.length).toBeGreaterThan(0);
    expect(writeHeaders.every((hdrs) => hdrs["x-bluebox"] === "1")).toBe(true);
    expect(consoleError).not.toHaveBeenCalled();

    act(() => root.unmount());
    container.remove();
  });
});
