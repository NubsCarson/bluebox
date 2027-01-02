// @vitest-environment happy-dom
// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"
import fs from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { CloudPhoneApp } from "../src/cloud-phone/CloudPhoneApp.tsx";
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
    // eslint-disable-next-line design-system/no-literal-colors -- PWA manifest.webmanifest theme_color matches Bluebox obsidian
    expect(manifest.theme_color).toBe("#0f0c0a");
    expect(manifest.start_url).toBe("/phone");
    expect(manifest.icons.length).toBeGreaterThan(0);

    const html = fs.readFileSync(path.join(consoleRoot, "index.html"), "utf8");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(pageAt("/phone")?.title).toBe("Cloud Phone");
  });

  test("signs in by SMS with automatic Verified Caller ID, launches 3 parallel outbound calls alongside an active inbound call, sends DTMF, hangs up, manages dedicated $1/mo number, and toggles off-by-default auto-refill with 0 console errors", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const now = 1_800_000_000;
    let signedIn = false;
    let keepGoingOn = false;
    let callCounter = 0;

    const numbers: AccountPhoneNumber[] = [];
    const calls: CloudCallRecord[] = [
      {
        id: "call_inbound_1",
        accountId: "acc_phone_1",
        direction: "inbound",
        carrier: "telnyx",
        fromNumber: "+14155550177",
        toNumber: "+14155550142",
        callerName: "Alex",
        task: "Answer missed calls",
        voice: "Skylar",
        status: "talking",
        carrierCallId: "cc_in_1",
        reservedMicros: 270_000,
        chargedMicros: 0,
        seconds: 18,
        maxSeconds: 180,
        day: 20_833,
        broke: false,
        ending: false,
        result: "",
        createdAt: now - 18,
        endedAt: null,
        turns: [
          { who: "bluebox", words: "Hi, you reached Alex's line — how can I help?", at: now - 16 },
          { who: "them", words: "Hi, calling from Dr. Lee's office to confirm Thursday at 2.", at: now - 8 },
        ],
      },
    ];

    const startedPayloads: unknown[] = [];
    const dtmfPayloads: { readonly callId: string; readonly digits: string }[] = [];
    const endedCallIds: string[] = [];
    const keepGoingPayloads: unknown[] = [];

    const snapshot = (): CloudCallsSnapshot => ({
      open: true,
      summary: {
        reservedMicros: 1_000_000,
        spentMicros: 0,
        activeInbound: calls.filter((c) => c.direction === "inbound" && c.status === "talking").length,
        activeOutbound: calls.filter((c) => c.direction === "outbound" && c.status === "talking").length,
        availableMicros: 9_000_000,
      },
      calls: [...calls],
    });

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};

      if (method === "GET" && url === "/api/cloud/calls") {
        if (!signedIn) return Promise.resolve(jsonResponse({ error: "SIGN_IN", message: "Sign in first." }, 401));
        return Promise.resolve(jsonResponse(snapshot()));
      }
      if (method === "POST" && url === "/api/cloud/auth/phone/start") {
        return Promise.resolve(jsonResponse({ challengeId: "chal_sms_1", phoneMasked: "+1•••5550199", expiresAt: now + 600 }));
      }
      if (method === "POST" && url === "/api/cloud/auth/phone/verify") {
        signedIn = true;
        numbers.push({
          id: "num_cid_1",
          accountId: "acc_phone_1",
          e164: "+14155550199",
          kind: "verified_caller_id",
          carrier: "telnyx",
          carrierNumberId: null,
          monthlyCents: 0,
          status: "active",
          inboundEnabled: false,
          outboundEnabled: true,
          isDefault: true,
          verifiedAt: now,
          createdAt: now,
        });
        return Promise.resolve(
          jsonResponse({
            accountId: "acc_phone_1",
            isNewAccount: true,
            phoneMasked: "+1•••5550199",
            verifiedCallerId: "+14155550199",
            freeCallEligible: true,
            agentPaired: false,
          }),
        );
      }
      if (method === "POST" && url === "/api/cloud/numbers/dedicated") {
        const added: AccountPhoneNumber = {
          id: `num_ded_${String(numbers.length + 1)}`,
          accountId: "acc_phone_1",
          e164: "+14155550142",
          kind: "dedicated_bluebox",
          carrier: "telnyx",
          carrierNumberId: "tn_ded_1",
          monthlyCents: 100,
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
          carrier: "telnyx",
          fromNumber: "+14155550199",
          toNumber,
          callerName,
          task,
          voice: "Skylar",
          status: "talking",
          carrierCallId: `cc_${callId}`,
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
        return Promise.resolve(jsonResponse({ callId, carrier: "telnyx", carrierCallId: `cc_${callId}`, fromNumber: "+14155550199", toNumber }, 201));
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
      expect(container.textContent).toContain("Sign in with your phone");
    });

    const phoneInput = container.querySelector<HTMLInputElement>('input[name="phone"]');
    expect(phoneInput).not.toBeNull();
    act(() => {
      if (phoneInput !== null) setFieldValue(phoneInput, "(415) 555-0199");
    });
    act(() => {
      findButton(container, "Send code").click();
    });

    await waitForView(() => {
      expect(container.textContent).toContain("+1•••5550199");
    });

    const codeInput = container.querySelector<HTMLInputElement>('input[name="code"]');
    expect(codeInput).not.toBeNull();
    act(() => {
      if (codeInput !== null) setFieldValue(codeInput, "482910");
    });
    act(() => {
      findButton(container, "Verify and sign in").click();
    });

    await waitForView(() => {
      expect(container.textContent).toContain("Your number is verified for Caller ID ✓");
      expect(container.textContent).toContain("1 free call is ready");
    });

    act(() => {
      findButton(container, "Get dedicated $1/mo Bluebox number").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("Dedicated Bluebox number ready: +1 (415) 555-0142");
    });

    act(() => {
      findButton(container, "Open Cloud Phone").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("Who should Bluebox call?");
      expect(container.textContent).toContain("Live (1)");
    });

    act(() => {
      findButton(container, "+ Add another parallel call").click();
      findButton(container, "+ Add another parallel call").click();
    });

    const telInputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="tel"]'));
    const textareas = Array.from(container.querySelectorAll<HTMLTextAreaElement>("textarea"));
    expect(telInputs).toHaveLength(3);
    expect(textareas).toHaveLength(3);

    act(() => {
      const targets = [
        ["+14155550101", "Table for 4 at 7pm"],
        ["+14155550102", "Table for 4 at 7:15pm"],
        ["+14155550103", "Table for 4 at 7:30pm"],
      ] as const;
      targets.forEach(([who, what], idx) => {
        const tel = telInputs[idx];
        const area = textareas[idx];
        if (tel !== undefined) setFieldValue(tel, who);
        if (area !== undefined) setFieldValue(area, what);
      });
    });

    act(() => {
      findButton(container, "Go · Call 3 at once").click();
    });

    await waitForView(() => {
      expect(startedPayloads).toHaveLength(3);
      expect(container.textContent).toContain("Live (4)");
      expect(container.textContent).toContain("Inbound: 1 · Outbound: 3");
    });

    expect(container.textContent).toContain("Not recorded");
    expect(container.textContent).not.toContain("I'm an AI");
    expect(container.textContent).toContain("Hi, calling for Alex — Table for 4 at 7pm");
    expect(container.textContent).toContain("Dr. Lee's office");

    act(() => {
      findButton(container, "Keypad").click();
    });
    act(() => {
      findButton(container, "2").click();
    });
    await waitForView(() => {
      expect(dtmfPayloads).toHaveLength(1);
      expect(dtmfPayloads[0]?.digits).toBe("2");
      expect(container.textContent).toContain("Sent keypad tone 2.");
    });

    act(() => {
      findButton(container, "Hang up").click();
    });
    await waitForView(() => {
      expect(endedCallIds).toHaveLength(1);
      expect(container.textContent).toContain("Live (3)");
    });

    act(() => {
      findButton(container, "Numbers").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("Your number is verified for Caller ID ✓");
      expect(container.textContent).toContain("+1 (415) 555-0142");
    });

    act(() => {
      findButton(container, "Release").click();
    });
    await waitForView(() => {
      expect(container.textContent).not.toContain("Inbound + Outbound · $1/mo");
    });

    act(() => {
      findButton(container, "Add dedicated $1/mo number").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("Inbound + Outbound · $1/mo");
    });

    act(() => {
      findButton(container, "Plan").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("1 free call, then $9.99/mo");
      expect(container.textContent).toContain("$10");
      expect(container.textContent).toContain("$25");
      expect(container.textContent).toContain("$100");
    });

    const autoRefillSwitch = container.querySelector<HTMLButtonElement>('button[role="switch"]');
    expect(autoRefillSwitch).not.toBeNull();
    expect(autoRefillSwitch?.getAttribute("aria-checked")).toBe("false");

    act(() => {
      autoRefillSwitch?.click();
    });
    await waitForView(() => {
      expect(keepGoingPayloads).toEqual([{ on: true, limit: 50_000_000 }]);
      expect(autoRefillSwitch?.getAttribute("aria-checked")).toBe("true");
    });

    expect(consoleError).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();
  });

  test("gates cleanly when CLOUD_CALLS_ENABLED is off and runs interactive mobile preview at 390x844 with 0 console errors", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: "NOT_OPEN", message: "Cloud Phone calls are disabled behind CLOUD_CALLS_ENABLED." }, 503),
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<CloudPhoneApp address={new URL("https://app.blueboxphone.com/phone")} />));

    await waitForView(() => {
      expect(container.textContent).toContain("CLOUD_CALLS_ENABLED");
      expect(container.textContent).toContain("Open interactive preview");
    });

    act(() => {
      findButton(container, "Open interactive preview").click();
    });
    await waitForView(() => {
      expect(container.querySelector('[data-cloud-phone-tabs]')).not.toBeNull();
      expect(container.textContent).toContain("Live (2)");
    });

    act(() => {
      findButton(container, "Live (2)").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("Inbound: 1 · Outbound: 1");
      expect(container.textContent).toContain("Westside Auto");
      expect(container.textContent).toContain("Luigi's Brentwood");
    });

    act(() => {
      findButton(container, "Hang up").click();
    });
    await waitForView(() => {
      expect(container.textContent).toContain("Live (1)");
    });

    expect(consoleError).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();
  });
});
